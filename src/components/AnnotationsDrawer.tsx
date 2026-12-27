import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Download,
  Highlighter,
  MessageSquare,
  Minus,
  RotateCcw,
  Search,
  Strikethrough,
  Underline,
  X,
} from 'lucide-react';
import { formatRelativeTime } from '../lib/viewportMath';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useReaderStore } from '../store/useReaderStore';
import {
  ANNOTATION_COLOR_PRESETS,
  type AnnotationRecord,
  type AnnotationType,
} from '../types/annotations';
import type { AnnotationSortMode } from '../types/navigation';

interface AnnotationsDrawerProps {
  onOpenExport: () => void;
}

const TYPE_FILTER_OPTIONS: ReadonlyArray<{
  value: AnnotationType | 'all';
  label: string;
}> = [
  { value: 'all', label: 'All' },
  { value: 'highlight', label: 'Highlight' },
  { value: 'straight_line', label: 'Line' },
  { value: 'underline', label: 'Underline' },
  { value: 'strikethrough', label: 'Strike' },
  { value: 'note', label: 'Note' },
];

const TYPE_ICONS: Record<AnnotationType, typeof Highlighter> = {
  highlight: Highlighter,
  underline: Underline,
  strikethrough: Strikethrough,
  straight_line: Minus,
  note: MessageSquare,
};

