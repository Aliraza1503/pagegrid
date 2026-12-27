import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { exportAnnotatedPdf } from '../lib/pdfExporter';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useDocumentEditsStore } from '../store/useDocumentEditsStore';
import type { ExportMode } from '../types/pdfEdit';

interface ExportPdfModalProps {
  isOpen: boolean;
  docName: string;
  sourceBytes: Uint8Array | null;
  onClose: () => void;
}

export function ExportPdfModal({
  isOpen,
  docName,
  sourceBytes,
  onClose,
}: ExportPdfModalProps) {
  const annotationsById = useAnnotationStore((s) => s.annotationsById);
  const pageOps = useDocumentEditsStore((s) => s.pageOps);
  const placedSignatures = useDocumentEditsStore((s) => s.placedSignatures);
  const formValues = useDocumentEditsStore((s) => s.formValues);
  const metadata = useDocumentEditsStore((s) => s.metadata);
  const setMetadata = useDocumentEditsStore((s) => s.setMetadata);
  const markSaved = useDocumentEditsStore((s) => s.markSaved);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<ExportMode>('flattened-vector');
  const [includeAnnotations, setIncludeAnnotations] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [includeFormValues, setIncludeFormValues] = useState(true);
  const [flattenForms, setFlattenForms] = useState(false);
  const [applyPageOps, setApplyPageOps] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const annotations = Object.values(annotationsById);
  const baseName = docName.replace(/\.pdf$/i, '').replace(/[^\w-]+/g, '_') || 'pagegrid_export';

  const handleExport = async (): Promise<void> => {
    if (!sourceBytes) {
      setErrorMsg('Document source bytes are unavailable.');
      return;
    }

    setIsExporting(true);
    setErrorMsg(null);
    setResultMsg(null);

    try {
      const result = await exportAnnotatedPdf({
        sourceBytes,
        annotations,
        placedSignatures,
        formValues,
        metadata,
        pageOps,
        options: {
          mode,
          includeAnnotations,
          includeSignatures,
          includeFormValues,
          includeMetadata: true,
          flattenForms,
          applyPageOps,
        },
      });

      const blob = new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${baseName}_pagegrid.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      markSaved();
      setResultMsg(
        result.fallbackReason
          ? `Exported ${result.pageCount} pages (${result.fallbackReason}).`
          : `Exported ${result.pageCount} page(s), ${result.annotationCount} annotation(s), ${result.signatureCount} signature(s) in ${result.modeUsed} mode.`,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Export PDF"
        className="pg-surface-raised flex max-h-[90vh] w-full max-w-xl flex-col overflow-y-auto rounded-card-lg p-5 text-pg-text shadow-modal"
      >
        <div className="flex items-center justify-between gap-2 pb-4">
          <div>
            <h2 className="text-base font-bold tracking-tight">Export PDF</h2>
            <p className="text-xs text-pg-text-muted">
              Client-side <span className="font-mono">pdf-lib</span> export — zero server upload
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export PDF modal"
            className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Export mode */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-pg-text">Annotation Output Mode</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(
              [
                {
                  id: 'flattened-vector' as const,
                  title: 'Flattened Vector',
                  desc: 'Universal fidelity across viewers and printers (default).',
                },
                {
                  id: 'native-annotations' as const,
                  title: 'Native PDF Annots',
                  desc: 'ISO 32000 editable /Annots with safe vector fallback.',
                },
              ] as const
            ).map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(opt.id)}
                  className={`pg-focus-ring rounded-card p-3 text-left transition-all ${
                    active ? 'pg-surface-inset ring-2 ring-pg-focus' : 'pg-surface-raised-sm'
                  }`}
                >
                  <div className="text-xs font-bold text-pg-text">{opt.title}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-pg-text-muted">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Include checkboxes */}
        <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <label className="pg-surface-raised-sm flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2">
            <input
              type="checkbox"
              checked={includeAnnotations}
              onChange={(e) => setIncludeAnnotations(e.target.checked)}
              className="accent-pg-accent"
            />
            <span>Annotations ({annotations.length})</span>
          </label>
          <label className="pg-surface-raised-sm flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2">
            <input
              type="checkbox"
              checked={includeSignatures}
              onChange={(e) => setIncludeSignatures(e.target.checked)}
              className="accent-pg-accent"
            />
            <span>Signatures ({placedSignatures.length})</span>
          </label>
          <label className="pg-surface-raised-sm flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2">
            <input
              type="checkbox"
              checked={includeFormValues}
              onChange={(e) => setIncludeFormValues(e.target.checked)}
              className="accent-pg-accent"
            />
            <span>Form values ({Object.keys(formValues).length})</span>
          </label>
          <label className="pg-surface-raised-sm flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2">
            <input
              type="checkbox"
              checked={applyPageOps}
              onChange={(e) => setApplyPageOps(e.target.checked)}
              className="accent-pg-accent"
            />
            <span>Page plan ({pageOps.length} pp.)</span>
          </label>
          <label className="pg-surface-raised-sm col-span-2 flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2">
            <input
              type="checkbox"
              checked={flattenForms}
              onChange={(e) => setFlattenForms(e.target.checked)}
              className="accent-pg-accent"
            />
            <span>Flatten interactive form fields into static page graphics</span>
          </label>
        </div>

        {/* Metadata Editor */}
        <div className="mt-4 space-y-2 border-t border-pg-rim pt-4">
          <span className="text-xs font-semibold text-pg-text">Document Metadata</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={metadata.title ?? ''}
              onChange={(e) => setMetadata({ title: e.target.value })}
              placeholder="Title"
              aria-label="PDF Title metadata"
              className="pg-focus-ring pg-surface-inset h-9 rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
            />
            <input
              type="text"
              value={metadata.author ?? ''}
              onChange={(e) => setMetadata({ author: e.target.value })}
              placeholder="Author"
              aria-label="PDF Author metadata"
              className="pg-focus-ring pg-surface-inset h-9 rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
            />
            <input
              type="text"
              value={metadata.subject ?? ''}
              onChange={(e) => setMetadata({ subject: e.target.value })}
              placeholder="Subject"
              aria-label="PDF Subject metadata"
              className="pg-focus-ring pg-surface-inset h-9 rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
            />
            <input
              type="text"
              value={metadata.keywords ?? ''}
              onChange={(e) => setMetadata({ keywords: e.target.value })}
              placeholder="Keywords (comma-separated)"
              aria-label="PDF Keywords metadata"
              className="pg-focus-ring pg-surface-inset h-9 rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
            />
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-pg-danger/30 bg-pg-danger-soft px-3 py-2 text-xs text-pg-danger"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {resultMsg ? (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-pg-badge-sheet/30 bg-pg-badge-sheet-soft px-3 py-2 text-xs text-pg-badge-sheet"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{resultMsg}</span>
          </div>
        ) : null}

        {/* Footer */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="pg-focus-ring pg-surface-raised-sm inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-pg-text hover:text-pg-accent"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Print</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="pg-focus-ring pg-surface-raised-sm rounded-full px-4 py-2 text-xs font-semibold text-pg-text-muted hover:text-pg-text"
            >
              Close
            </button>
            <button
              type="button"
              disabled={isExporting || !sourceBytes}
              onClick={() => {
                void handleExport();
              }}
              className="pg-focus-ring pg-pill-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isExporting ? 'Exporting…' : 'Export PDF'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
