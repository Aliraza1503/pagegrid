import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { TextLayer, type PDFPageProxy } from 'pdfjs-dist';
import {
  isRenderingCancelledException,
  type PdfDocumentHandle,
} from '../lib/pdfEngine';
import {
  createPageOverlayContract,
  getCanvasDimensions,
  normalizeRotation,
} from '../lib/viewportMath';
import type {
  PageMetrics,
  PageOverlayContract,
  RotationAngle,
} from '../types/pdf';
import { FormLayer } from './FormLayer';
import { PageOverlayLayer } from './PageOverlayLayer';
import { SignatureOverlayLayer } from './SignatureOverlayLayer';
import { TextSelectionBridge } from './TextSelectionBridge';

interface PdfPageProps {
  docHandle: PdfDocumentHandle;
  /** 0-based page index */
  pageIndex: number;
  metrics: PageMetrics;
  scale: number;
  rotation: RotationAngle;
  /** Logical CSS width calculated for the current scale and rotation */
  width: number;
  /** Logical CSS height calculated for the current scale and rotation */
  height: number;
  onMetricsResolved?: (pageIndex: number, metrics: PageMetrics) => void;
  /** Optional Stage 2 hook receiving the normalized [0..1] coordinate contract */
  onOverlayContractReady?: (contract: PageOverlayContract) => void;
}

type PageRenderStatus = 'loading' | 'rendered' | 'error';

