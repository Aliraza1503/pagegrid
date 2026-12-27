import { useEffect, useRef } from 'react';
import {
  CaseSensitive,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  WholeWord,
  X,
} from 'lucide-react';
import { useReaderStore } from '../store/useReaderStore';

interface SearchBarProps {
  onClose: () => void;
}

export function SearchBar({ onClose }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const searchOpen = useReaderStore((s) => s.searchOpen);
  const searchQuery = useReaderStore((s) => s.searchQuery);
  const searchCaseSensitive = useReaderStore((s) => s.searchCaseSensitive);
  const searchWholeWord = useReaderStore((s) => s.searchWholeWord);
  const searchMatches = useReaderStore((s) => s.searchMatches);
  const searchIndexProgress = useReaderStore((s) => s.searchIndexProgress);
  const activeMatchIndex = useReaderStore((s) => s.activeMatchIndex);
  const isSearching = useReaderStore((s) => s.isSearching);

  const setSearchQuery = useReaderStore((s) => s.setSearchQuery);
  const toggleSearchCaseSensitive = useReaderStore((s) => s.toggleSearchCaseSensitive);
  const toggleSearchWholeWord = useReaderStore((s) => s.toggleSearchWholeWord);
  const nextSearchMatch = useReaderStore((s) => s.nextSearchMatch);
  const prevSearchMatch = useReaderStore((s) => s.prevSearchMatch);

  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  if (!searchOpen) {
    return null;
  }

  const totalMatches = searchMatches.length;
  const activeMatch =
    activeMatchIndex >= 0 && activeMatchIndex < totalMatches
      ? searchMatches[activeMatchIndex]
      : undefined;
  const isIndexing = searchIndexProgress < 1 && searchIndexProgress > 0;
  const hasQuery = searchQuery.trim().length > 0;

  return (
    <div
      role="search"
      aria-label="Search in document"
      className="pg-surface-raised absolute right-3 top-[66px] z-30 w-[min(368px,calc(100%-1.5rem))] overflow-hidden rounded-card-lg p-3 shadow-modal backdrop-blur-md"
    >
      <div className="flex items-center gap-2">
        <div className="pg-search-bar flex h-9 flex-1 items-center rounded-full px-3 focus-within:ring-2 focus-within:ring-pg-focus">
          {isSearching ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-pg-accent" aria-hidden="true" />
          ) : (
            <Search className="h-3.5 w-3.5 shrink-0 text-pg-text-subtle" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) {
                  prevSearchMatch();
                } else {
                  nextSearchMatch();
                }
              }
            }}
            placeholder="Find in document…"
            aria-label="Search query"
            className="w-full bg-transparent px-2 text-xs text-pg-text placeholder:text-pg-text-subtle focus:outline-none"
          />
          {hasQuery ? (
            <span className="shrink-0 font-mono text-[11px] font-medium text-pg-text-muted">
              {totalMatches > 0 ? `${activeMatchIndex + 1} / ${totalMatches}` : isSearching ? '…' : '0 / 0'}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close search"
          title="Close search (Esc)"
          className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Filter toggles + Prev / Next */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleSearchCaseSensitive}
            aria-pressed={searchCaseSensitive}
            title="Match case"
            className={`pg-focus-ring inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-all ${
              searchCaseSensitive
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <CaseSensitive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Case</span>
          </button>

          <button
            type="button"
            onClick={toggleSearchWholeWord}
            aria-pressed={searchWholeWord}
            title="Whole word"
            className={`pg-focus-ring inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-all ${
              searchWholeWord
                ? 'pg-pill-primary'
                : 'pg-surface-raised-sm text-pg-text-muted hover:text-pg-text'
            }`}
          >
            <WholeWord className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Word</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={prevSearchMatch}
            disabled={totalMatches === 0}
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            className="pg-focus-ring pg-surface-raised-sm rounded-full p-1.5 text-pg-text-muted hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={nextSearchMatch}
            disabled={totalMatches === 0}
            aria-label="Next match"
            title="Next match (Enter)"
            className="pg-focus-ring pg-surface-raised-sm rounded-full p-1.5 text-pg-text-muted hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Active match snippet preview */}
      {activeMatch ? (
        <div className="pg-surface-inset mt-2.5 rounded-xl px-2.5 py-2 text-[11px] leading-relaxed text-pg-text-muted">
          <span className="mr-1.5 rounded bg-pg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-pg-accent">
            p.{activeMatch.pageIndex + 1}
          </span>
          <span className="break-words">{activeMatch.snippet}</span>
        </div>
      ) : null}

      {/* Background worker indexing progress bar */}
      {isIndexing ? (
        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[10px] text-pg-text-subtle">
            <span>Indexing pages in background…</span>
            <span className="font-mono">{Math.round(searchIndexProgress * 100)}%</span>
          </div>
          <div className="pg-surface-inset h-1 w-full overflow-hidden rounded-full">
            <div
              className="h-full rounded-full bg-pg-accent transition-all duration-150"
              style={{ width: `${Math.max(5, Math.round(searchIndexProgress * 100))}%` }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
