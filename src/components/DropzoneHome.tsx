import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileText,
  FileType2,
  Folder,
  FolderOpen,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { validatePdfFileMeta } from '../lib/fileGuards';
import { formatFileSize, formatRelativeTime } from '../lib/viewportMath';
import type {
  CanvasFilterMode,
  DocumentSummary,
  LibraryFormatFilter,
  ReadingTheme,
} from '../types/pdf';

type LibrarySection = 'all' | 'recent' | 'reading';

interface DropzoneHomeProps {
  recentDocs: DocumentSummary[];
  isLoadingRecents: boolean;
  isOpening: boolean;
  theme: ReadingTheme;
  darkCanvasFilter: CanvasFilterMode;
  error: string | null;
  onDismissError: () => void;
  onThemeChange: (theme: ReadingTheme) => void;
  onDarkCanvasFilterChange: (mode: CanvasFilterMode) => void;
  onFileSelected: (file: File) => void;
  onOpenRecent: (id: string) => void;
  onDeleteRecent: (id: string) => void;
}

function validatePdfFile(file: File): string | null {
  const result = validatePdfFileMeta(file);
  return result.ok ? null : (result.error ?? 'Invalid PDF file.');
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function PageGridLogo() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="24" height="24" rx="7" fill="var(--pg-accent)" />
      <path
        d="M9 7.5V20.5M14 7.5V20.5M19 7.5V20.5M6.5 11H21.5M6.5 17H21.5"
        stroke="var(--pg-accent-contrast)"
        strokeOpacity="0.3"
        strokeWidth="1.15"
      />
      <path
        d="M7.5 14H20.5"
        stroke="var(--pg-accent-contrast)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

const THEME_OPTIONS: ReadonlyArray<{
  value: ReadingTheme;
  label: string;
  icon: typeof Sun;
}> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'sepia', label: 'Sepia', icon: BookOpen },
];

const FORMAT_CHIPS: ReadonlyArray<{
  value: LibraryFormatFilter;
  label: string;
  badgeLabel: string;
  icon: typeof Folder;
  colorClass: string;
  bgClass: string;
}> = [
  {
    value: 'all',
    label: 'All',
    badgeLabel: 'ALL',
    icon: Folder,
    colorClass: 'text-pg-badge-all',
    bgClass: 'bg-pg-badge-all-soft',
  },
  {
    value: 'pdf',
    label: 'PDF',
    badgeLabel: 'PDF',
    icon: FileText,
    colorClass: 'text-pg-badge-pdf',
    bgClass: 'bg-pg-badge-pdf-soft',
  },
  {
    value: 'doc',
    label: 'Word',
    badgeLabel: 'DOC',
    icon: FileType2,
    colorClass: 'text-pg-badge-doc',
    bgClass: 'bg-pg-badge-doc-soft',
  },
  {
    value: 'sheet',
    label: 'Excel',
    badgeLabel: 'XLS',
    icon: FileSpreadsheet,
    colorClass: 'text-pg-badge-sheet',
    bgClass: 'bg-pg-badge-sheet-soft',
  },
  {
    value: 'slide',
    label: 'PPT',
    badgeLabel: 'PPT',
    icon: Presentation,
    colorClass: 'text-pg-badge-slide',
    bgClass: 'bg-pg-badge-slide-soft',
  },
];

const CANVAS_FILTER_LABELS: Record<CanvasFilterMode, string> = {
  dim: 'Soft Dim',
  original: 'Original',
  invert: 'Inverted',
};

