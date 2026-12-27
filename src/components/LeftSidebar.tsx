import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  Grid,
  ListTree,
  Trash2,
  X,
} from 'lucide-react';
import { findActiveOutlineNodeId } from '../lib/outlineEngine';
import {
  isRenderingCancelledException,
  type PdfDocumentHandle,
} from '../lib/pdfEngine';
import { getClampedDpr } from '../lib/viewportMath';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useReaderStore } from '../store/useReaderStore';
import type { BookmarkRecord, LeftDrawerTab, OutlineNode } from '../types/navigation';
import type { RotationAngle } from '../types/pdf';

interface LeftSidebarProps {
  docHandle: PdfDocumentHandle;
  outline: OutlineNode[];
  isLoadingOutline: boolean;
  bookmarks: BookmarkRecord[];
  onAddBookmark: (pageIndex: number, label: string) => void;
  onRenameBookmark: (id: string, label: string) => void;
  onDeleteBookmark: (id: string) => void;
}

const THUMB_WIDTH = 136;
const THUMB_ROW_ESTIMATE = 208;

interface ThumbnailTileProps {
  docHandle: PdfDocumentHandle;
  pageIndex: number;
  rotation: RotationAngle;
  isCurrent: boolean;
  isBookmarked: boolean;
  annotationCount: number;
  searchHitCount: number;
  onSelect: (pageNumber: number) => void;
}

const ThumbnailTile = memo(function ThumbnailTile({
  docHandle,
  pageIndex,
  rotation,
  isCurrent,
  isBookmarked,
  annotationCount,
  searchHitCount,
  onSelect,
}: ThumbnailTileProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(792 / 612);
  const taskKey = `thumb-${pageIndex}`;

  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    if (!canvas || docHandle.isDestroyed()) return undefined;

    setRendered(false);

    const renderThumb = async (): Promise<void> => {
      try {
        const page = await docHandle.getPage(pageIndex + 1);
        if (disposed || docHandle.isDestroyed()) return;

        const baseViewport = docHandle.getViewport(page, 1, rotation);
        const scale = THUMB_WIDTH / Math.max(1, baseViewport.width);
        const viewport = docHandle.getViewport(page, scale, rotation);
        const dpr = getClampedDpr();

        setAspectRatio(viewport.height / Math.max(1, viewport.width));

        const cssW = Math.max(1, Math.round(viewport.width));
        const cssH = Math.max(1, Math.round(viewport.height));
        canvas.width = Math.max(1, Math.floor(cssW * dpr));
        canvas.height = Math.max(1, Math.floor(cssH * dpr));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        docHandle.registerRenderTask(taskKey, task);
        await task.promise;
        docHandle.clearRenderTask(taskKey, task);

        if (!disposed) {
          setRendered(true);
        }
      } catch (err: unknown) {
        if (!disposed && !isRenderingCancelledException(err)) {
          setRendered(false);
        }
      }
    };

    void renderThumb();

    return () => {
      disposed = true;
      docHandle.cancelRenderTask(taskKey);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [docHandle, pageIndex, rotation, taskKey]);

  const estHeight = Math.round(THUMB_WIDTH * aspectRatio);

  return (
    <button
      type="button"
      onClick={() => onSelect(pageIndex + 1)}
      className={`pg-focus-ring group relative flex w-full flex-col items-center gap-1.5 rounded-card p-2 transition-all ${
        isCurrent
          ? 'pg-surface-inset ring-2 ring-pg-focus'
          : 'hover:bg-pg-tint/55'
      }`}
    >
      <div
        className="pg-page-surface relative overflow-hidden rounded-[4px]"
        style={{ width: `${THUMB_WIDTH}px`, height: `${estHeight}px` }}
      >
        {!rendered ? <div className="pg-skeleton absolute inset-0" aria-hidden="true" /> : null}
        <canvas
          ref={canvasRef}
          className={`pg-pdf-canvas block transition-opacity duration-150 ${
            rendered ? 'opacity-100' : 'opacity-0'
          }`}
          aria-label={`Thumbnail page ${pageIndex + 1}`}
        />

        {/* Top-right Bookmark dot */}
        {isBookmarked ? (
          <span
            title="Bookmarked"
            className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-pg-accent text-pg-accent-contrast shadow-sm"
          >
            <Bookmark className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          </span>
        ) : null}

        {/* Bottom-left Search Hit Count */}
        {searchHitCount > 0 ? (
          <span
            title={`${searchHitCount} search match${searchHitCount === 1 ? '' : 'es'}`}
            className="absolute bottom-1.5 left-1.5 rounded-full bg-pg-focus px-1.5 py-0.5 font-mono text-[9px] font-bold text-white shadow-sm"
          >
            {searchHitCount}
          </span>
        ) : null}

        {/* Bottom-right Highlight / Annotation Count Badge */}
        {annotationCount > 0 ? (
          <span
            title={`${annotationCount} annotation${annotationCount === 1 ? '' : 's'}`}
            className="absolute bottom-1.5 right-1.5 rounded-full bg-pg-accent px-1.5 py-0.5 font-mono text-[9px] font-bold text-pg-accent-contrast shadow-sm"
          >
            {annotationCount}
          </span>
        ) : null}
      </div>

      <span
        className={`font-mono text-[11px] font-semibold ${
          isCurrent ? 'text-pg-accent' : 'text-pg-text-muted group-hover:text-pg-text'
        }`}
      >
        {pageIndex + 1}
      </span>
    </button>
  );
});

