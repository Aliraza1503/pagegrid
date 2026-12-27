import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Eraser, PenTool, Trash2, Type, Upload, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useDocumentEditsStore } from '../store/useDocumentEditsStore';
import type { SignatureKind, SignatureRecord } from '../types/pdfEdit';

interface SignaturePadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectForPlacement: (sig: SignatureRecord) => void;
}

const INK_COLORS = ['#122328', '#163A40', '#1D4ED8', '#0F172A'] as const;
const TYPE_FONTS = [
  { id: 'script', label: 'Script', css: 'italic 44px "Brush Script MT", "Segoe Script", cursive' },
  { id: 'serif', label: 'Serif', css: 'italic 40px Georgia, "Times New Roman", serif' },
  { id: 'classic', label: 'Clean', css: '600 34px Inter, system-ui, sans-serif' },
] as const;

function createSigId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sig_${crypto.randomUUID()}`;
  }
  return `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function SignaturePadModal({
  isOpen,
  onClose,
  onSelectForPlacement,
}: SignaturePadModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  const signaturesLibrary = useDocumentEditsStore((s) => s.signaturesLibrary);
  const addSignatureToLibrary = useDocumentEditsStore((s) => s.addSignatureToLibrary);
  const removeSignatureFromLibrary = useDocumentEditsStore((s) => s.removeSignatureFromLibrary);

  const [tab, setTab] = useState<SignatureKind>('draw');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0]);
  const [hasStroke, setHasStroke] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [fontId, setFontId] = useState<(typeof TYPE_FONTS)[number]['id']>('script');
  const [uploadedPreview, setUploadedPreview] = useState<{
    dataUrl: string;
    aspectRatio: number;
  } | null>(null);
  const [sigName, setSigName] = useState('');

  useEffect(() => {
    if (!isOpen || tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }, [isOpen, tab]);

  if (!isOpen) return null;

  const getCanvasPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handleDrawStart = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    lastPointRef.current = getCanvasPoint(event);
  };

  const handleDrawMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = lastPointRef.current;
    if (!canvas || !ctx || !prev) return;

    const pt = getCanvasPoint(event);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + pt.x) / 2, (prev.y + pt.y) / 2);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
    setHasStroke(true);
  };

  const handleDrawEnd = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
  };

  const clearCanvas = (): void => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        const maxW = 640;
        const scale = img.width > maxW ? maxW / img.width : 1;
        off.width = Math.max(1, Math.round(img.width * scale));
        off.height = Math.max(1, Math.round(img.height * scale));
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, off.width, off.height);
        setUploadedPreview({
          dataUrl: off.toDataURL('image/png'),
          aspectRatio: off.width / off.height,
        });
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const buildCurrentSignature = (): SignatureRecord | null => {
    const now = Date.now();
    const label = sigName.trim() || `Signature ${signaturesLibrary.length + 1}`;

    if (tab === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas || !hasStroke) return null;
      return {
        id: createSigId(),
        name: label,
        kind: 'draw',
        dataUrl: canvas.toDataURL('image/png'),
        aspectRatio: canvas.width / canvas.height,
        createdAt: now,
      };
    }

    if (tab === 'type') {
      const text = typedText.trim();
      if (!text) return null;
      const font = TYPE_FONTS.find((f) => f.id === fontId) ?? TYPE_FONTS[0];
      const off = document.createElement('canvas');
      off.width = 560;
      off.height = 160;
      const ctx = off.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = inkColor;
      ctx.font = font.css;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(text, off.width / 2, off.height / 2, off.width - 40);
      return {
        id: createSigId(),
        name: sigName.trim() || text,
        kind: 'type',
        dataUrl: off.toDataURL('image/png'),
        aspectRatio: off.width / off.height,
        createdAt: now,
      };
    }

    if (!uploadedPreview) return null;
    return {
      id: createSigId(),
      name: label,
      kind: 'upload',
      dataUrl: uploadedPreview.dataUrl,
      aspectRatio: uploadedPreview.aspectRatio,
      createdAt: now,
    };
  };

  const canSave =
    (tab === 'draw' && hasStroke) ||
    (tab === 'type' && typedText.trim().length > 0) ||
    (tab === 'upload' && uploadedPreview !== null);

  const handleSaveAndPlace = (): void => {
    const rec = buildCurrentSignature();
    if (!rec) return;
    void addSignatureToLibrary(rec);
    onSelectForPlacement(rec);
    setSigName('');
    setTypedText('');
    setUploadedPreview(null);
    onClose();
  };

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Signature studio"
        className="pg-surface-raised flex max-h-[90vh] w-full max-w-xl flex-col overflow-y-auto rounded-card-lg p-5 text-pg-text shadow-modal"
      >
        <div className="flex items-center justify-between gap-2 pb-4">
          <div>
            <h2 className="text-base font-bold tracking-tight">Signature Studio</h2>
            <p className="text-xs text-pg-text-muted">
              Create once, reuse across PDFs from <span className="font-mono">pagegrid_db</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature modal"
            className="pg-focus-ring rounded-full p-1.5 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode tabs */}
        <div
          role="tablist"
          aria-label="Signature creation method"
          className="pg-surface-inset flex items-center rounded-full p-1"
        >
          {(
            [
              { id: 'draw' as const, label: 'Draw', icon: PenTool },
              { id: 'type' as const, label: 'Type', icon: Type },
              { id: 'upload' as const, label: 'Upload', icon: Upload },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`pg-focus-ring flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-all ${
                  active ? 'pg-surface-raised-sm text-pg-accent' : 'text-pg-text-muted hover:text-pg-text'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Ink colors (draw/type) */}
        {tab !== 'upload' ? (
          <div className="mt-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-pg-text-muted">Ink:</span>
              {INK_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Ink color ${color}`}
                  aria-pressed={inkColor === color}
                  onClick={() => setInkColor(color)}
                  style={{ backgroundColor: color }}
                  className={`pg-focus-ring h-5 w-5 rounded-full ${
                    inkColor === color ? 'ring-2 ring-pg-focus ring-offset-2 ring-offset-pg-surface' : 'ring-1 ring-black/20'
                  }`}
                />
              ))}
            </div>
            {tab === 'draw' ? (
              <button
                type="button"
                onClick={clearCanvas}
                className="pg-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-pg-text-muted hover:bg-pg-tint hover:text-pg-text"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Active creator surface */}
        <div className="mt-3">
          {tab === 'draw' ? (
            <div className="overflow-hidden rounded-card border border-dashed border-pg-border-strong bg-white">
              <canvas
                ref={canvasRef}
                width={560}
                height={180}
                onPointerDown={handleDrawStart}
                onPointerMove={handleDrawMove}
                onPointerUp={handleDrawEnd}
                onPointerCancel={handleDrawEnd}
                className="h-[150px] w-full cursor-crosshair touch-none"
                aria-label="Signature drawing pad"
              />
            </div>
          ) : tab === 'type' ? (
            <div className="space-y-3">
              <input
                type="text"
                value={typedText}
                onChange={(event) => setTypedText(event.target.value)}
                placeholder="Type your full name…"
                aria-label="Typed signature text"
                className="pg-focus-ring pg-surface-inset h-10 w-full rounded-full px-4 text-sm text-pg-text placeholder:text-pg-text-subtle"
              />
              <div className="grid grid-cols-3 gap-2">
                {TYPE_FONTS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={fontId === f.id}
                    onClick={() => setFontId(f.id)}
                    className={`pg-focus-ring rounded-xl py-2 text-xs font-semibold transition-all ${
                      fontId === f.id ? 'pg-pill-primary' : 'pg-surface-raised-sm text-pg-text-muted'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex h-24 items-center justify-center rounded-card border border-dashed border-pg-border-strong bg-white px-4">
                <span
                  style={{
                    color: inkColor,
                    font: (TYPE_FONTS.find((f) => f.id === fontId) ?? TYPE_FONTS[0]).css,
                  }}
                >
                  {typedText.trim() || 'Preview'}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-pg-border-strong bg-white p-5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileUpload}
                className="sr-only"
              />
              {uploadedPreview ? (
                <img
                  src={uploadedPreview.dataUrl}
                  alt="Uploaded signature preview"
                  className="max-h-24 object-contain"
                />
              ) : (
                <Upload className="h-7 w-7 text-slate-400" aria-hidden="true" />
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="pg-focus-ring pg-surface-raised-sm rounded-full px-4 py-1.5 text-xs font-semibold text-pg-text"
              >
                {uploadedPreview ? 'Replace image' : 'Choose PNG / JPG image'}
              </button>
            </div>
          )}
        </div>

        {/* Name & Save CTA */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={sigName}
            onChange={(event) => setSigName(event.target.value)}
            placeholder="Label (optional)"
            aria-label="Signature label"
            className="pg-focus-ring pg-surface-inset h-9 min-w-0 flex-1 rounded-full px-3 text-xs text-pg-text placeholder:text-pg-text-subtle"
          />
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSaveAndPlace}
            className="pg-focus-ring pg-pill-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save &amp; Place on Page</span>
          </button>
        </div>

        {/* Saved Reusable Signatures Library */}
        {signaturesLibrary.length > 0 ? (
          <div className="mt-5 border-t border-pg-rim pt-4">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-pg-text-muted">
              Saved Signatures ({signaturesLibrary.length})
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {signaturesLibrary.map((sig) => (
                <div
                  key={sig.id}
                  className="pg-surface-raised-sm group relative flex flex-col items-center gap-2 rounded-card p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectForPlacement(sig);
                      onClose();
                    }}
                    className="pg-focus-ring flex h-12 w-full items-center justify-center rounded-lg bg-white p-1"
                    title={`Place "${sig.name}"`}
                  >
                    <img
                      src={sig.dataUrl}
                      alt={sig.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </button>
                  <span className="w-full truncate text-center text-[11px] font-medium text-pg-text-muted">
                    {sig.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete signature ${sig.name}`}
                    onClick={() => {
                      void removeSignatureFromLibrary(sig.id);
                    }}
                    className="pg-focus-ring absolute right-1.5 top-1.5 rounded-full p-1 text-pg-text-subtle opacity-80 hover:bg-pg-danger-soft hover:text-pg-accent-alert"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