export function DropzoneHome({
  recentDocs,
  isLoadingRecents,
  isOpening,
  theme,
  darkCanvasFilter,
  error,
  onDismissError,
  onThemeChange,
  onDarkCanvasFilterChange,
  onFileSelected,
  onOpenRecent,
  onDeleteRecent,
}: DropzoneHomeProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<LibraryFormatFilter>('all');
  const [section, setSection] = useState<LibrarySection>('all');
  const [railCollapsed, setRailCollapsed] = useState(false);

  const activeError = validationError ?? error;
  const mostRecentDoc = recentDocs[0] ?? null;

  const isNonPdfFormatSelected =
    formatFilter === 'doc' || formatFilter === 'sheet' || formatFilter === 'slide';

  const filteredDocs = useMemo(() => {
    if (isNonPdfFormatSelected) return [];

    const normalizedQuery = searchQuery.trim().toLowerCase();
    return recentDocs.filter((doc) => {
      if (normalizedQuery && !doc.name.toLowerCase().includes(normalizedQuery)) {
        return false;
      }
      if (section === 'reading') {
        return doc.lastPage > 1 && doc.lastPage < doc.pageCount;
      }
      if (section === 'recent') {
        return true;
      }
      return true;
    });
  }, [recentDocs, searchQuery, section, isNonPdfFormatSelected]);

  const displayedDocs = section === 'recent' ? filteredDocs.slice(0, 6) : filteredDocs;
  const inProgressCount = useMemo(
    () => recentDocs.filter((doc) => doc.lastPage > 1 && doc.lastPage < doc.pageCount).length,
    [recentDocs],
  );

  const handleCandidateFile = (file: File | undefined): void => {
    if (!file) return;
    const message = validatePdfFile(file);
    if (message) {
      setValidationError(message);
      return;
    }
    setValidationError(null);
    onDismissError();
    onFileSelected(file);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    handleCandidateFile(file);
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    if (event.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    handleCandidateFile(file);
  };

  const openFilePicker = (): void => {
    if (isOpening) return;
    inputRef.current?.click();
  };

  const cycleFilter = (): void => {
    const next: CanvasFilterMode =
      darkCanvasFilter === 'dim'
        ? 'invert'
        : darkCanvasFilter === 'invert'
          ? 'original'
          : 'dim';
    onDarkCanvasFilterChange(next);
  };

  const isComfortActive = darkCanvasFilter !== 'original';

  return (
    <div
      className="relative flex h-full w-full overflow-hidden bg-pg-canvas text-pg-text"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleInputChange}
        className="sr-only"
        aria-label="Choose a PDF file"
      />

      {/* Full-viewport drag-and-drop overlay */}
      {isDragging ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-pg-canvas/80 p-6 backdrop-blur-sm"
        >
          <div className="pg-surface-raised flex w-full max-w-md flex-col items-center rounded-card-lg border-2 border-dashed border-pg-focus px-8 py-12 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-pg-accent text-pg-accent-contrast shadow-pg-raised-sm">
              <Upload className="h-6 w-6" />
            </div>
            <p className="text-lg font-semibold tracking-tight text-pg-text">
              Drop your PDF to open
            </p>
            <p className="mt-1 text-sm text-pg-text-muted">
              Processed locally and saved to pagegrid_db
            </p>
          </div>
        </div>
      ) : null}

      {/* Collapsible Desktop Side Rail */}
      <aside
        aria-label="Library navigation"
        className={`relative z-20 hidden shrink-0 flex-col border-r border-pg-rim bg-pg-rail backdrop-blur-md transition-[width] duration-200 lg:flex ${
          railCollapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {/* Rail Header */}
        <div
          className={`flex h-16 shrink-0 items-center ${
            railCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {railCollapsed ? (
            <button
              type="button"
              onClick={() => setRailCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="pg-focus-ring rounded-xl p-1 transition-transform hover:scale-105"
            >
              <PageGridLogo />
            </button>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <PageGridLogo />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold tracking-tight text-pg-text">
                    PageGrid
                  </div>
                  <div className="truncate font-mono text-[10px] uppercase tracking-wider text-pg-text-subtle">
                    Stage 1 · Reader
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRailCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="pg-focus-ring pg-surface-raised-sm rounded-lg p-1.5 text-pg-text-muted transition-colors hover:text-pg-text"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        {/* Open PDF CTA */}
        <div className={`px-3 pb-4 ${railCollapsed ? 'flex justify-center' : ''}`}>
          <button
            type="button"
            onClick={openFilePicker}
            disabled={isOpening}
            title="Open PDF"
            className={`pg-focus-ring pg-pill-primary inline-flex items-center justify-center gap-2 rounded-full font-medium disabled:opacity-60 ${
              railCollapsed ? 'h-10 w-10 p-0' : 'h-10 w-full px-4 text-sm'
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {railCollapsed ? null : <span>{isOpening ? 'Opening…' : 'Open PDF'}</span>}
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 space-y-1.5 px-3">
          {(
            [
              {
                id: 'all' as const,
                label: 'All Documents',
                icon: FolderOpen,
                count: recentDocs.length,
              },
              {
                id: 'recent' as const,
                label: 'Recently Added',
                icon: Clock,
                count: Math.min(recentDocs.length, 6),
              },
              {
                id: 'reading' as const,
                label: 'In Progress',
                icon: BookOpen,
                count: inProgressCount,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  setSection(item.id);
                  if (isNonPdfFormatSelected) setFormatFilter('all');
                }}
                className={`pg-focus-ring flex w-full items-center rounded-xl transition-all ${
                  railCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5 text-sm'
                } ${
                  active
                    ? 'pg-surface-inset font-semibold text-pg-accent'
                    : 'font-medium text-pg-text-muted hover:bg-pg-tint/70 hover:text-pg-text'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {railCollapsed ? null : <span className="truncate">{item.label}</span>}
                </span>
                {railCollapsed ? null : (
                  <span className="font-mono text-[11px] text-pg-text-subtle">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Controls in Rail: Expand, Theme, Dark Comfort LED Toggle */}
        <div className="space-y-3 border-t border-pg-rim p-3">
          {railCollapsed ? (
            <button
              type="button"
              onClick={() => setRailCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="pg-focus-ring pg-surface-raised-sm mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-pg-text-muted hover:text-pg-text"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          {!railCollapsed && theme === 'dark' ? (
            <button
              type="button"
              onClick={cycleFilter}
              title="Cycle PDF dark comfort filter (Soft Dim / Inverted / Original)"
              className="pg-focus-ring pg-surface-raised-sm flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-pg-text">
                  Canvas Filter
                </div>
                <div className="text-[11px] text-pg-text-muted">
                  {CANVAS_FILTER_LABELS[darkCanvasFilter]}
                </div>
              </div>
              <div className="pg-surface-inset flex h-7 w-14 shrink-0 items-center rounded-lg p-1">
                <span
                  className={`flex h-5 w-6 items-center justify-center rounded-md font-mono text-[9px] font-bold transition-transform ${
                    isComfortActive
                      ? 'pg-alert-led translate-x-6 text-white'
                      : 'translate-x-0 bg-pg-surface-elevated text-pg-text-subtle'
                  }`}
                >
                  {isComfortActive ? 'ON' : 'OFF'}
                </span>
              </div>
            </button>
          ) : null}

          {!railCollapsed ? (
            <div
              role="group"
              aria-label="Theme mode"
              className="pg-surface-inset flex items-center rounded-full p-1"
            >
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onThemeChange(option.value)}
                    className={`pg-focus-ring flex flex-1 items-center justify-center gap-1 rounded-full py-1.5 text-[11px] font-medium transition-all ${
                      active
                        ? 'pg-surface-raised-sm text-pg-text'
                        : 'text-pg-text-subtle hover:text-pg-text'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${active ? 'text-pg-accent' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </aside>

      {/* Main Content Area with Hero Wash */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        <div className="pg-scroll relative flex-1 overflow-y-auto pb-28">
          {/* Hero Wash Backdrop */}
          <div className="pg-hero-wash relative">
            <div
              aria-hidden="true"
              className="pg-grid-backdrop pointer-events-none absolute inset-0 opacity-45"
            />

            <div className="relative mx-auto w-full max-w-4xl px-5 pb-6 pt-6 sm:px-8 sm:pt-8">
              {/* Mobile/Compact Brand + Header Row */}
              <header className="flex items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="lg:hidden">
                    <PageGridLogo />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-pg-text-muted">
                      {getGreeting()}
                    </p>
                    <h1 className="truncate text-2xl font-bold tracking-tight text-pg-text sm:text-3xl">
                      Reader Library
                    </h1>
                  </div>
                </div>

                {/* Compact circular top-right actions matching reference */}
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    disabled={isOpening}
                    title="Open PDF from device"
                    aria-label="Open PDF from device"
                    className="pg-focus-ring pg-surface-raised-sm inline-flex h-10 w-10 items-center justify-center rounded-full text-pg-text transition-colors hover:text-pg-accent disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {theme === 'dark' ? (
                    <button
                      type="button"
                      onClick={cycleFilter}
                      title={`PDF canvas filter: ${CANVAS_FILTER_LABELS[darkCanvasFilter]}`}
                      aria-label={`Cycle PDF canvas filter, currently ${CANVAS_FILTER_LABELS[darkCanvasFilter]}`}
                      className="pg-focus-ring pg-surface-raised-sm inline-flex h-10 items-center gap-2 rounded-full px-3 text-xs font-medium text-pg-text lg:hidden"
                    >
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          isComfortActive ? 'pg-alert-led' : 'bg-pg-text-subtle/50'
                        }`}
                      />
                      <span>{CANVAS_FILTER_LABELS[darkCanvasFilter]}</span>
                    </button>
                  ) : null}

                  <div
                    role="group"
                    aria-label="Reading theme"
                    className="pg-surface-raised-sm inline-flex items-center rounded-full p-1 lg:hidden"
                  >
                    {THEME_OPTIONS.map((option) => {
                      const Icon = option.icon;
                      const active = theme === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={active}
                          aria-label={`${option.label} theme`}
                          onClick={() => onThemeChange(option.value)}
                          className={`pg-focus-ring rounded-full p-1.5 transition-colors ${
                            active
                              ? 'bg-pg-accent text-pg-accent-contrast'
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

              {/* Search Bar */}
              <div className="mt-6">
                <label htmlFor="pg-library-search" className="sr-only">
                  Search your documents
                </label>
                <div className="pg-search-bar relative flex items-center rounded-full focus-within:ring-2 focus-within:ring-pg-focus">
                  <Search
                    className="pointer-events-none ml-4 h-4 w-4 shrink-0 text-pg-text-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id="pg-library-search"
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search your documents…"
                    className="h-12 w-full bg-transparent px-3 pr-4 text-sm text-pg-text placeholder:text-pg-text-subtle focus:outline-none"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="pg-focus-ring mr-2 rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Format Filter Chips Row */}
              <div
                role="tablist"
                aria-label="Document format filters"
                className="mt-6 flex items-stretch gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-5 sm:gap-3.5 sm:overflow-visible"
              >
                {FORMAT_CHIPS.map((chip) => {
                  const Icon = chip.icon;
                  const active = formatFilter === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFormatFilter(chip.value)}
                      className={`pg-focus-ring group flex min-w-[78px] shrink-0 flex-col items-center gap-2 rounded-card px-3 py-3 text-center transition-all sm:min-w-0 ${
                        active
                          ? 'pg-surface-inset ring-1 ring-pg-focus/45'
                          : 'pg-surface-raised-sm hover:-translate-y-0.5'
                      }`}
                    >
                      <span
                        className={`flex h-11 w-11 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${chip.bgClass} ${chip.colorClass}`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          active ? 'text-pg-accent' : 'text-pg-text-muted group-hover:text-pg-text'
                        }`}
                      >
                        {chip.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Body Stack */}
          <main className="mx-auto w-full max-w-4xl space-y-6 px-5 pt-2 sm:px-8">
            {/* Error Banner */}
            {activeError ? (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-card border border-pg-danger/30 bg-pg-danger-soft px-4 py-3 text-sm text-pg-danger"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{activeError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    onDismissError();
                  }}
                  aria-label="Dismiss error"
                  className="pg-focus-ring rounded-lg p-1 hover:bg-pg-danger/10"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {/* Recently Added Banner (Deep Slate-Teal in Light / Neuromorphic Amber in Dark) */}
            {mostRecentDoc ? (
              <button
                type="button"
                onClick={() => onOpenRecent(mostRecentDoc.id)}
                disabled={isOpening}
                className="pg-focus-ring pg-banner-card group flex w-full items-center justify-between gap-4 rounded-card-lg px-5 py-4 text-left transition-transform hover:-translate-y-0.5 disabled:opacity-70"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: 'var(--pg-banner-icon-bg)' }}
                  >
                    <Clock
                      className={`h-5 w-5 ${
                        theme === 'dark' ? 'text-pg-accent' : 'text-white'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold tracking-tight">
                        Recently Added
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--pg-banner-icon-bg)',
                          color: 'var(--pg-banner-muted)',
                        }}
                      >
                        Page {mostRecentDoc.lastPage} / {mostRecentDoc.pageCount}
                      </span>
                    </div>
                    <p
                      className="mt-0.5 truncate text-xs"
                      style={{ color: 'var(--pg-banner-muted)' }}
                    >
                      {mostRecentDoc.name} · {formatRelativeTime(mostRecentDoc.updatedAt)}
                    </p>
                  </div>
                </div>

                <ChevronRight
                  className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5"
                  style={{ color: 'var(--pg-banner-muted)' }}
                  aria-hidden="true"
                />
              </button>
            ) : null}

            {/* Dropzone Upload Card */}
            <section aria-label="Upload a PDF document">
              <div
                role="button"
                tabIndex={0}
                onClick={openFilePicker}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openFilePicker();
                  }
                }}
                aria-disabled={isOpening}
                className={`pg-focus-ring pg-surface-raised group flex cursor-pointer flex-col items-center justify-between gap-4 rounded-card-lg border-2 border-dashed border-pg-border-strong px-6 py-6 text-center transition-all hover:border-pg-focus sm:flex-row sm:text-left ${
                  isOpening ? 'pointer-events-none opacity-70' : ''
                }`}
              >
                <div className="flex flex-col items-center gap-3.5 sm:flex-row">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-pg-badge-pdf-soft text-pg-badge-pdf transition-transform group-hover:scale-105">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold tracking-tight text-pg-text sm:text-base">
                      Drop a PDF anywhere or browse
                    </h2>
                    <p className="mt-0.5 text-xs text-pg-text-muted">
                      Stored locally in <span className="font-mono">pagegrid_db</span> · Up to 250
                      MB · Encrypted PDFs supported
                    </p>
                  </div>
                </div>

                <span className="pg-pill-primary inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold sm:text-sm">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>{isOpening ? 'Opening…' : 'Choose PDF'}</span>
                </span>
              </div>
            </section>

            {/* Documents Grid / List */}
            <section aria-labelledby="pg-documents-heading" className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h2
                    id="pg-documents-heading"
                    className="text-base font-bold tracking-tight text-pg-text"
                  >
                    {section === 'reading'
                      ? 'In Progress'
                      : section === 'recent'
                        ? 'Recently Added'
                        : 'All Documents'}
                  </h2>
                  <span className="pg-surface-inset rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium text-pg-text-muted">
                    {displayedDocs.length}
                  </span>
                </div>

                {section !== 'all' || formatFilter !== 'all' || searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSection('all');
                      setFormatFilter('all');
                      setSearchQuery('');
                    }}
                    className="pg-focus-ring rounded-full px-2.5 py-1 text-xs font-semibold text-pg-focus hover:bg-pg-tint"
                  >
                    See all
                  </button>
                ) : (
                  <span className="text-xs text-pg-text-subtle">
                    Precision PDF reading &amp; straight-line highlighting
                  </span>
                )}
              </div>

              {isNonPdfFormatSelected ? (
                <div className="pg-surface-raised flex flex-col items-center rounded-card-lg px-6 py-10 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-pg-tint text-pg-focus">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-pg-text">
                    {formatFilter === 'doc'
                      ? 'Word documents'
                      : formatFilter === 'sheet'
                        ? 'Excel spreadsheets'
                        : 'PPT presentations'}{' '}
                    aren&apos;t supported in Stage 1
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-pg-text-muted">
                    PageGrid Stage 1 focuses on precision PDF viewing. Choose a PDF file or return
                    to your PDF library.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormatFilter('all')}
                    className="pg-focus-ring pg-pill-primary mt-5 rounded-full px-4 py-2 text-xs font-semibold"
                  >
                    Show PDF library
                  </button>
                </div>
              ) : isLoadingRecents ? (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((index) => (
                    <div key={index} className="pg-surface-raised h-24 rounded-card p-4">
                      <div className="flex items-center gap-3.5">
                        <div className="pg-skeleton h-11 w-11 rounded-xl" />
                        <div className="flex-1 space-y-2">
                          <div className="pg-skeleton h-3.5 w-3/4 rounded" />
                          <div className="pg-skeleton h-3 w-1/2 rounded" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : displayedDocs.length === 0 ? (
                <div className="pg-surface-raised rounded-card-lg px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-pg-text">
                    {searchQuery ? 'No matching PDFs found' : 'Your library is empty'}
                  </p>
                  <p className="mt-1 text-xs text-pg-text-muted">
                    {searchQuery
                      ? `Nothing matched "${searchQuery}". Try another filename.`
                      : 'Open a PDF above to start reading. Your last page, zoom, and rotation save automatically.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  {displayedDocs.map((doc) => {
                    const progressPct =
                      doc.pageCount > 0
                        ? Math.min(100, Math.round((doc.lastPage / doc.pageCount) * 100))
                        : 0;
                    return (
                      <article
                        key={doc.id}
                        className="pg-surface-raised group relative flex flex-col justify-between rounded-card p-4 transition-all hover:-translate-y-0.5 hover:border-pg-border-strong"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenRecent(doc.id)}
                          disabled={isOpening}
                          className="pg-focus-ring flex w-full flex-col rounded-xl text-left disabled:opacity-60"
                        >
                          <div className="flex items-start gap-3.5 pr-8">
                            <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-pg-badge-pdf-soft text-pg-badge-pdf">
                              <FileText className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3
                                className="truncate text-sm font-semibold text-pg-text transition-colors group-hover:text-pg-accent"
                                title={doc.name}
                              >
                                {doc.name}
                              </h3>
                              <p className="mt-0.5 text-xs text-pg-text-muted">
                                {formatRelativeTime(doc.updatedAt)} · {formatFileSize(doc.size)} ·{' '}
                                {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 flex w-full items-center gap-3">
                            <div className="pg-surface-inset h-1.5 flex-1 overflow-hidden rounded-full">
                              <div
                                className="h-full rounded-full bg-pg-accent transition-all"
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                            <span className="shrink-0 font-mono text-[11px] font-medium text-pg-text-muted">
                              p.{doc.lastPage}/{doc.pageCount}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteRecent(doc.id);
                          }}
                          aria-label={`Delete ${doc.name} from recents`}
                          title="Remove from library"
                          className="pg-focus-ring absolute right-3 top-3 rounded-lg p-1.5 text-pg-text-subtle opacity-75 transition-colors hover:bg-pg-danger-soft hover:text-pg-danger hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </main>
        </div>

        {/* Floating Docked Tool Strip */}
        <div
          className={`pg-safe-bottom pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3 transition-[padding] duration-200 ${
            railCollapsed ? 'lg:pl-[calc(72px+1rem)]' : 'lg:pl-[calc(244px+1rem)]'
          }`}
        >
          <div className="pointer-events-auto pg-surface-raised flex items-center gap-1.5 rounded-full px-2.5 py-2 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                setSection('all');
                setFormatFilter('all');
              }}
              aria-label="Library"
              title="Library"
              className={`pg-focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                section === 'all' && formatFilter === 'all'
                  ? 'pg-surface-inset text-pg-accent'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Library</span>
            </button>

            <div className="h-5 w-px bg-pg-border" aria-hidden="true" />

            <button
              type="button"
              onClick={openFilePicker}
              disabled={isOpening}
              className="pg-focus-ring pg-pill-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Open PDF</span>
            </button>

            <div className="h-5 w-px bg-pg-border" aria-hidden="true" />

            <div role="group" aria-label="Switch theme" className="flex items-center gap-0.5">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    title={`${option.label} theme`}
                    aria-label={`${option.label} theme`}
                    onClick={() => onThemeChange(option.value)}
                    className={`pg-focus-ring inline-flex h-9 w-9 items-center justify-center rounded-full transition-all ${
                      active
                        ? 'pg-surface-inset text-pg-accent'
                        : 'text-pg-text-subtle hover:text-pg-text'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            {theme === 'dark' ? (
              <>
                <div className="h-5 w-px bg-pg-border" aria-hidden="true" />
                <button
                  type="button"
                  onClick={cycleFilter}
                  title={`Dark PDF canvas filter: ${CANVAS_FILTER_LABELS[darkCanvasFilter]}`}
                  className="pg-focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-pg-text-muted transition-colors hover:text-pg-text"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isComfortActive ? 'pg-alert-led' : 'bg-pg-text-subtle/50'
                    }`}
                  />
                  <span className="hidden sm:inline">{CANVAS_FILTER_LABELS[darkCanvasFilter]}</span>
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