export function AnnotationsDrawer({ onOpenExport }: AnnotationsDrawerProps) {
  const rightDrawerOpen = useReaderStore((s) => s.rightDrawerOpen);
  const currentPage = useReaderStore((s) => s.currentPage);
  const annotationFilter = useReaderStore((s) => s.annotationFilter);
  const setRightDrawerOpen = useReaderStore((s) => s.setRightDrawerOpen);
  const setAnnotationFilter = useReaderStore((s) => s.setAnnotationFilter);
  const resetAnnotationFilter = useReaderStore((s) => s.resetAnnotationFilter);
  const goToPage = useReaderStore((s) => s.goToPage);
  const flashAnnotation = useReaderStore((s) => s.flashAnnotation);

  const annotationsById = useAnnotationStore((s) => s.annotationsById);
  const selectedAnnotationId = useAnnotationStore((s) => s.selectedAnnotationId);
  const setSelectedAnnotationId = useAnnotationStore((s) => s.setSelectedAnnotationId);
  const setEditingNoteId = useAnnotationStore((s) => s.setEditingNoteId);

  const [sortMode, setSortMode] = useState<AnnotationSortMode>('page');

  const allAnnotations = useMemo(() => Object.values(annotationsById), [annotationsById]);

  const filtered = useMemo<AnnotationRecord[]>(() => {
    const q = (annotationFilter.query ?? '').trim().toLowerCase();
    const list = allAnnotations.filter((rec) => {
      if (annotationFilter.type && annotationFilter.type !== 'all' && rec.type !== annotationFilter.type) {
        return false;
      }
      if (annotationFilter.color && rec.color.toLowerCase() !== annotationFilter.color.toLowerCase()) {
        return false;
      }
      if (
        typeof annotationFilter.pageIndex === 'number' &&
        rec.pageIndex !== annotationFilter.pageIndex
      ) {
        return false;
      }
      if (q) {
        const haystack = `${rec.quoteText ?? ''} ${rec.comment ?? ''} ${rec.type}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortMode === 'recent') {
        return b.updatedAt - a.updatedAt;
      }
      if (a.pageIndex !== b.pageIndex) return a.pageIndex - b.pageIndex;
      const ay = a.rects[0]?.y ?? a.line?.start.y ?? a.pin?.y ?? 0;
      const by = b.rects[0]?.y ?? b.line?.start.y ?? b.pin?.y ?? 0;
      if (Math.abs(ay - by) > 0.002) return ay - by;
      return a.createdAt - b.createdAt;
    });
  }, [allAnnotations, annotationFilter, sortMode]);

  if (!rightDrawerOpen) {
    return null;
  }

  const hasActiveFilter =
    (annotationFilter.type && annotationFilter.type !== 'all') ||
    Boolean(annotationFilter.color) ||
    typeof annotationFilter.pageIndex === 'number' ||
    Boolean((annotationFilter.query ?? '').trim());

  const handleCardClick = (record: AnnotationRecord): void => {
    goToPage(record.pageIndex + 1);
    setSelectedAnnotationId(record.id);
    flashAnnotation(record.id);
    setEditingNoteId(record.id);
  };

  return (
    <>
      <div
        role="presentation"
        onClick={() => setRightDrawerOpen(false)}
        className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] md:hidden"
      />
      <aside
        aria-label="Annotations review drawer"
        className="fixed inset-y-0 right-0 z-40 flex h-full w-[min(320px,88vw)] shrink-0 flex-col border-l border-pg-rim bg-pg-rail pt-[62px] backdrop-blur-md md:static md:z-20 md:w-[308px]"
      >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-pg-rim px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold tracking-tight text-pg-text">Annotations</h2>
          <span className="pg-surface-inset rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-pg-text-muted">
            {filtered.length}/{allAnnotations.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenExport}
            title="Export notes (Markdown / JSON)"
            aria-label="Export notes"
            className="pg-focus-ring pg-surface-raised-sm inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-pg-text hover:text-pg-accent"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() => setRightDrawerOpen(false)}
            aria-label="Close annotations drawer"
            className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-2.5 border-b border-pg-rim px-3 py-3">
        {/* Search comment / quote */}
        <div className="pg-search-bar flex h-8 items-center rounded-full px-2.5 focus-within:ring-2 focus-within:ring-pg-focus">
          <Search className="h-3.5 w-3.5 shrink-0 text-pg-text-subtle" aria-hidden="true" />
          <input
            type="search"
            value={annotationFilter.query ?? ''}
            onChange={(event) => setAnnotationFilter({ query: event.target.value })}
            placeholder="Filter quotes or notes…"
            aria-label="Filter annotations by text"
            className="w-full bg-transparent px-2 text-xs text-pg-text placeholder:text-pg-text-subtle focus:outline-none"
          />
        </div>

        {/* Type pills */}
        <div className="flex flex-wrap gap-1">
          {TYPE_FILTER_OPTIONS.map((opt) => {
            const active = (annotationFilter.type ?? 'all') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setAnnotationFilter({ type: opt.value })}
                className={`pg-focus-ring rounded-full px-2.5 py-1 text-[10px] font-semibold transition-all ${
                  active
                    ? 'pg-pill-primary'
                    : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Color swatches + Page scope + Sort */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {ANNOTATION_COLOR_PRESETS.map((preset) => {
              const active =
                annotationFilter.color?.toLowerCase() === preset.color.toLowerCase();
              return (
                <button
                  key={preset.color}
                  type="button"
                  aria-label={`Filter by ${preset.name}`}
                  aria-pressed={active}
                  title={preset.name}
                  onClick={() =>
                    setAnnotationFilter({
                      color: active ? undefined : preset.color,
                    })
                  }
                  className={`pg-focus-ring h-4 w-4 rounded-full transition-transform ${
                    active
                      ? 'scale-110 ring-2 ring-pg-focus ring-offset-1 ring-offset-pg-surface'
                      : 'ring-1 ring-black/15 hover:scale-105'
                  }`}
                  style={{ backgroundColor: preset.color }}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setAnnotationFilter({
                  pageIndex:
                    typeof annotationFilter.pageIndex === 'number'
                      ? 'all'
                      : Math.max(0, currentPage - 1),
                })
              }
              aria-pressed={typeof annotationFilter.pageIndex === 'number'}
              className={`pg-focus-ring rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-all ${
                typeof annotationFilter.pageIndex === 'number'
                  ? 'pg-surface-inset text-pg-accent'
                  : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
              }`}
            >
              {typeof annotationFilter.pageIndex === 'number'
                ? `p.${annotationFilter.pageIndex + 1}`
                : 'All pp.'}
            </button>

            <button
              type="button"
              onClick={() => setSortMode((prev) => (prev === 'page' ? 'recent' : 'page'))}
              title={`Sort by ${sortMode === 'page' ? 'page order' : 'most recent'}`}
              className="pg-focus-ring pg-surface-raised-sm inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-pg-text-muted hover:text-pg-text"
            >
              <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
              <span>{sortMode === 'page' ? 'Page' : 'Recent'}</span>
            </button>
          </div>
        </div>

        {hasActiveFilter ? (
          <button
            type="button"
            onClick={resetAnnotationFilter}
            className="pg-focus-ring inline-flex items-center gap-1 text-[11px] font-semibold text-pg-focus hover:underline"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset filters</span>
          </button>
        ) : null}
      </div>

      {/* Cards list */}
      <div className="pg-scroll flex-1 overflow-y-auto px-3 pb-24 pt-3">
        {filtered.length === 0 ? (
          <div className="pg-surface-raised rounded-card p-6 text-center">
            <MessageSquare className="mx-auto h-6 w-6 text-pg-text-subtle" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-pg-text">
              {allAnnotations.length === 0 ? 'No annotations yet' : 'No matching annotations'}
            </p>
            <p className="mt-1 text-[11px] text-pg-text-muted">
              {allAnnotations.length === 0
                ? 'Select text with Highlight (H), draw a Straight Line (L), or place a Note (N).'
                : 'Try adjusting your filters or search text.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((rec) => {
              const Icon = TYPE_ICONS[rec.type];
              const isSelected = selectedAnnotationId === rec.id;

              return (
                <li key={rec.id}>
                  <button
                    type="button"
                    onClick={() => handleCardClick(rec)}
                    className={`pg-focus-ring group flex w-full flex-col gap-2 rounded-card p-3 text-left transition-all ${
                      isSelected
                        ? 'pg-surface-inset ring-1 ring-pg-focus'
                        : 'pg-surface-raised-sm hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: rec.color }}
                        />
                        <Icon className="h-3.5 w-3.5 text-pg-text-muted" aria-hidden="true" />
                        <span className="text-[11px] font-semibold capitalize text-pg-text">
                          {rec.type === 'straight_line'
                            ? rec.line?.kind === 'callout'
                              ? 'Callout Line'
                              : rec.line?.kind === 'margin_bar'
                                ? 'Margin Bar'
                                : 'Rule Line'
                            : rec.type.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-pg-text-subtle">
                        <span className="rounded bg-pg-accent-soft px-1.5 py-0.5 font-semibold text-pg-accent">
                          p.{rec.pageIndex + 1}
                        </span>
                        <span>{formatRelativeTime(rec.updatedAt)}</span>
                      </div>
                    </div>

                    {rec.quoteText ? (
                      <blockquote
                        className="line-clamp-3 border-l-2 pl-2.5 text-[11px] leading-relaxed text-pg-text-muted"
                        style={{ borderLeftColor: rec.color }}
                      >
                        “{rec.quoteText}”
                      </blockquote>
                    ) : null}

                    {rec.comment ? (
                      <p className="line-clamp-2 text-xs font-medium leading-relaxed text-pg-text">
                        {rec.comment}
                      </p>
                    ) : !rec.quoteText ? (
                      <p className="text-[11px] italic text-pg-text-subtle">
                        Click to jump &amp; add a note
                      </p>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
    </>
  );
}
