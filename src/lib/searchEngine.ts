import { Util } from 'pdfjs-dist';
import type { NormalizedRect } from '../types/annotations';
import type { SearchMatch, SearchQueryOptions } from '../types/navigation';
import type {
  SearchWorkerIncoming,
  SearchWorkerOutgoing,
} from '../workers/pdfSearch.worker';
import { clampNormalizedRect, mergeLineRects } from './geometry';
import type { PdfDocumentHandle } from './pdfEngine';

interface PdfTextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

interface TextSpanEntry {
  start: number;
  end: number;
  item: PdfTextItemLike;
}

const INDEX_CHUNK_SIZE = 4;

function isTextItemLike(value: unknown): value is PdfTextItemLike {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<PdfTextItemLike>;
  return (
    typeof candidate.str === 'string' &&
    Array.isArray(candidate.transform) &&
    candidate.transform.length >= 6 &&
    typeof candidate.width === 'number'
  );
}

function buildPageTextWithSpans(items: readonly unknown[]): {
  text: string;
  spans: TextSpanEntry[];
} {
  let text = '';
  const spans: TextSpanEntry[] = [];

  for (const rawItem of items) {
    if (!isTextItemLike(rawItem)) continue;

    if (rawItem.str.length > 0) {
      const start = text.length;
      text += rawItem.str;
      spans.push({
        start,
        end: text.length,
        item: rawItem,
      });
    }

    if (rawItem.hasEOL) {
      if (text.length > 0 && !text.endsWith(' ')) {
        text += ' ';
      }
    } else if (
      rawItem.str.length > 0 &&
      !rawItem.str.endsWith(' ') &&
      !rawItem.str.endsWith('-')
    ) {
      text += ' ';
    }
  }

  return { text, spans };
}

export interface SearchResultPayload {
  matches: SearchMatch[];
  pageCounts: Record<number, number>;
}

/**
 * Projects character-offset search matches on a single page into canonical unrotated `[0..1]`
 * highlight rectangles using PDF.js text-item transforms.
 */
export async function projectPageSearchRects(
  docHandle: PdfDocumentHandle,
  pageIndex: number,
  matches: readonly Pick<SearchMatch, 'id' | 'startOffset' | 'endOffset'>[],
): Promise<Map<string, NormalizedRect[]>> {
  const result = new Map<string, NormalizedRect[]>();
  if (docHandle.isDestroyed() || matches.length === 0) return result;

  try {
    const page = await docHandle.getPage(pageIndex + 1);
    if (docHandle.isDestroyed()) return result;

    const textContent = await page.getTextContent();
    if (docHandle.isDestroyed()) return result;

    const baseViewport = page.getViewport({ scale: 1, rotation: page.rotate });
    const pageW = Math.max(1, baseViewport.width);
    const pageH = Math.max(1, baseViewport.height);
    const { spans } = buildPageTextWithSpans(textContent.items);

    for (const match of matches) {
      const rawRects: NormalizedRect[] = [];

      for (const span of spans) {
        if (span.end <= match.startOffset) continue;
        if (span.start >= match.endOffset) break;

        const overlapStart = Math.max(span.start, match.startOffset);
        const overlapEnd = Math.min(span.end, match.endOffset);
        const itemLen = Math.max(1, span.item.str.length);
        const startFrac = (overlapStart - span.start) / itemLen;
        const endFrac = (overlapEnd - span.start) / itemLen;

        const tx = Util.transform(baseViewport.transform, span.item.transform);
        const txA = tx[0] ?? 1;
        const txB = tx[1] ?? 0;
        const txC = tx[2] ?? 0;
        const txD = tx[3] ?? 1;
        const txE = tx[4] ?? 0;
        const txF = tx[5] ?? 0;

        const fontHeight = Math.max(
          4,
          span.item.height > 0 ? span.item.height : Math.hypot(txC, txD),
        );
        const itemWidth =
          span.item.width > 0 ? span.item.width : Math.hypot(txA, txB) * itemLen * 0.5;

        const x = txE + startFrac * itemWidth;
        const w = Math.max(2, (endFrac - startFrac) * itemWidth);
        const y = txF - fontHeight;
        const h = fontHeight * 1.15;

        rawRects.push(
          clampNormalizedRect({
            x: x / pageW,
            y: y / pageH,
            width: w / pageW,
            height: h / pageH,
          }),
        );
      }

      result.set(match.id, mergeLineRects(rawRects, 0.008));
    }
  } catch {
    // Ignore transient cancellation or extraction failures for individual pages.
  }

  return result;
}

/**
 * Coordinates the background PDF search Web Worker and incremental non-blocking
 * text extraction so 200–500+ page PDFs remain responsive while searching.
 */
export class PdfSearchEngine {
  private readonly worker: Worker;
  private readonly docId: string;
  private readonly docHandle: PdfDocumentHandle;
  private disposed = false;
  private indexingStarted = false;
  private indexingFinished = false;
  private requestCounter = 0;
  private lastQuery: SearchQueryOptions | null = null;
  private pendingResolvers = new Map<number, (payload: SearchResultPayload) => void>();
  private onProgressCallback?: (ratio: number) => void;
  private onLiveResultsCallback?: (payload: SearchResultPayload) => void;

