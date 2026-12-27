import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode, FileText, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  copyTextToClipboard,
  formatAnnotationsAsJson,
  formatAnnotationsAsMarkdown,
  triggerFileDownload,
} from '../lib/exportNotes';
import type { AnnotationRecord } from '../types/annotations';

interface ExportNotesModalProps {
  isOpen: boolean;
  docName: string;
  allAnnotations: AnnotationRecord[];
  filteredAnnotations: AnnotationRecord[];
  filterSummary: string | null;
  onClose: () => void;
}

type ExportFormat = 'markdown' | 'json';
type ExportScope = 'all' | 'filtered';

export function ExportNotesModal({
  isOpen,
  docName,
  allAnnotations,
  filteredAnnotations,
  filterSummary,
  onClose,
}: ExportNotesModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [scope, setScope] = useState<ExportScope>(filterSummary ? 'filtered' : 'all');
  const [copied, setCopied] = useState(false);

  useFocusTrap(dialogRef, isOpen, onClose);

  const selectedRecords = scope === 'filtered' && filterSummary ? filteredAnnotations : allAnnotations;
  const activeSummary = scope === 'filtered' && filterSummary ? filterSummary : undefined;

  const previewText = useMemo(() => {
    if (!isOpen) return '';
    return format === 'markdown'
      ? formatAnnotationsAsMarkdown(docName, selectedRecords, { filterSummary: activeSummary })
      : formatAnnotationsAsJson(docName, selectedRecords, { filterSummary: activeSummary });
  }, [isOpen, format, docName, selectedRecords, activeSummary]);

  if (!isOpen) {
    return null;
  }

  const baseName = docName.replace(/\.pdf$/i, '').replace(/[^\w-]+/g, '_') || 'pagegrid_notes';

  const handleCopy = async (): Promise<void> => {
    const ok = await copyTextToClipboard(previewText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = (): void => {
    if (format === 'markdown') {
      triggerFileDownload(`${baseName}_notes.md`, previewText, 'text/markdown;charset=utf-8');
    } else {
      triggerFileDownload(`${baseName}_notes.json`, previewText, 'application/json;charset=utf-8');
    }
  };

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Export study notes"
        className="pg-surface-raised flex max-h-[85vh] w-full max-w-2xl flex-col rounded-card-lg p-5 text-pg-text shadow-modal"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4">
          <div>
            <h2 className="text-base font-bold tracking-tight text-pg-text">Export Notes</h2>
            <p className="mt-0.5 text-xs text-pg-text-muted">
              {selectedRecords.length} annotation{selectedRecords.length === 1 ? '' : 's'} ready to
              export from <span className="font-medium text-pg-text">{docName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Format & Scope Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div
            role="group"
            aria-label="Export format"
            className="pg-surface-inset flex items-center rounded-full p-0.5"
          >
            <button
              type="button"
              aria-pressed={format === 'markdown'}
              onClick={() => setFormat('markdown')}
              className={`pg-focus-ring inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                format === 'markdown'
                  ? 'pg-surface-raised-sm text-pg-accent'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Markdown</span>
            </button>
            <button
              type="button"
              aria-pressed={format === 'json'}
              onClick={() => setFormat('json')}
              className={`pg-focus-ring inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                format === 'json'
                  ? 'pg-surface-raised-sm text-pg-accent'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              <FileCode className="h-3.5 w-3.5" aria-hidden="true" />
              <span>JSON</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="Export scope"
            className="pg-surface-inset flex items-center rounded-full p-0.5"
          >
            <button
              type="button"
              aria-pressed={scope === 'all'}
              onClick={() => setScope('all')}
              className={`pg-focus-ring rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                scope === 'all'
                  ? 'pg-surface-raised-sm text-pg-accent'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              Full ({allAnnotations.length})
            </button>
            <button
              type="button"
              disabled={!filterSummary}
              aria-pressed={scope === 'filtered'}
              onClick={() => setScope('filtered')}
              className={`pg-focus-ring rounded-full px-3 py-1.5 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                scope === 'filtered' && filterSummary
                  ? 'pg-surface-raised-sm text-pg-accent'
                  : 'text-pg-text-muted hover:text-pg-text'
              }`}
            >
              Filtered ({filteredAnnotations.length})
            </button>
          </div>
        </div>

        {/* Preview pane */}
        <pre className="pg-scroll pg-surface-inset min-h-[220px] flex-1 overflow-auto rounded-card p-4 font-mono text-[11px] leading-relaxed text-pg-text">
          {previewText}
        </pre>

        {/* Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              void handleCopy();
            }}
            className="pg-focus-ring pg-surface-raised-sm inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-pg-text hover:text-pg-accent"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-pg-badge-sheet" aria-hidden="true" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy to clipboard</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="pg-focus-ring pg-pill-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download {format === 'markdown' ? '.md' : '.json'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
