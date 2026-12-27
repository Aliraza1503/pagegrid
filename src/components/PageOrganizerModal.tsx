import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FilePlus2,
  FolderOutput,
  Loader2,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  isRenderingCancelledException,
  type PdfDocumentHandle,
} from '../lib/pdfEngine';
import { extractPages, mergePdfBuffers } from '../lib/pdfPageOps';
import { normalizeRotation } from '../lib/viewportMath';
import { useDocumentEditsStore } from '../store/useDocumentEditsStore';
import type { RotationAngle } from '../types/pdf';
import type { PageOp } from '../types/pdfEdit';

interface PageOrganizerModalProps {
  isOpen: boolean;
  docHandle: PdfDocumentHandle;
  docName: string;
  sourceBytes: Uint8Array | null;
  onClose: () => void;
}

function OrgThumbnail({
  docHandle,
  sourceIndex,
  rotationDelta,
}: {
  docHandle: PdfDocumentHandle;
  sourceIndex: number;
  rotationDelta: RotationAngle;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    if (!canvas || docHandle.isDestroyed()) return undefined;
    const taskKey = `org-thumb-${sourceIndex}-${rotationDelta}`;

    const draw = async (): Promise<void> => {
      try {
        const page = await docHandle.getPage(sourceIndex + 1);
        if (disposed || docHandle.isDestroyed()) return;
        const baseVp = docHandle.getViewport(page, 1, rotationDelta);
        const scale = 120 / Math.max(1, baseVp.width);
        const vp = docHandle.getViewport(page, scale, rotationDelta);

        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvasContext: ctx, viewport: vp });
        docHandle.registerRenderTask(taskKey, task);
        await task.promise;
        docHandle.clearRenderTask(taskKey, task);
        if (!disposed) setReady(true);
      } catch (err: unknown) {
        if (!disposed && !isRenderingCancelledException(err)) {
          setReady(false);
        }
      }
    };

    void draw();
    return () => {
      disposed = true;
      docHandle.cancelRenderTask(taskKey);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [docHandle, sourceIndex, rotationDelta]);

  return (
    <div className="relative flex h-36 w-full items-center justify-center overflow-hidden rounded-lg bg-pg-track p-1.5">
      {!ready ? <div className="pg-skeleton h-full w-24 rounded" /> : null}
      <canvas
        ref={canvasRef}
        className={`max-h-full max-w-full rounded-[2px] shadow-sm ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
}

export function PageOrganizerModal({
  isOpen,
  docHandle,
  docName,
  sourceBytes,
  onClose,
}: PageOrganizerModalProps) {
  const savedOps = useDocumentEditsStore((s) => s.pageOps);
  const setPageOps = useDocumentEditsStore((s) => s.setPageOps);

  const [draftOps, setDraftOps] = useState<PageOp[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    if (savedOps.length > 0) {
      setDraftOps(savedOps.map((op) => ({ ...op })));
    } else {
      const identity: PageOp[] = [];
      for (let i = 0; i < docHandle.pageCount; i += 1) {
        identity.push({ id: `p_${i}`, sourceIndex: i, rotationDelta: 0 });
      }
      setDraftOps(identity);
    }
    setSelectedIds(new Set());
    setStatusMessage(null);
  }, [isOpen, savedOps, docHandle.pageCount]);

  if (!isOpen) return null;

  const baseName = docName.replace(/\.pdf$/i, '').replace(/[^\w-]+/g, '_') || 'document';

  const moveOp = (from: number, to: number): void => {
    if (to < 0 || to >= draftOps.length || from === to) return;
    setDraftOps((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  };

  const rotateOp = (index: number): void => {
    setDraftOps((prev) =>
      prev.map((op, i) =>
        i === index ? { ...op, rotationDelta: normalizeRotation(op.rotationDelta + 90) } : op,
      ),
    );
  };

  const deleteOp = (index: number): void => {
    if (draftOps.length <= 1) {
      setStatusMessage('A PDF must keep at least one page.');
      return;
    }
    const target = draftOps[index];
    setDraftOps((prev) => prev.filter((_, i) => i !== index));
    if (target) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetOrder = (): void => {
    const identity: PageOp[] = [];
    for (let i = 0; i < docHandle.pageCount; i += 1) {
      identity.push({ id: `p_${i}`, sourceIndex: i, rotationDelta: 0 });
    }
    setDraftOps(identity);
    setSelectedIds(new Set());
    setStatusMessage('Reset to original page order and rotations.');
  };

  const handleExtractDownload = async (): Promise<void> => {
    if (!sourceBytes || selectedIds.size === 0) return;
    setIsBusy(true);
    setStatusMessage(null);
    try {
      const indices = draftOps
        .filter((op) => selectedIds.has(op.id))
        .map((op) => op.sourceIndex);
      const outBytes = await extractPages(sourceBytes, indices);
      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${baseName}_extracted_${indices.length}p.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMessage(`Extracted ${indices.length} page(s).`);
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'Extraction failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleMergeFiles = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!sourceBytes || files.length === 0) return;

    setIsBusy(true);
    setStatusMessage(null);
    try {
      const extraBuffers: Uint8Array[] = [];
      for (const file of files) {
        extraBuffers.push(new Uint8Array(await file.arrayBuffer()));
      }
      const merged = await mergePdfBuffers([sourceBytes, ...extraBuffers]);
      const blob = new Blob([new Uint8Array(merged)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${baseName}_merged.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMessage(`Merged ${files.length + 1} PDF files and downloaded.`);
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'Merge failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleApplyOps = (): void => {
    setPageOps(draftOps);
    onClose();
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
        aria-label="Page organizer"
        className="pg-surface-raised flex max-h-[88vh] w-full max-w-4xl flex-col rounded-card-lg p-5 text-pg-text shadow-modal"
      >
        <input
          ref={mergeInputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          onChange={(e) => {
            void handleMergeFiles(e);
          }}
          className="sr-only"
        />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <h2 className="text-base font-bold tracking-tight">Organize Pages</h2>
            <p className="text-xs text-pg-text-muted">
              Drag to reorder, rotate per page, delete, extract selected, or merge additional PDFs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy || selectedIds.size === 0 || !sourceBytes}
              onClick={() => {
                void handleExtractDownload();
              }}
              className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-pg-text disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FolderOutput className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Extract ({selectedIds.size})</span>
            </button>

            <button
              type="button"
              disabled={isBusy || !sourceBytes}
              onClick={() => mergeInputRef.current?.click()}
              className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-pg-text disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Merge PDF</span>
            </button>

            <button
              type="button"
              onClick={resetOrder}
              title="Reset order and rotations"
              className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-pg-text-muted hover:text-pg-text"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close page organizer"
              className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {statusMessage ? (
          <div className="mb-3 rounded-xl border border-pg-focus/30 bg-pg-accent-soft px-3 py-2 text-xs font-medium text-pg-text">
            {statusMessage}
          </div>
        ) : null}

        {/* Grid */}
        <div className="pg-scroll pg-surface-inset flex-1 overflow-y-auto rounded-card p-3.5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {draftOps.map((op, index) => {
              const selected = selectedIds.has(op.id);
              return (
                <div
                  key={op.id}
                  draggable
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) moveOp(dragIndex, index);
                    setDragIndex(null);
                  }}
                  className={`pg-surface-raised-sm relative flex cursor-grab flex-col gap-2 rounded-card p-2 transition-all active:cursor-grabbing ${
                    selected ? 'ring-2 ring-pg-focus' : ''
                  }`}
                >
                  <OrgThumbnail
                    docHandle={docHandle}
                    sourceIndex={op.sourceIndex}
                    rotationDelta={op.rotationDelta}
                  />

                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] font-semibold text-pg-text">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelect(op.id)}
                        className="h-3.5 w-3.5 cursor-pointer accent-pg-accent"
                      />
                      <span>
                        #{index + 1}
                        {op.sourceIndex !== index ? ` (src ${op.sourceIndex + 1})` : ''}
                      </span>
                    </label>
                    {op.rotationDelta !== 0 ? (
                      <span className="rounded bg-pg-accent-soft px-1 py-0.5 font-mono text-[9px] font-bold text-pg-accent">
                        +{op.rotationDelta}°
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveOp(index, index - 1)}
                        aria-label="Move page left"
                        className="pg-focus-ring rounded-full p-1 text-pg-text-muted hover:bg-pg-tint hover:text-pg-text disabled:opacity-30"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={index === draftOps.length - 1}
                        onClick={() => moveOp(index, index + 1)}
                        aria-label="Move page right"
                        className="pg-focus-ring rounded-full p-1 text-pg-text-muted hover:bg-pg-tint hover:text-pg-text disabled:opacity-30"
                      >
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => rotateOp(index)}
                        aria-label="Rotate page 90 degrees clockwise"
                        className="pg-focus-ring rounded-full p-1 text-pg-text-muted hover:bg-pg-tint hover:text-pg-text"
                      >
                        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteOp(index)}
                        aria-label="Delete page"
                        className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-danger-soft hover:text-pg-accent-alert"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-pg-text-muted">
            {isBusy ? <Loader2 className="h-4 w-4 animate-spin text-pg-accent" /> : null}
            <span>
              {draftOps.length} output page{draftOps.length === 1 ? '' : 's'} queued for PDF export
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="pg-focus-ring pg-surface-raised-sm rounded-full px-4 py-2 text-xs font-semibold text-pg-text-muted hover:text-pg-text"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyOps}
              className="pg-focus-ring pg-pill-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Page Plan</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