  constructor(docId: string, docHandle: PdfDocumentHandle) {
    this.docId = docId;
    this.docHandle = docHandle;
    this.worker = new Worker(
      new URL('../workers/pdfSearch.worker.ts', import.meta.url),
      { type: 'module' },
    );

    this.worker.onmessage = (event: MessageEvent<SearchWorkerOutgoing>) => {
      const msg = event.data;
      if (this.disposed || msg.docId !== this.docId) return;

      const matches: SearchMatch[] = msg.hits.map((hit, idx) => ({
        id: `sm_${hit.pageIndex}_${hit.startOffset}_${idx}`,
        pageIndex: hit.pageIndex,
        snippet: hit.snippet,
        rects: [],
        matchIndex: idx,
        startOffset: hit.startOffset,
        endOffset: hit.endOffset,
      }));

      const payload: SearchResultPayload = {
        matches,
        pageCounts: msg.pageCounts,
      };

      const resolver = this.pendingResolvers.get(msg.requestId);
      if (resolver) {
        this.pendingResolvers.delete(msg.requestId);
        resolver(payload);
      } else if (msg.requestId === this.requestCounter) {
        this.onLiveResultsCallback?.(payload);
      }
    };

    const resetMsg: SearchWorkerIncoming = {
      type: 'RESET',
      docId: this.docId,
    };
    this.worker.postMessage(resetMsg);
  }

  public setCallbacks(callbacks: {
    onProgress?: (ratio: number) => void;
    onLiveResults?: (payload: SearchResultPayload) => void;
  }): void {
    this.onProgressCallback = callbacks.onProgress;
    this.onLiveResultsCallback = callbacks.onLiveResults;
  }

  /**
   * Begins incremental background indexing of all pages in small chunks, yielding
   * to the browser event loop between batches. Safe to call repeatedly.
   */
  public startIndexing(): void {
    if (this.disposed || this.indexingStarted) return;
    this.indexingStarted = true;

    const run = async (): Promise<void> => {
      const total = this.docHandle.pageCount;
      if (total <= 0) {
        this.indexingFinished = true;
        this.onProgressCallback?.(1);
        return;
      }

      for (let startIdx = 0; startIdx < total; startIdx += INDEX_CHUNK_SIZE) {
        if (this.disposed || this.docHandle.isDestroyed()) return;

        const batch: Array<{ pageIndex: number; text: string }> = [];
        const endIdx = Math.min(total, startIdx + INDEX_CHUNK_SIZE);

        for (let pageIndex = startIdx; pageIndex < endIdx; pageIndex += 1) {
          if (this.disposed || this.docHandle.isDestroyed()) return;
          try {
            const page = await this.docHandle.getPage(pageIndex + 1);
            if (this.disposed || this.docHandle.isDestroyed()) return;
            const content = await page.getTextContent();
            const { text } = buildPageTextWithSpans(content.items);
            batch.push({ pageIndex, text });
          } catch {
            batch.push({ pageIndex, text: '' });
          }
        }

        if (batch.length > 0 && !this.disposed) {
          const indexMsg: SearchWorkerIncoming = {
            type: 'INDEX_BATCH',
            docId: this.docId,
            pages: batch,
          };
          this.worker.postMessage(indexMsg);
        }

        const progress = endIdx / total;
        this.onProgressCallback?.(progress);

        // If user already typed a query while indexing is still running, refresh results smoothly.
        if (this.lastQuery && this.lastQuery.query.trim().length > 0) {
          this.triggerLiveRefresh(this.lastQuery);
        }

        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 0);
        });
      }

      this.indexingFinished = true;
      this.onProgressCallback?.(1);

      if (this.lastQuery && this.lastQuery.query.trim().length > 0) {
        this.triggerLiveRefresh(this.lastQuery);
      }
    };

    void run();
  }

  public isIndexed(): boolean {
    return this.indexingFinished;
  }

  private triggerLiveRefresh(options: SearchQueryOptions): void {
    this.requestCounter += 1;
    const reqMsg: SearchWorkerIncoming = {
      type: 'SEARCH',
      requestId: this.requestCounter,
      docId: this.docId,
      query: options.query,
      caseSensitive: options.caseSensitive,
      wholeWord: options.wholeWord,
    };
    this.worker.postMessage(reqMsg);
  }

  public cancel(): void {
    this.requestCounter += 1;
    this.lastQuery = null;
    for (const resolve of this.pendingResolvers.values()) {
      resolve({ matches: [], pageCounts: {} });
    }
    this.pendingResolvers.clear();
    const cancelMsg: SearchWorkerIncoming = { type: 'CANCEL' };
    this.worker.postMessage(cancelMsg);
  }

  public search(options: SearchQueryOptions): Promise<SearchResultPayload> {
    if (this.disposed) {
      return Promise.resolve({ matches: [], pageCounts: {} });
    }

    this.startIndexing();
    this.lastQuery = options;
    this.requestCounter += 1;
    const requestId = this.requestCounter;

    // Resolve any superseded promise cleanly as empty so callers never hang.
    for (const [oldId, resolve] of this.pendingResolvers.entries()) {
      if (oldId !== requestId) {
        resolve({ matches: [], pageCounts: {} });
        this.pendingResolvers.delete(oldId);
      }
    }

    if (!options.query.trim()) {
      return Promise.resolve({ matches: [], pageCounts: {} });
    }

    return new Promise<SearchResultPayload>((resolve) => {
      this.pendingResolvers.set(requestId, resolve);
      const searchMsg: SearchWorkerIncoming = {
        type: 'SEARCH',
        requestId,
        docId: this.docId,
        query: options.query,
        caseSensitive: options.caseSensitive,
        wholeWord: options.wholeWord,
      };
      this.worker.postMessage(searchMsg);
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel();
    this.worker.terminate();
  }
}
