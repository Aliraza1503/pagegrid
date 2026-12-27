import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { updateReadingState } from '../db/database';
import {
  computePageMetrics,
  getRotatedPageSize,
  type PdfDocumentHandle,
} from '../lib/pdfEngine';
import {
  DUAL_COLUMN_GAP_PX,
  OVERSCAN_PAGES,
  PAGE_GAP_PX,
  VIEWPORT_PADDING_X,
  VIEWPORT_PADDING_Y,
  buildSpreadRows,
  clamp,
  getRowIndexForPage,
  resolveScale,
} from '../lib/viewportMath';
import { useReaderStore } from '../store/useReaderStore';
import type { PageMetrics, PageSize, SpreadRow } from '../types/pdf';
import { PdfPage } from './PdfPage';

interface PdfViewportProps {
  docHandle: PdfDocumentHandle;
  flushRef?: MutableRefObject<(() => Promise<void>) | null>;
}

const DEFAULT_PAGE_SIZE: PageSize = { width: 612, height: 792 }; // US Letter fallback in pt
const PERSIST_DEBOUNCE_MS = 350;

export function PdfViewport({ docHandle, flushRef }: PdfViewportProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const persistTimerRef = useRef<number | null>(null);
  const ignoreScrollUntilRef = useRef<number>(0);
  const appliedInitialRestoreRef = useRef<string | null>(null);

  const activeDocId = useReaderStore((s) => s.activeDocId);
  const currentPage = useReaderStore((s) => s.currentPage);
  const pageCount = useReaderStore((s) => s.pageCount);
  const zoomMode = useReaderStore((s) => s.zoomMode);
  const zoomLevel = useReaderStore((s) => s.zoomLevel);
  const rotation = useReaderStore((s) => s.rotation);
  const layoutMode = useReaderStore((s) => s.layoutMode);
  const theme = useReaderStore((s) => s.theme);
  const navigationRequest = useReaderStore((s) => s.navigationRequest);
  const initialScrollRatio = useReaderStore((s) => s.initialScrollRatio);

  const setCurrentPage = useReaderStore((s) => s.setCurrentPage);
  const setEffectiveZoom = useReaderStore((s) => s.setEffectiveZoom);
  const clearNavigationRequest = useReaderStore((s) => s.clearNavigationRequest);
  const clearInitialScrollRatio = useReaderStore((s) => s.clearInitialScrollRatio);

  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 720,
  });

  // Page dimensions keyed by 0-based index; initialized from page 1 for instant open on huge PDFs.
  const [pageMetricsMap, setPageMetricsMap] = useState<Map<number, PageMetrics>>(() => new Map());
  const [readyHandle, setReadyHandle] = useState<PdfDocumentHandle | null>(null);
  const baselineReady = readyHandle === docHandle;
  const [baselineMetrics, setBaselineMetrics] = useState<PageMetrics>({
    pageIndex: 0,
    pageNumber: 1,
    width: DEFAULT_PAGE_SIZE.width,
    height: DEFAULT_PAGE_SIZE.height,
    intrinsicRotation: 0,
  });

  // Measure scroll viewport container dynamically for fit-width / fit-page accuracy.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return undefined;

    const updateSize = (): void => {
      setContainerSize((prev) => {
        const nextW = el.clientWidth;
        const nextH = el.clientHeight;
        if (nextW === prev.width && nextH === prev.height) return prev;
        return { width: nextW, height: nextH };
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Probe page 1 immediately and gently warm page dimension cache for first 24 pages.
  useEffect(() => {
    let cancelled = false;
    setPageMetricsMap(new Map());

    const probeMetrics = async (): Promise<void> => {
      if (docHandle.isDestroyed() || docHandle.pageCount <= 0) {
        setReadyHandle(docHandle);
        return;
      }
      try {
        const firstPage = await docHandle.getPage(1);
        if (cancelled || docHandle.isDestroyed()) return;
        const firstMetrics = computePageMetrics(firstPage, 0);
        setBaselineMetrics(firstMetrics);
        setPageMetricsMap(new Map([[0, firstMetrics]]));
        setReadyHandle(docHandle);

        const warmLimit = Math.min(docHandle.pageCount, 24);
        for (let pageNumber = 2; pageNumber <= warmLimit; pageNumber += 1) {
          if (cancelled || docHandle.isDestroyed()) return;
          const page = await docHandle.getPage(pageNumber);
          if (cancelled || docHandle.isDestroyed()) return;
          const m = computePageMetrics(page, pageNumber - 1);
          if (
            Math.abs(m.width - firstMetrics.width) > 0.5 ||
            Math.abs(m.height - firstMetrics.height) > 0.5
          ) {
            setPageMetricsMap((prev) => {
              const next = new Map(prev);
              next.set(pageNumber - 1, m);
              return next;
            });
          }
        }
      } catch {
        // Fallback baseline metrics stay active.
        if (!cancelled) {
          setReadyHandle(docHandle);
        }
      }
    };

    void probeMetrics();
    return () => {
      cancelled = true;
    };
  }, [docHandle]);

  const handleMetricsResolved = useCallback((pageIndex: number, resolved: PageMetrics) => {
    setPageMetricsMap((prev) => {
      const existing = prev.get(pageIndex);
      if (
        existing &&
        Math.abs(existing.width - resolved.width) < 0.5 &&
        Math.abs(existing.height - resolved.height) < 0.5
      ) {
        return prev;
      }
      const next = new Map(prev);
      next.set(pageIndex, resolved);
      return next;
    });
  }, []);

  const getMetricsForIndex = useCallback(
    (pageIndex: number): PageMetrics => {
      return (
        pageMetricsMap.get(pageIndex) ?? {
          ...baselineMetrics,
          pageIndex,
          pageNumber: pageIndex + 1,
        }
      );
    },
    [pageMetricsMap, baselineMetrics],
  );

  // Build rows according to active layout mode.
  const rows = useMemo<SpreadRow[]>(() => {
    if (layoutMode === 'single') {
      const activeIdx = clamp(currentPage - 1, 0, Math.max(0, pageCount - 1));
      return pageCount > 0 ? [{ rowIndex: 0, pageIndices: [activeIdx] }] : [];
    }
    return buildSpreadRows(pageCount, layoutMode);
  }, [layoutMode, pageCount, currentPage]);

  // Reference content dimensions used to compute fit-width / fit-page scale.
  const fitReferenceSize = useMemo<PageSize>(() => {
    const activeIdx = clamp(currentPage - 1, 0, Math.max(0, pageCount - 1));
    if (layoutMode === 'dual') {
      const pairStart = Math.floor(activeIdx / 2) * 2;
      const leftSize = getRotatedPageSize(getMetricsForIndex(pairStart), rotation);
      if (pairStart + 1 < pageCount) {
        const rightSize = getRotatedPageSize(getMetricsForIndex(pairStart + 1), rotation);
        return {
          width: leftSize.width + rightSize.width + DUAL_COLUMN_GAP_PX,
          height: Math.max(leftSize.height, rightSize.height),
        };
      }
      return leftSize;
    }
    return getRotatedPageSize(
      layoutMode === 'single' ? getMetricsForIndex(activeIdx) : baselineMetrics,
      rotation,
    );
  }, [layoutMode, currentPage, pageCount, rotation, baselineMetrics, getMetricsForIndex]);

  const resolvedScale = useMemo(
    () =>
      resolveScale(
        zoomMode,
        zoomLevel,
        fitReferenceSize,
        containerSize.width,
        containerSize.height,
      ),
    [zoomMode, zoomLevel, fitReferenceSize, containerSize.width, containerSize.height],
  );

  // Sync effectiveZoom into store so toolbar % badge and stepZoom stay exact.
  useEffect(() => {
    setEffectiveZoom(resolvedScale);
  }, [resolvedScale, setEffectiveZoom]);

  const estimateRowHeight = useCallback(
    (rowIndex: number): number => {
      const row = rows[rowIndex];
      if (!row) {
        return Math.round(baselineMetrics.height * resolvedScale) + PAGE_GAP_PX;
      }
      let maxH = 0;
      for (const pageIdx of row.pageIndices) {
        const size = getRotatedPageSize(getMetricsForIndex(pageIdx), rotation);
        maxH = Math.max(maxH, size.height * resolvedScale);
      }
      return Math.round(maxH) + PAGE_GAP_PX;
    },
    [rows, baselineMetrics, getMetricsForIndex, rotation, resolvedScale],
  );

  const virtualizer = useVirtualizer({
    count: layoutMode === 'single' ? 0 : rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: estimateRowHeight,
    overscan: OVERSCAN_PAGES,
  });

  // Force virtualizer row re-measurement whenever scale, rotation, layout, or page metrics change.
  useEffect(() => {
    if (layoutMode === 'single') return;
    virtualizer.measure();
  }, [layoutMode, resolvedScale, rotation, pageMetricsMap, baselineMetrics, virtualizer]);

  // Persist current reading state to Dexie (debounced).
  const flushPersistence = useCallback((): Promise<void> => {
    if (!activeDocId) return Promise.resolve();
    const state = useReaderStore.getState();
    if (state.activeDocId !== activeDocId) return Promise.resolve();

    const el = scrollContainerRef.current;
    let scrollRatio = 0;
    if (el) {
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      scrollRatio = maxScroll > 0 ? clamp(el.scrollTop / maxScroll, 0, 1) : 0;
    }

    return updateReadingState(activeDocId, {
      lastPage: state.currentPage,
      scrollRatio,
      zoomMode: state.zoomMode,
      zoomLevel: state.zoomLevel,
      rotation: state.rotation,
      theme: state.theme,
      layoutMode: state.layoutMode,
      updatedAt: Date.now(),
    });
  }, [activeDocId]);

  const schedulePersistence = useCallback((): void => {
    if (!activeDocId) return;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      void flushPersistence();
    }, PERSIST_DEBOUNCE_MS);
  }, [activeDocId, flushPersistence]);

  // Expose immediate flush callback so Home navigation persists pending changes before reset.
  useEffect(() => {
    if (!flushRef) return undefined;
    flushRef.current = flushPersistence;
    return () => {
      flushRef.current = null;
    };
  }, [flushRef, flushPersistence]);

  // Persist whenever reading controls change.
  useEffect(() => {
    schedulePersistence();
  }, [activeDocId, currentPage, zoomMode, zoomLevel, rotation, layoutMode, theme, schedulePersistence]);

  // Flush pending persistence on unmount or tab hide/unload.
  useEffect(() => {
    const handleVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        void flushPersistence();
      }
    };
    const handleBeforeUnload = (): void => {
      void flushPersistence();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      void flushPersistence();
    };
  }, [flushPersistence]);

  // Apply initial scrollRatio or lastPage restore once per opened document after baseline metrics resolve.
  useEffect(() => {
    if (!activeDocId || pageCount <= 0 || !baselineReady) return;
    if (appliedInitialRestoreRef.current === activeDocId) return;
    appliedInitialRestoreRef.current = activeDocId;

    const el = scrollContainerRef.current;
    if (!el) return;

    ignoreScrollUntilRef.current = performance.now() + 260;

    if (layoutMode === 'single') {
      el.scrollTop = 0;
      clearInitialScrollRatio();
      clearNavigationRequest();
      return;
    }

    const rowIdx = getRowIndexForPage(rows, currentPage);
    if (currentPage > 1) {
      window.requestAnimationFrame(() => {
        virtualizer.scrollToIndex(rowIdx, { align: 'start' });
      });
    } else if (initialScrollRatio !== null && initialScrollRatio > 0.005) {
      window.requestAnimationFrame(() => {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = maxScroll * initialScrollRatio;
      });
    }

    clearInitialScrollRatio();
    clearNavigationRequest();
  }, [
    activeDocId,
    pageCount,
    baselineReady,
    layoutMode,
    rows,
    currentPage,
    initialScrollRatio,
    virtualizer,
    clearInitialScrollRatio,
    clearNavigationRequest,
  ]);

  // Handle explicit page jumps (toolbar input, keyboard shortcuts, layout mode switch).
  useEffect(() => {
    if (!navigationRequest) return;
    const el = scrollContainerRef.current;
    if (!el) {
      clearNavigationRequest();
      return;
    }

    ignoreScrollUntilRef.current = performance.now() + 240;

    if (layoutMode === 'single') {
      el.scrollTop = 0;
    } else {
      const targetRow = getRowIndexForPage(rows, navigationRequest.page);
      virtualizer.scrollToIndex(targetRow, { align: 'start' });
    }

    clearNavigationRequest();
  }, [navigationRequest, layoutMode, rows, virtualizer, clearNavigationRequest]);

  // Scroll tracking using rAF-throttled virtual item inspection.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || layoutMode === 'single') return undefined;

    let rafId: number | null = null;

    const updateActiveFromScroll = (): void => {
      rafId = null;
      if (performance.now() < ignoreScrollUntilRef.current) return;

      const items = virtualizer.getVirtualItems();
      if (items.length === 0) return;

      // Use upper-third focal line for natural reading-page tracking.
      const focalY = el.scrollTop + Math.min(el.clientHeight * 0.35, 260);
      let bestItem = items[0];
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const item of items) {
        if (item.start <= focalY && item.end >= focalY) {
          bestItem = item;
          break;
        }
        const center = item.start + item.size / 2;
        const dist = Math.abs(center - focalY);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestItem = item;
        }
      }

      if (bestItem) {
        const row = rows[bestItem.index];
        const firstPageIndex = row?.pageIndices[0];
        if (firstPageIndex !== undefined) {
          setCurrentPage(firstPageIndex + 1);
          schedulePersistence();
        }
      }
    };

    const handleScroll = (): void => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateActiveFromScroll);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [layoutMode, rows, virtualizer, setCurrentPage, schedulePersistence]);

  // Render Single-Page mode cleanly without virtual stack overhead.
  if (layoutMode === 'single') {
    const activeIndex = clamp(currentPage - 1, 0, Math.max(0, pageCount - 1));
    const pageMetrics = getMetricsForIndex(activeIndex);
    const rotated = getRotatedPageSize(pageMetrics, rotation);
    const width = Math.max(1, rotated.width * resolvedScale);
    const height = Math.max(1, rotated.height * resolvedScale);

    return (
      <div
        ref={scrollContainerRef}
        className="pg-scroll h-full w-full overflow-auto bg-pg-canvas pt-[66px]"
      >
        <div
          className="flex min-h-full w-full items-center justify-center"
          style={{
            padding: `${VIEWPORT_PADDING_Y}px ${VIEWPORT_PADDING_X}px 96px`,
            minWidth: `${Math.round(width + VIEWPORT_PADDING_X * 2)}px`,
          }}
        >
          <PdfPage
            key={`${activeDocId ?? 'doc'}-${activeIndex}`}
            docHandle={docHandle}
            pageIndex={activeIndex}
            metrics={pageMetrics}
            scale={resolvedScale}
            rotation={rotation}
            width={width}
            height={height}
            onMetricsResolved={handleMetricsResolved}
          />
        </div>
      </div>
    );
  }

  const virtualRows = virtualizer.getVirtualItems();
  const totalHeight = virtualizer.getTotalSize();

  // Compute maximum rendered row width so horizontal scrolling works cleanly at high zoom (e.g. 300%).
  let maxRenderedRowWidth = 0;
  for (const vRow of virtualRows) {
    const row = rows[vRow.index];
    if (!row) continue;
    let rowW = 0;
    row.pageIndices.forEach((pIdx, idx) => {
      const size = getRotatedPageSize(getMetricsForIndex(pIdx), rotation);
      rowW += Math.round(size.width * resolvedScale);
      if (idx > 0) rowW += DUAL_COLUMN_GAP_PX;
    });
    maxRenderedRowWidth = Math.max(maxRenderedRowWidth, rowW);
  }

  return (
    <div
      ref={scrollContainerRef}
      className="pg-scroll h-full w-full overflow-auto bg-pg-canvas pt-[66px]"
    >
      <div
        className="relative mx-auto"
        style={{
          height: `${totalHeight + VIEWPORT_PADDING_Y + 96}px`,
          minWidth: `${Math.max(containerSize.width, maxRenderedRowWidth + VIEWPORT_PADDING_X * 2)}px`,
          paddingTop: `${VIEWPORT_PADDING_Y}px`,
          paddingBottom: '96px',
        }}
      >
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;

          return (
            <div
              key={`${activeDocId ?? 'doc'}-${layoutMode}-${virtualRow.index}`}
              data-row-index={virtualRow.index}
              className="absolute left-0 right-0 flex items-start justify-center"
              style={{
                top: `${virtualRow.start + VIEWPORT_PADDING_Y}px`,
                height: `${virtualRow.size}px`,
                paddingLeft: `${VIEWPORT_PADDING_X}px`,
                paddingRight: `${VIEWPORT_PADDING_X}px`,
                gap: `${DUAL_COLUMN_GAP_PX}px`,
              }}
            >
              {row.pageIndices.map((pageIndex) => {
                const pageMetrics = getMetricsForIndex(pageIndex);
                const rotated = getRotatedPageSize(pageMetrics, rotation);
                const width = Math.max(1, rotated.width * resolvedScale);
                const height = Math.max(1, rotated.height * resolvedScale);

                return (
                  <PdfPage
                    key={`${activeDocId ?? 'doc'}-${pageIndex}`}
                    docHandle={docHandle}
                    pageIndex={pageIndex}
                    metrics={pageMetrics}
                    scale={resolvedScale}
                    rotation={rotation}
                    width={width}
                    height={height}
                    onMetricsResolved={handleMetricsResolved}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