export const PdfPage = memo(function PdfPage({
  docHandle,
  pageIndex,
  metrics,
  scale,
  rotation,
  width,
  height,
  onMetricsResolved,
  onOverlayContractReady,
}: PdfPageProps) {
  const pageNumber = pageIndex + 1;
  const taskKey = `page-${pageIndex}`;
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<PageRenderStatus>('loading');
  const [renderError, setRenderError] = useState<string | null>(null);

  const overlayContract = useMemo(
    () => createPageOverlayContract(pageIndex, rotation, scale, width, height),
    [pageIndex, rotation, scale, width, height],
  );

  useEffect(() => {
    onOverlayContractReady?.(overlayContract);
  }, [overlayContract, onOverlayContractReady]);

  // Render canvas + selectable PDF.js TextLayer
  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    const textContainer = textLayerRef.current;

    if (!canvas || !textContainer || docHandle.isDestroyed()) {
      return undefined;
    }

    setStatus('loading');
    setRenderError(null);

    const renderPage = async (): Promise<void> => {
      let page: PDFPageProxy;
      try {
        page = await docHandle.getPage(pageNumber);
      } catch (err: unknown) {
        if (disposed || isRenderingCancelledException(err)) return;
        setRenderError('Failed to load page data.');
        setStatus('error');
        return;
      }

      if (disposed || docHandle.isDestroyed()) return;

      // Notify parent if this page has different intrinsic dimensions than initial estimate.
      const baseViewport = page.getViewport({ scale: 1, rotation: page.rotate });
      const resolvedW = Math.max(1, baseViewport.width);
      const resolvedH = Math.max(1, baseViewport.height);
      if (
        Math.abs(resolvedW - metrics.width) > 0.5 ||
        Math.abs(resolvedH - metrics.height) > 0.5
      ) {
        onMetricsResolved?.(pageIndex, {
          pageIndex,
          pageNumber,
          width: resolvedW,
          height: resolvedH,
          intrinsicRotation: normalizeRotation(page.rotate),
        });
      }

      const viewport = docHandle.getViewport(page, scale, rotation);
      const dims = getCanvasDimensions(viewport.width, viewport.height);

      // Update HiDPI backing buffer and logical CSS dimensions.
      canvas.width = dims.pixelWidth;
      canvas.height = dims.pixelHeight;
      canvas.style.width = `${dims.cssWidth}px`;
      canvas.style.height = `${dims.cssHeight}px`;

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        setRenderError('Canvas 2D context is unavailable.');
        setStatus('error');
        return;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dims.pixelWidth, dims.pixelHeight);

      const renderTask = page.render({
        canvasContext: ctx,
        viewport,
        transform: dims.dpr !== 1 ? [dims.dpr, 0, 0, dims.dpr, 0, 0] : undefined,
      });

      docHandle.registerRenderTask(taskKey, renderTask);

      try {
        await renderTask.promise;
      } catch (err: unknown) {
        docHandle.clearRenderTask(taskKey, renderTask);
        if (disposed || isRenderingCancelledException(err)) return;
        setRenderError('Failed to render page.');
        setStatus('error');
        return;
      }

      docHandle.clearRenderTask(taskKey, renderTask);
      if (disposed || docHandle.isDestroyed()) return;

      setStatus('rendered');

      // Render aligned selectable TextLayer after canvas completes.
      textContainer.replaceChildren();
      textContainer.style.setProperty('--scale-factor', String(viewport.scale));

      try {
        const textContent = await page.getTextContent();
        if (disposed || docHandle.isDestroyed()) return;

        const textLayer = new TextLayer({
          textContentSource: textContent,
          container: textContainer,
          viewport,
        });

        docHandle.registerTextLayer(taskKey, textLayer);
        await textLayer.render();
        docHandle.clearTextLayer(taskKey, textLayer);
      } catch (err: unknown) {
        if (disposed || isRenderingCancelledException(err)) return;
        // Text layer failure should not hide an already rendered canvas page.
      }
    };

    void renderPage();

    return () => {
      disposed = true;
      docHandle.cancelRenderTask(taskKey);
      docHandle.cancelTextLayer(taskKey);
      textContainer.replaceChildren();
    };
    // We intentionally depend on resolved page geometry keys rather than the metrics object ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docHandle, pageIndex, pageNumber, scale, rotation, taskKey]);

  // Release canvas GPU/backing buffer explicitly when page unmounts outside the overscan window.
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, []);

  const containerStyle: CSSProperties = {
    width: `${Math.round(width)}px`,
    height: `${Math.round(height)}px`,
    ['--scale-factor' as string]: String(scale),
  };

  return (
    <div
      ref={pageContainerRef}
      data-page-number={pageNumber}
      data-page-rotation={rotation}
      data-page-scale={scale.toFixed(4)}
      style={containerStyle}
      className="pg-page-surface isolate relative shrink-0 overflow-hidden rounded-[2px] select-none"
    >
      {/* Loading skeleton preserving exact aspect ratio */}
      {status === 'loading' ? (
        <div
          aria-hidden="true"
          className="pg-skeleton absolute inset-0 z-10 flex items-center justify-center"
        >
          <span className="rounded bg-pg-surface/75 px-2.5 py-1 font-mono text-xs text-pg-text-subtle">
            Page {pageNumber}
          </span>
        </div>
      ) : null}

      {status === 'error' ? (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-pg-surface p-4 text-center"
        >
          <span className="font-mono text-xs font-semibold text-pg-danger">
            Page {pageNumber}
          </span>
          <span className="text-xs text-pg-text-muted">
            {renderError ?? 'Unable to render this page.'}
          </span>
        </div>
      ) : null}

      {/* HiDPI PDF Canvas */}
      <canvas
        ref={canvasRef}
        className={`pg-pdf-canvas ${status === 'rendered' ? 'opacity-100' : 'opacity-0'}`}
        aria-label={`Page ${pageNumber}`}
      />

      {/* Selectable PDF.js TextLayer */}
      <div
        ref={textLayerRef}
        className="textLayer select-text"
        aria-hidden={status !== 'rendered'}
      />

      {/* Headless text-selection bridge for highlight / underline / strikethrough */}
      <TextSelectionBridge
        pageIndex={pageIndex}
        pageContainerRef={pageContainerRef}
        textLayerRef={textLayerRef}
        rotation={rotation}
      />

      {/* Stage 2 annotation overlay mounted inside the reserved [data-page-overlay] slot */}
      <PageOverlayLayer
        pageIndex={pageIndex}
        width={width}
        height={height}
        rotation={rotation}
      />

      {/* Stage 4 interactive AcroForm fields & placed signature overlays */}
      <FormLayer
        docHandle={docHandle}
        pageIndex={pageIndex}
        width={width}
        height={height}
        rotation={rotation}
      />
      <SignatureOverlayLayer
        pageIndex={pageIndex}
        width={width}
        height={height}
        rotation={rotation}
      />
    </div>
  );
});
