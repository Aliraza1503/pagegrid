import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileDown,
  Home,
  LayoutGrid,
  Maximize2,
  MessageSquareText,
  Minus,
  Moon,
  MoreVertical,
  MoveHorizontal,
  PanelLeft,
  PenTool,
  Plus,
  RotateCw,
  ScrollText,
  Search,
  Square,
  Sun,
} from 'lucide-react';
import { MAX_ZOOM, MIN_ZOOM } from '../lib/viewportMath';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useReaderStore } from '../store/useReaderStore';
import type { CanvasFilterMode, LayoutMode, ReadingTheme } from '../types/pdf';

interface ToolbarProps {
  onGoHome: () => void;
  onOpenExport: () => void;
  onOpenExportPdf: () => void;
  onOpenOrganizer: () => void;
  onOpenSignature: () => void;
}

const LAYOUT_OPTIONS: ReadonlyArray<{
  value: LayoutMode;
  label: string;
  icon: typeof ScrollText;
}> = [
  { value: 'continuous', label: 'Continuous', icon: ScrollText },
  { value: 'single', label: 'Single page', icon: Square },
  { value: 'dual', label: 'Dual spread', icon: Columns2 },
];

const THEME_OPTIONS: ReadonlyArray<{
  value: ReadingTheme;
  label: string;
  icon: typeof Sun;
}> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'sepia', label: 'Sepia', icon: BookOpen },
];

const FILTER_LABELS: Record<CanvasFilterMode, string> = {
  dim: 'Dim',
  original: 'Orig',
  invert: 'Inv',
};

const FILTER_TITLES: Record<CanvasFilterMode, string> = {
  dim: 'Soft low-glare dim (preserves highlight colors)',
  original: 'Original unadjusted PDF colors',
  invert: 'Inverted dark reading mode',
};

