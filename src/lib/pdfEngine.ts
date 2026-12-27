import {
  GlobalWorkerOptions,
  InvalidPDFException,
  MissingPDFException,
  PasswordResponses,
  RenderingCancelledException,
  TextLayer,
  getDocument,
  type OnProgressParameters,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type PageViewport,
  type RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { LruCache } from './lruCache';
import { getEffectivePageSize, normalizeRotation } from './viewportMath';
import type {
  PageMetrics,
  PageSize,
  PasswordErrorReason,
  RotationAngle,
} from '../types/pdf';

let workerConfigured = false;

/**
 * Configures the local bundled PDF.js Web Worker exactly once (zero CDN dependency).
 */
export function ensurePdfWorkerConfigured(): void {
  if (workerConfigured) return;
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  message?: unknown;
}

function asErrorLike(error: unknown): ErrorLike | null {
  if (typeof error !== 'object' || error === null) return null;
  return error as ErrorLike;
}

/**
 * Classifies PDF.js password exceptions into `'need-password'` or `'incorrect-password'`.
 */
export function classifyPasswordError(error: unknown): PasswordErrorReason | null {
  const err = asErrorLike(error);
  if (!err) return null;

  const isPasswordName = err.name === 'PasswordException';
  const code = typeof err.code === 'number' ? err.code : null;

  if (code === PasswordResponses.INCORRECT_PASSWORD) {
    return 'incorrect-password';
  }
  if (code === PasswordResponses.NEED_PASSWORD) {
    return 'need-password';
  }
  if (isPasswordName) {
    return 'need-password';
  }
  return null;
}

export function isPasswordException(error: unknown): boolean {
  return classifyPasswordError(error) !== null;
}

export function isRenderingCancelledException(error: unknown): boolean {
  if (error instanceof RenderingCancelledException) return true;
  const err = asErrorLike(error);
  if (!err) return false;
  return err.name === 'RenderingCancelledException' || err.name === 'AbortException';
}

export function classifyPdfLoadError(error: unknown): string {
  if (error instanceof InvalidPDFException) {
    return 'This file appears to be corrupted or is not a valid PDF document.';
  }
  if (error instanceof MissingPDFException) {
    return 'The requested PDF document could not be found.';
  }
  const err = asErrorLike(error);
  if (err?.name === 'InvalidPDFException') {
    return 'This file appears to be corrupted or is not a valid PDF document.';
  }
  if (err?.name === 'UnexpectedResponseException') {
    return 'Unexpected response while decoding the PDF file.';
  }
  if (err && typeof err.message === 'string' && err.message.trim().length > 0) {
    return `Unable to open PDF: ${err.message}`;
  }
  return 'Unable to open PDF. The file may be corrupted or use an unsupported format.';
}

export function computePageMetrics(page: PDFPageProxy, pageIndex: number): PageMetrics {
  const intrinsicRotation = normalizeRotation(page.rotate);
  const baseViewport = page.getViewport({ scale: 1, rotation: intrinsicRotation });
  return {
    pageIndex,
    pageNumber: pageIndex + 1,
    width: Math.max(1, baseViewport.width),
    height: Math.max(1, baseViewport.height),
    intrinsicRotation,
  };
}

export function getRotatedPageSize(metrics: PageMetrics, userRotation: RotationAngle): PageSize {
  return getEffectivePageSize(
    { width: metrics.width, height: metrics.height },
    userRotation,
  );
}

/**
 * Wraps an active PDF.js document proxy along with page caches and cancellation maps
 * so zooming, rotating, rapid scrolling, or closing a document cleans up deterministically.
 */
export class PdfDocumentHandle {
  public readonly doc: PDFDocumentProxy;
  public readonly pageCount: number;
  private readonly loadingTask: PDFDocumentLoadingTask;
  private readonly pageCache = new LruCache<number, Promise<PDFPageProxy>>(
    32,
    (_pageNum, pagePromise) => {
      void pagePromise
        .then((page) => {
          page.cleanup();
        })
        .catch(() => {
          // Ignore cleanup errors for rejected or cancelled pages.
        });
    },
  );
  private readonly renderTasks = new Map<string, RenderTask>();
  private readonly textLayers = new Map<string, TextLayer>();
  private destroyed = false;

  constructor(doc: PDFDocumentProxy, loadingTask: PDFDocumentLoadingTask) {
    this.doc = doc;
    this.pageCount = doc.numPages;
    this.loadingTask = loadingTask;
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public getPage(pageNumber: number): Promise<PDFPageProxy> {
    if (this.destroyed) {
      return Promise.reject(new RenderingCancelledException('Document session destroyed'));
    }
    const existing = this.pageCache.get(pageNumber);
    if (existing) return existing;

    const promise = this.doc.getPage(pageNumber).catch((err: unknown) => {
      this.pageCache.delete(pageNumber);
      throw err;
    });
    this.pageCache.set(pageNumber, promise);
    return promise;
  }

  public getViewport(
    page: PDFPageProxy,
    scale: number,
    userRotation: RotationAngle,
  ): PageViewport {
    const totalRotation = normalizeRotation(page.rotate + userRotation);
    return page.getViewport({ scale, rotation: totalRotation });
  }

  public registerRenderTask(key: string, task: RenderTask): void {
    const previous = this.renderTasks.get(key);
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // Ignore cancel errors from already settled render tasks.
      }
    }
    this.renderTasks.set(key, task);
  }

  public clearRenderTask(key: string, task: RenderTask): void {
    if (this.renderTasks.get(key) === task) {
      this.renderTasks.delete(key);
    }
  }

  public cancelRenderTask(key: string): void {
    const task = this.renderTasks.get(key);
    if (!task) return;
    this.renderTasks.delete(key);
    try {
      task.cancel();
    } catch {
      // Ignore cancel errors.
    }
  }

  public registerTextLayer(key: string, layer: TextLayer): void {
    const previous = this.textLayers.get(key);
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }
    this.textLayers.set(key, layer);
  }

  public clearTextLayer(key: string, layer: TextLayer): void {
    if (this.textLayers.get(key) === layer) {
      this.textLayers.delete(key);
    }
  }

  public cancelTextLayer(key: string): void {
    const layer = this.textLayers.get(key);
    if (!layer) return;
    this.textLayers.delete(key);
    try {
      layer.cancel();
    } catch {
      // Ignore cancel errors.
    }
  }

  public cancelAllRenderTasks(): void {
    for (const task of this.renderTasks.values()) {
      try {
        task.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }
    this.renderTasks.clear();

    for (const layer of this.textLayers.values()) {
      try {
        layer.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }
    this.textLayers.clear();
  }

  public async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelAllRenderTasks();
    this.pageCache.clear();

    try {
      await this.doc.destroy();
    } catch {
      // Ignore teardown errors.
    }
    try {
      await this.loadingTask.destroy();
    } catch {
      // Ignore teardown errors.
    }
  }
}

export interface LoadPdfOptions {
  password?: string;
  onProgress?: (ratio: number) => void;
}

/**
 * Loads a PDF from raw bytes using a detached-safe copy so caller buffers remain valid
 * for password retries and IndexedDB persistence.
 */
export async function loadPdfDocument(
  data: Uint8Array,
  options: LoadPdfOptions = {},
): Promise<PdfDocumentHandle> {
  ensurePdfWorkerConfigured();

  // Clone bytes because PDF.js transfers the underlying ArrayBuffer to its worker thread.
  const bufferCopy = data.slice();
  const loadingTask = getDocument({
    data: bufferCopy,
    password: options.password,
    isEvalSupported: false,
    useSystemFonts: true,
    enableXfa: false,
  });

  if (options.onProgress) {
    loadingTask.onProgress = (progress: OnProgressParameters) => {
      if (progress.total > 0) {
        options.onProgress?.(Math.min(1, progress.loaded / progress.total));
      }
    };
  }

  try {
    const doc = await loadingTask.promise;
    return new PdfDocumentHandle(doc, loadingTask);
  } catch (error: unknown) {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore cleanup error after failed open.
    }
    throw error;
  }
}
