import { useEffect, useRef, useState } from 'react';
import { Check, MessageSquare, Trash2, X } from 'lucide-react';
import type { AnnotationRecord } from '../types/annotations';

interface NotePopoverProps {
  annotation: AnnotationRecord;
  /** Anchor coordinates inside the page container in CSS pixels */
  anchorX: number;
  anchorY: number;
  containerWidth: number;
  containerHeight: number;
  onSave: (comment: string) => void;
  onDelete: () => void;
  onClose: () => void;
}

const POPOVER_WIDTH = 264;
const POPOVER_EST_HEIGHT = 210;
const EDGE_MARGIN = 12;

export function NotePopover({
  annotation,
  anchorX,
  anchorY,
  containerWidth,
  containerHeight,
  onSave,
  onDelete,
  onClose,
}: NotePopoverProps) {
  const [draft, setDraft] = useState(annotation.comment ?? '');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDraft(annotation.comment ?? '');
  }, [annotation.id, annotation.comment]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [annotation.id]);

  // Keep popover cleanly inside page bounds even near right/bottom edges.
  const maxLeft = Math.max(EDGE_MARGIN, containerWidth - POPOVER_WIDTH - EDGE_MARGIN);
  const rawLeft =
    anchorX + 18 + POPOVER_WIDTH > containerWidth
      ? anchorX - POPOVER_WIDTH - 14
      : anchorX + 18;
  const left = Math.min(Math.max(EDGE_MARGIN, rawLeft), maxLeft);

  const maxTop = Math.max(EDGE_MARGIN, containerHeight - POPOVER_EST_HEIGHT - EDGE_MARGIN);
  const rawTop =
    anchorY + POPOVER_EST_HEIGHT > containerHeight ? anchorY - POPOVER_EST_HEIGHT + 14 : anchorY - 12;
  const top = Math.min(Math.max(EDGE_MARGIN, rawTop), maxTop);

  const handleSave = (): void => {
    onSave(draft.trim());
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Annotation note editor"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      style={{
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${POPOVER_WIDTH}px`,
      }}
      className="pg-surface-raised pointer-events-auto absolute z-30 rounded-card p-3.5 text-pg-text shadow-modal"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2">
          <span
            className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
            style={{ backgroundColor: annotation.color }}
            aria-hidden="true"
          />
          <MessageSquare className="h-3.5 w-3.5 text-pg-text-muted" aria-hidden="true" />
          <span className="text-xs font-semibold capitalize text-pg-text">
            {annotation.type.replace('_', ' ')} note
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close note editor"
          className="pg-focus-ring rounded-full p-1 text-pg-text-subtle transition-colors hover:bg-pg-tint hover:text-pg-text"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Optional quoted text snippet */}
      {annotation.quoteText ? (
        <blockquote className="mb-2.5 line-clamp-2 rounded-lg border-l-2 bg-pg-tint/70 px-2.5 py-1.5 text-[11px] italic text-pg-text-muted" style={{ borderLeftColor: annotation.color }}>
          “{annotation.quoteText}”
        </blockquote>
      ) : null}

      {/* Comment textarea */}
      <textarea
        ref={textareaRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            handleSave();
          }
        }}
        rows={3}
        placeholder="Add a note… (Ctrl+Enter to save)"
        className="pg-focus-ring pg-surface-inset w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed text-pg-text placeholder:text-pg-text-subtle"
      />

      {/* Actions */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete annotation"
          className="pg-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-pg-accent-alert transition-colors hover:bg-pg-danger-soft"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Delete</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="pg-focus-ring pg-surface-raised-sm rounded-full px-3 py-1.5 text-[11px] font-medium text-pg-text-muted hover:text-pg-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="pg-focus-ring pg-pill-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save</span>
          </button>
        </div>
      </div>
    </div>
  );
}