interface OutlineItemProps {
  node: OutlineNode;
  depth: number;
  activeNodeId: string | null;
  expandedIds: Set<string>;
  onToggleExpand: (id: string) => void;
  onJump: (pageIndex: number) => void;
}

function OutlineItemRow({
  node,
  depth,
  activeNodeId,
  expandedIds,
  onToggleExpand,
  onJump,
}: OutlineItemProps) {
  const hasChildren = node.items.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const isActive = activeNodeId === node.id;
  const isNavigable = node.pageIndex !== null;

  return (
    <li>
      <div
        className={`group flex items-center gap-1 rounded-xl py-1.5 pr-2 transition-colors ${
          isActive
            ? 'pg-surface-inset font-semibold text-pg-accent'
            : 'text-pg-text-muted hover:bg-pg-tint/60 hover:text-pg-text'
        }`}
        style={{ paddingLeft: `${8 + Math.min(depth, 5) * 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(node.id)}
            aria-label={isExpanded ? `Collapse ${node.title}` : `Expand ${node.title}`}
            className="pg-focus-ring shrink-0 rounded p-0.5 text-pg-text-subtle hover:text-pg-text"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="inline-block w-4 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          disabled={!isNavigable}
          onClick={() => {
            if (node.pageIndex !== null) {
              onJump(node.pageIndex);
            }
          }}
          className="pg-focus-ring flex min-w-0 flex-1 items-center justify-between gap-2 rounded text-left text-xs disabled:cursor-default disabled:opacity-60"
        >
          <span className="truncate" title={node.title}>
            {node.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-pg-text-subtle">
            {node.destLabel === 'External link' ? (
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            ) : (
              node.destLabel
            )}
          </span>
        </button>
      </div>

      {hasChildren && isExpanded ? (
        <ul className="mt-0.5 space-y-0.5">
          {node.items.map((child) => (
            <OutlineItemRow
              key={child.id}
              node={child}
              depth={depth + 1}
              activeNodeId={activeNodeId}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              onJump={onJump}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const TABS: ReadonlyArray<{
  id: Exclude<LeftDrawerTab, null>;
  label: string;
  icon: typeof Grid;
}> = [
  { id: 'thumbnails', label: 'Pages', icon: Grid },
  { id: 'outline', label: 'Outline', icon: ListTree },
  { id: 'bookmarks', label: 'Marks', icon: Bookmark },
];

export function LeftSidebar({
  docHandle,
  outline,
  isLoadingOutline,
  bookmarks,
  onAddBookmark,
  onRenameBookmark,
  onDeleteBookmark,
}: LeftSidebarProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const leftDrawerTab = useReaderStore((s) => s.leftDrawerTab);
  const currentPage = useReaderStore((s) => s.currentPage);
  const pageCount = useReaderStore((s) => s.pageCount);
  const rotation = useReaderStore((s) => s.rotation);
  const searchPageCounts = useReaderStore((s) => s.searchPageCounts);
  const setLeftDrawerTab = useReaderStore((s) => s.setLeftDrawerTab);
  const goToPage = useReaderStore((s) => s.goToPage);

  const idsByPage = useAnnotationStore((s) => s.idsByPage);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [newBookmarkLabel, setNewBookmarkLabel] = useState('');

  // Auto-expand top-level outline nodes when outline loads.
  useEffect(() => {
    setExpandedIds(new Set(outline.map((node) => node.id)));
  }, [outline]);

  const bookmarkedPages = useMemo(
    () => new Set(bookmarks.map((b) => b.pageIndex)),
    [bookmarks],
  );

  const activeOutlineId = useMemo(
    () => findActiveOutlineNodeId(outline, Math.max(0, currentPage - 1)),
    [outline, currentPage],
  );

  const thumbVirtualizer = useVirtualizer({
    count: leftDrawerTab === 'thumbnails' ? pageCount : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => THUMB_ROW_ESTIMATE,
    overscan: 3,
  });

  // Scroll active thumbnail into view when switching to Thumbnails tab.
  useEffect(() => {
    if (leftDrawerTab !== 'thumbnails' || pageCount <= 0) return;
    thumbVirtualizer.scrollToIndex(Math.max(0, currentPage - 1), { align: 'auto' });
    // Only trigger when tab opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftDrawerTab]);

  if (!leftDrawerTab) {
    return null;
  }

  const handleToggleExpand = (id: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleAddCurrentBookmark = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const label = newBookmarkLabel.trim() || `Page ${currentPage}`;
    onAddBookmark(Math.max(0, currentPage - 1), label);
    setNewBookmarkLabel('');
  };

  const startRename = (bookmark: BookmarkRecord): void => {
    setEditingBookmarkId(bookmark.id);
    setEditingLabel(bookmark.label);
  };

  const commitRename = (id: string): void => {
    const trimmed = editingLabel.trim();
    if (trimmed) {
      onRenameBookmark(id, trimmed);
    }
    setEditingBookmarkId(null);
    setEditingLabel('');
  };

  return (
    <>
      <div
        role="presentation"
        onClick={() => setLeftDrawerTab(null)}
        className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] md:hidden"
      />
      <aside
        aria-label="Document navigation drawer"
        className="fixed inset-y-0 left-0 z-40 flex h-full w-[min(280px,84vw)] shrink-0 flex-col border-r border-pg-rim bg-pg-rail pt-[62px] backdrop-blur-md md:static md:z-20 md:w-[264px]"
      >
      {/* Tabs header */}
      <div className="flex items-center gap-1.5 border-b border-pg-rim px-2.5 py-2.5">
        <div
          role="tablist"
          aria-label="Navigation tabs"
          className="pg-surface-inset flex flex-1 items-center rounded-full p-0.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = leftDrawerTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setLeftDrawerTab(tab.id)}
                className={`pg-focus-ring flex flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-[11px] font-semibold transition-all ${
                  active
                    ? 'pg-surface-raised-sm text-pg-accent'
                    : 'text-pg-text-muted hover:text-pg-text'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setLeftDrawerTab(null)}
          aria-label="Close navigation drawer"
          title="Close navigation drawer"
          className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Tab content */}
      <div ref={scrollRef} className="pg-scroll flex-1 overflow-y-auto px-2.5 pb-24 pt-2.5">
        {leftDrawerTab === 'thumbnails' ? (
          <div
            className="relative w-full"
            style={{ height: `${thumbVirtualizer.getTotalSize()}px` }}
          >
            {thumbVirtualizer.getVirtualItems().map((vRow) => {
              const pageIndex = vRow.index;
              const annCount = idsByPage[pageIndex]?.length ?? 0;
              const hitCount = searchPageCounts[pageIndex] ?? 0;

              return (
                <div
                  key={vRow.key}
                  className="absolute inset-x-0 flex justify-center"
                  style={{
                    top: `${vRow.start}px`,
                    height: `${vRow.size}px`,
                  }}
                >
                  <ThumbnailTile
                    docHandle={docHandle}
                    pageIndex={pageIndex}
                    rotation={rotation}
                    isCurrent={currentPage === pageIndex + 1}
                    isBookmarked={bookmarkedPages.has(pageIndex)}
                    annotationCount={annCount}
                    searchHitCount={hitCount}
                    onSelect={(pageNum) => goToPage(pageNum)}
                  />
                </div>
              );
            })}
          </div>
        ) : null}

        {leftDrawerTab === 'outline' ? (
          isLoadingOutline ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="pg-skeleton h-6 w-full rounded-lg" />
              ))}
            </div>
          ) : outline.length === 0 ? (
            <div className="pg-surface-raised rounded-card p-5 text-center">
              <ListTree className="mx-auto h-6 w-6 text-pg-text-subtle" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-pg-text">No table of contents</p>
              <p className="mt-1 text-[11px] text-pg-text-muted">
                This PDF does not include embedded outline headings.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {outline.map((node) => (
                <OutlineItemRow
                  key={node.id}
                  node={node}
                  depth={0}
                  activeNodeId={activeOutlineId}
                  expandedIds={expandedIds}
                  onToggleExpand={handleToggleExpand}
                  onJump={(pageIndex) => goToPage(pageIndex + 1)}
                />
              ))}
            </ul>
          )
        ) : null}

        {leftDrawerTab === 'bookmarks' ? (
          <div className="space-y-3">
            <form onSubmit={handleAddCurrentBookmark} className="space-y-2">
              <input
                type="text"
                value={newBookmarkLabel}
                onChange={(event) => setNewBookmarkLabel(event.target.value)}
                placeholder={`Label for page ${currentPage}…`}
                aria-label="Bookmark label"
                className="pg-focus-ring pg-surface-inset h-9 w-full rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
              />
              <button
                type="submit"
                className="pg-focus-ring pg-pill-primary flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bookmark Page {currentPage}</span>
              </button>
            </form>

            {bookmarks.length === 0 ? (
              <div className="pg-surface-raised rounded-card p-5 text-center">
                <Bookmark className="mx-auto h-6 w-6 text-pg-text-subtle" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold text-pg-text">No bookmarks yet</p>
                <p className="mt-1 text-[11px] text-pg-text-muted">
                  Save important pages here. They persist in <span className="font-mono">pagegrid_db</span>.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {bookmarks.map((bookmark) => {
                  const isCurrent = currentPage === bookmark.pageIndex + 1;
                  const isEditing = editingBookmarkId === bookmark.id;

                  return (
                    <li
                      key={bookmark.id}
                      className={`group rounded-card p-2.5 transition-all ${
                        isCurrent ? 'pg-surface-inset ring-1 ring-pg-focus/45' : 'pg-surface-raised-sm'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={editingLabel}
                            onChange={(event) => setEditingLabel(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                commitRename(bookmark.id);
                              } else if (event.key === 'Escape') {
                                setEditingBookmarkId(null);
                              }
                            }}
                            aria-label="Edit bookmark label"
                            className="pg-focus-ring h-7 min-w-0 flex-1 rounded-full border border-pg-focus bg-pg-surface px-2.5 text-xs text-pg-text"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(bookmark.id)}
                            aria-label="Save bookmark label"
                            className="pg-focus-ring pg-pill-primary rounded-full p-1.5"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => goToPage(bookmark.pageIndex + 1)}
                            className="pg-focus-ring flex min-w-0 flex-1 items-center gap-2.5 rounded text-left"
                          >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-pg-accent-soft text-pg-accent">
                              <Bookmark className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-semibold text-pg-text">
                                {bookmark.label}
                              </div>
                              <div className="font-mono text-[10px] text-pg-text-subtle">
                                Page {bookmark.pageIndex + 1}
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-80">
                            <button
                              type="button"
                              onClick={() => startRename(bookmark)}
                              aria-label={`Rename bookmark ${bookmark.label}`}
                              className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
                            >
                              <Edit3 className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(bookmark.id)}
                              aria-label={`Delete bookmark ${bookmark.label}`}
                              className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-danger-soft hover:text-pg-accent-alert"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </aside>
    </>
  );
}