export function Toolbar({
  onGoHome,
  onOpenExport,
  onOpenExportPdf,
  onOpenOrganizer,
  onOpenSignature,
}: ToolbarProps) {
  const docMeta = useReaderStore((s) => s.docMeta);
  const currentPage = useReaderStore((s) => s.currentPage);
  const pageCount = useReaderStore((s) => s.pageCount);
  const zoomMode = useReaderStore((s) => s.zoomMode);
  const zoomLevel = useReaderStore((s) => s.zoomLevel);
  const effectiveZoom = useReaderStore((s) => s.effectiveZoom);
  const rotation = useReaderStore((s) => s.rotation);
  const layoutMode = useReaderStore((s) => s.layoutMode);
  const theme = useReaderStore((s) => s.theme);
  const darkCanvasFilter = useReaderStore((s) => s.darkCanvasFilter);
  const leftDrawerTab = useReaderStore((s) => s.leftDrawerTab);
  const rightDrawerOpen = useReaderStore((s) => s.rightDrawerOpen);
  const searchOpen = useReaderStore((s) => s.searchOpen);
  const hasUnsavedEdits = useReaderStore((s) => s.hasUnsavedEdits);

  const zoomIn = useReaderStore((s) => s.zoomIn);
  const zoomOut = useReaderStore((s) => s.zoomOut);
  const setZoomMode = useReaderStore((s) => s.setZoomMode);
  const rotateClockwise = useReaderStore((s) => s.rotateClockwise);
  const setLayoutMode = useReaderStore((s) => s.setLayoutMode);
  const setTheme = useReaderStore((s) => s.setTheme);
  const cycleDarkCanvasFilter = useReaderStore((s) => s.cycleDarkCanvasFilter);
  const goToPage = useReaderStore((s) => s.goToPage);
  const toggleLeftDrawer = useReaderStore((s) => s.toggleLeftDrawer);
  const toggleRightDrawer = useReaderStore((s) => s.toggleRightDrawer);
  const setSearchOpen = useReaderStore((s) => s.setSearchOpen);

  const annotationCount = useAnnotationStore((s) => Object.keys(s.annotationsById).length);

  const [pageInput, setPageInput] = useState(String(currentPage));
  const [isEditingPage, setIsEditingPage] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const displayedScale = zoomMode === 'custom' ? zoomLevel : effectiveZoom;
  const zoomPercent = Math.round(displayedScale * 100);
  const canZoomOut = displayedScale > MIN_ZOOM + 0.005;
  const canZoomIn = displayedScale < MAX_ZOOM - 0.005;
  const isFilterActive = darkCanvasFilter !== 'original';

  const commitPageInput = (): void => {
    const parsed = Number.parseInt(pageInput.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1 && pageCount > 0) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
    setIsEditingPage(false);
  };

  const handlePageSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    commitPageInput();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  return (
    <div className="pg-safe-top pointer-events-none fixed inset-x-0 top-0 z-30 px-2.5 sm:px-3">
      <header className="pointer-events-auto relative flex h-12 w-full items-center justify-between gap-1.5 rounded-2xl border border-pg-rim bg-pg-toolbar px-2 shadow-toolbar backdrop-blur-md sm:gap-2 sm:px-2.5">
        {/* Left: Home, Left Drawer & Document Name */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            onClick={onGoHome}
            title="Back to PageGrid Library"
            aria-label="Back to PageGrid Library"
            className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-pg-text transition-colors hover:text-pg-accent"
          >
            <Home className="h-3.5 w-3.5 text-pg-accent" aria-hidden="true" />
            <span className="hidden lg:inline">PageGrid</span>
          </button>

          <button
            type="button"
            onClick={() => toggleLeftDrawer('thumbnails')}
            aria-pressed={leftDrawerTab !== null}
            aria-label="Toggle navigation drawer"
            title="Pages, Outline & Bookmarks (Ctrl+B)"
            className={`pg-focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all ${
              leftDrawerTab !== null
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div className="h-4 w-px shrink-0 bg-pg-border" aria-hidden="true" />

          <span
            className="truncate text-sm font-semibold text-pg-text"
            title={docMeta?.name ?? 'Untitled PDF'}
          >
            {docMeta?.name ?? 'Untitled PDF'}
          </span>
        </div>

        {/* Center: Page Jump + Zoom Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Page navigation */}
          <div className="pg-surface-inset flex items-center gap-0.5 rounded-full px-1 py-0.5">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              title="Previous page"
              className="pg-focus-ring rounded-full p-1 text-pg-text-muted transition-colors hover:bg-pg-surface hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <form onSubmit={handlePageSubmit} className="flex items-center gap-1 px-0.5">
              <input
                type="text"
                inputMode="numeric"
                aria-label="Current page number"
                value={isEditingPage ? pageInput : String(currentPage)}
                onFocus={(event) => {
                  setPageInput(String(currentPage));
                  setIsEditingPage(true);
                  event.target.select();
                }}
                onChange={(event) => {
                  const sanitized = event.target.value.replace(/[^\d]/g, '');
                  setPageInput(sanitized);
                }}
                onBlur={commitPageInput}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setPageInput(String(currentPage));
                    setIsEditingPage(false);
                    event.currentTarget.blur();
                  }
                }}
                className="pg-focus-ring h-6 w-11 rounded-full border border-pg-rim bg-pg-surface px-1 text-center font-mono text-xs font-semibold text-pg-text"
              />
              <span className="select-none pr-0.5 font-mono text-xs text-pg-text-subtle">
                / {pageCount || 0}
              </span>
            </form>

            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= pageCount}
              aria-label="Next page"
              title="Next page"
              className="pg-focus-ring rounded-full p-1 text-pg-text-muted transition-colors hover:bg-pg-surface hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Zoom controls */}
          <div className="pg-surface-inset hidden items-center gap-0.5 rounded-full p-0.5 sm:flex">
            <button
              type="button"
              onClick={zoomOut}
              disabled={!canZoomOut}
              aria-label="Zoom out"
              title="Zoom out (Ctrl -)"
              className="pg-focus-ring rounded-full p-1.5 text-pg-text-muted transition-colors hover:bg-pg-surface hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span
              className="min-w-[3rem] select-none text-center font-mono text-xs font-semibold text-pg-text"
              aria-live="polite"
              title="Current zoom level"
            >
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={zoomIn}
              disabled={!canZoomIn}
              aria-label="Zoom in"
              title="Zoom in (Ctrl +)"
              className="pg-focus-ring rounded-full p-1.5 text-pg-text-muted transition-colors hover:bg-pg-surface hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="mx-0.5 h-4 w-px bg-pg-border" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setZoomMode('fit-width')}
              aria-pressed={zoomMode === 'fit-width'}
              title="Fit width (Ctrl 0)"
              className={`pg-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-all ${
                zoomMode === 'fit-width'
                  ? 'pg-pill-primary'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              <MoveHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Fit Width</span>
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit-page')}
              aria-pressed={zoomMode === 'fit-page'}
              title="Fit page"
              className={`pg-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-all ${
                zoomMode === 'fit-page'
                  ? 'pg-pill-primary'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Fit Page</span>
            </button>
          </div>
        </div>

        {/* Right: Search, Annotations, Export, Rotate, Layout, Filter, Theme */}
        <div className="flex flex-1 items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen(!searchOpen)}
            aria-pressed={searchOpen}
            aria-label="Search document"
            title="Search in PDF (Ctrl+F)"
            className={`pg-focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all ${
              searchOpen
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleRightDrawer}
            aria-pressed={rightDrawerOpen}
            aria-label="Toggle annotations review drawer"
            title="Annotations & Notes Drawer"
            className={`pg-focus-ring relative inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold transition-all ${
              rightDrawerOpen
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            {annotationCount > 0 ? (
              <span className="font-mono text-[10px]">{annotationCount}</span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onOpenSignature}
            aria-label="Open signature studio"
            title="Sign PDF (draw, type, or upload signature)"
            className="pg-focus-ring pg-surface-raised-sm hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-pg-text-muted transition-colors hover:text-pg-text md:inline-flex"
          >
            <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenOrganizer}
            aria-label="Organize PDF pages"
            title="Organize Pages (reorder, rotate, extract, merge)"
            className="pg-focus-ring pg-surface-raised-sm hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-pg-text-muted transition-colors hover:text-pg-text md:inline-flex"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            aria-label="Export study notes"
            title="Export Notes (Markdown / JSON)"
            className="pg-focus-ring pg-surface-raised-sm hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-pg-text-muted transition-colors hover:text-pg-text xl:inline-flex"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenExportPdf}
            aria-label="Export annotated PDF"
            title={hasUnsavedEdits ? 'Export PDF (unsaved edits ready)' : 'Export PDF / Print'}
            className="pg-focus-ring pg-pill-primary relative inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">PDF</span>
            {hasUnsavedEdits ? (
              <span
                aria-hidden="true"
                className="pg-alert-led absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-pg-surface"
              />
            ) : null}
          </button>

          <div className="mx-0.5 hidden h-4 w-px bg-pg-border sm:block" aria-hidden="true" />

          <button
            type="button"
            onClick={rotateClockwise}
            title={`Rotate 90° clockwise (current: ${rotation}°, shortcut: R)`}
            aria-label={`Rotate 90 degrees clockwise, currently ${rotation} degrees`}
            className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-pg-text-muted transition-colors hover:text-pg-text"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden font-mono text-[11px] xl:inline">{rotation}°</span>
          </button>

          {/* Layout mode switcher */}
          <div
            role="group"
            aria-label="Layout mode"
            className="pg-surface-inset hidden items-center rounded-full p-0.5 md:flex"
          >
            {LAYOUT_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = layoutMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setLayoutMode(option.value)}
                  aria-pressed={active}
                  aria-label={`${option.label} layout`}
                  title={option.label}
                  className={`pg-focus-ring rounded-full p-1.5 transition-all ${
                    active
                      ? 'pg-surface-raised-sm text-pg-accent'
                      : 'text-pg-text-subtle hover:text-pg-text'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {/* Toggleable Dark PDF Canvas Comfort Filter */}
          {theme === 'dark' ? (
            <button
              type="button"
              onClick={cycleDarkCanvasFilter}
              title={`PDF Canvas Filter: ${FILTER_TITLES[darkCanvasFilter]} (click to cycle)`}
              aria-label={`Cycle PDF canvas comfort filter, currently ${FILTER_TITLES[darkCanvasFilter]}`}
              className="pg-focus-ring pg-surface-raised-sm hidden h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold text-pg-text transition-colors sm:inline-flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isFilterActive ? 'pg-alert-led' : 'bg-pg-text-subtle/50'
                }`}
              />
              <span className="font-mono">{FILTER_LABELS[darkCanvasFilter]}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label="More reader tools"
            className={`pg-focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all md:hidden ${
              mobileMenuOpen
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <MoreVertical className="h-4 w-4" aria-hidden="true" />
          </button>

          {/* Theme switcher */}
          <div
            role="group"
            aria-label="Reading theme"
            className="pg-surface-inset hidden items-center rounded-full p-0.5 md:flex"
          >
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = theme === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTheme(option.value)}
                  aria-pressed={active}
                  aria-label={`${option.label} theme`}
                  title={`${option.label} theme`}
                  className={`pg-focus-ring rounded-full p-1.5 transition-all ${
                    active
                      ? 'pg-surface-raised-sm text-pg-accent'
                      : 'text-pg-text-subtle hover:text-pg-text'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Mobile Overflow Tools Menu (< md) */}
      {mobileMenuOpen ? (
        <>
          <div
            role="presentation"
            onClick={() => setMobileMenuOpen(false)}
            className="pointer-events-auto fixed inset-0 z-20 md:hidden"
          />
          <div className="pointer-events-auto pg-surface-raised absolute right-2.5 top-[calc(100%+6px)] z-30 w-64 space-y-2.5 rounded-card-lg p-3 shadow-modal md:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSignature();
                }}
                className="pg-focus-ring pg-surface-raised-sm inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-pg-text"
              >
                <PenTool className="h-3.5 w-3.5 text-pg-accent" aria-hidden="true" />
                Sign
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenOrganizer();
                }}
                className="pg-focus-ring pg-surface-raised-sm inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-pg-text"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-pg-accent" aria-hidden="true" />
                Pages
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setZoomMode('fit-width');
                }}
                className={`pg-focus-ring inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                  zoomMode === 'fit-width' ? 'pg-pill-primary' : 'pg-surface-raised-sm text-pg-text'
                }`}
              >
                <MoveHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Fit Width
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenExport();
                }}
                className="pg-focus-ring pg-surface-raised-sm inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-pg-text"
              >
                <Download className="h-3.5 w-3.5 text-pg-accent" aria-hidden="true" />
                Notes
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-pg-rim pt-2">
              <span className="text-[11px] font-medium text-pg-text-muted">Layout</span>
              <div className="pg-surface-inset flex items-center rounded-full p-0.5">
                {LAYOUT_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const active = layoutMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setLayoutMode(option.value)}
                      aria-label={`${option.label} layout`}
                      className={`pg-focus-ring rounded-full p-1.5 ${
                        active ? 'pg-surface-raised-sm text-pg-accent' : 'text-pg-text-subtle'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-pg-rim pt-2">
              <span className="text-[11px] font-medium text-pg-text-muted">Theme</span>
              <div className="pg-surface-inset flex items-center rounded-full p-0.5">
                {THEME_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const active = theme === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setTheme(option.value)}
                      aria-label={`${option.label} theme`}
                      className={`pg-focus-ring rounded-full p-1.5 ${
                        active ? 'pg-surface-raised-sm text-pg-accent' : 'text-pg-text-subtle'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            {theme === 'dark' ? (
              <button
                type="button"
                onClick={cycleDarkCanvasFilter}
                className="pg-focus-ring pg-surface-raised-sm flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-pg-text"
              >
                <span>PDF Filter</span>
                <span className="font-mono text-pg-accent">{FILTER_LABELS[darkCanvasFilter]}</span>
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
