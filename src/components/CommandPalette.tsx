import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  actions: CommandPaletteAction[];
  onClose: () => void;
}

function scoreAction(action: CommandPaletteAction, rawQuery: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 1;

  const haystack = `${action.label} ${action.category} ${action.keywords ?? ''}`.toLowerCase();
  const labelLower = action.label.toLowerCase();

  if (labelLower === query) return 100;
  if (labelLower.startsWith(query)) return 80;
  if (labelLower.includes(query)) return 60;
  if (haystack.includes(query)) return 40;

  // Fuzzy ordered subsequence score
  let qi = 0;
  for (let hi = 0; hi < haystack.length && qi < query.length; hi += 1) {
    if (haystack.charAt(hi) === query.charAt(qi)) {
      qi += 1;
    }
  }
  return qi === query.length ? 20 : 0;
}

export function CommandPalette({ isOpen, actions, onClose }: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const handleClose = (): void => {
    setQuery('');
    setActiveIndex(0);
    onClose();
  };

  useFocusTrap(dialogRef, isOpen, handleClose);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 15);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const ranked = useMemo(() => {
    return actions
      .map((action) => ({ action, score: scoreAction(action, query) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.action);
  }, [actions, query]);

  if (!isOpen) return null;

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, ranked.length - 1));

  const execute = (action: CommandPaletteAction | undefined): void => {
    if (!action) return;
    handleClose();
    action.run();
  };

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[14vh] backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="pg-surface-raised flex w-full max-w-lg flex-col overflow-hidden rounded-card-lg text-pg-text shadow-modal"
      >
        <div className="flex items-center gap-2 border-b border-pg-rim px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-pg-text-subtle" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((prev) =>
                  ranked.length === 0 ? 0 : (prev + 1) % ranked.length,
                );
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((prev) =>
                  ranked.length === 0 ? 0 : (prev - 1 + ranked.length) % ranked.length,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(ranked[safeActiveIndex]);
              }
            }}
            placeholder="Type a command or search actions…"
            aria-label="Command palette search"
            className="w-full bg-transparent text-sm text-pg-text placeholder:text-pg-text-subtle focus:outline-none"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close command palette"
            className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="pg-scroll max-h-[340px] overflow-y-auto p-2">
          {ranked.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-pg-text-muted">
              No matching commands for “{query}”
            </div>
          ) : (
            <ul role="listbox" aria-label="Available commands" className="space-y-0.5">
              {ranked.map((action, idx) => {
                const isSelected = idx === safeActiveIndex;
                return (
                  <li key={action.id} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => execute(action)}
                      className={`pg-focus-ring flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${
                        isSelected
                          ? 'pg-pill-primary font-semibold'
                          : 'text-pg-text hover:bg-pg-tint/70'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            isSelected
                              ? 'bg-white/15 text-current'
                              : 'pg-surface-inset text-pg-text-subtle'
                          }`}
                        >
                          {action.category}
                        </span>
                        <span className="truncate">{action.label}</span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {action.shortcut ? (
                          <kbd
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                              isSelected
                                ? 'bg-white/15 text-current'
                                : 'border border-pg-rim bg-pg-track text-pg-text-muted'
                            }`}
                          >
                            {action.shortcut}
                          </kbd>
                        ) : null}
                        {isSelected ? (
                          <CornerDownLeft className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                        ) : null}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
