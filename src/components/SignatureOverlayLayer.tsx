import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Trash2 } from 'lucide-react';
import {
  clampNormalizedRect,
  rotateNormalizedRect,
  unrotateNormalizedPoint,
  unrotateNormalizedRect,
} from '../lib/geometry';
import { useDocumentEditsStore } from '../store/useDocumentEditsStore';
import type { RotationAngle } from '../types/pdf';
import type { PlacedSignature } from '../types/pdfEdit';

interface SignatureOverlayLayerProps {
  pageIndex: number;
  width: number;
  height: number;
  rotation: RotationAngle;
}

interface SigDragState {
  id: string;
  mode: 'move' | 'resize';
  originClientX: number;
  originClientY: number;
  initialDisplayRect: { x: number; y: number; width: number; height: number };
  currentDisplayRect: { x: number; y: number; width: number; height: number };
}

function createPlacedId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `psig_${crypto.randomUUID()}`;
  }
  return `psig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function SignatureOverlayLayer({
  pageIndex,
  width,
  height,
  rotation,
}: SignatureOverlayLayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);

  const placedSignatures = useDocumentEditsStore((s) => s.placedSignatures);
  const activePlacementSignature = useDocumentEditsStore((s) => s.activePlacementSignature);
  const placeSignature = useDocumentEditsStore((s) => s.placeSignature);
  const updatePlacedSignature = useDocumentEditsStore((s) => s.updatePlacedSignature);
  const deletePlacedSignature = useDocumentEditsStore((s) => s.deletePlacedSignature);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<SigDragState | null>(null);

  const pageSigs = useMemo(
    () => placedSignatures.filter((sig) => sig.pageIndex === pageIndex),
    [placedSignatures, pageIndex],
  );

  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);

  const handlePlaceClick = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!activePlacementSignature || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const el = layerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const clickDisplay = {
      x: (event.clientX - box.left) / Math.max(1, box.width),
      y: (event.clientY - box.top) / Math.max(1, box.height),
    };

    const sigW = 0.24;
    const visualAspect = activePlacementSignature.aspectRatio || 3;
    const sigH = Math.min(0.25, (sigW * safeW) / (visualAspect * safeH));

    const canonicalCenter = unrotateNormalizedPoint(clickDisplay, rotation);
    const canonicalRect = clampNormalizedRect({
      x: canonicalCenter.x - sigW / 2,
      y: canonicalCenter.y - sigH / 2,
      width: sigW,
      height: sigH,
    });

    const id = createPlacedId();
    placeSignature({
      id,
      signatureId: activePlacementSignature.id,
      pageIndex,
      rect: canonicalRect,
      dataUrl: activePlacementSignature.dataUrl,
      createdAt: Date.now(),
    });
    setSelectedId(id);
  };

  const startDrag = (
    event: ReactPointerEvent<HTMLElement>,
    sig: PlacedSignature,
    mode: 'move' | 'resize',
  ): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);

    const displayRect = rotateNormalizedRect(sig.rect, rotation);
    setSelectedId(sig.id);
    setDragState({
      id: sig.id,
      mode,
      originClientX: event.clientX,
      originClientY: event.clientY,
      initialDisplayRect: displayRect,
      currentDisplayRect: displayRect,
    });
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLElement>): void => {
    if (!dragState) return;
    const dx = (event.clientX - dragState.originClientX) / safeW;
    const dy = (event.clientY - dragState.originClientY) / safeH;
    const init = dragState.initialDisplayRect;

    if (dragState.mode === 'move') {
      const nextX = Math.min(Math.max(0, init.x + dx), 1 - init.width);
      const nextY = Math.min(Math.max(0, init.y + dy), 1 - init.height);
      setDragState({
        ...dragState,
        currentDisplayRect: { ...init, x: nextX, y: nextY },
      });
      return;
    }

    const nextW = Math.min(Math.max(0.06, init.width + dx), 1 - init.x);
    const scaleRatio = nextW / Math.max(0.01, init.width);
    const nextH = Math.min(Math.max(0.03, init.height * scaleRatio), 1 - init.y);
    setDragState({
      ...dragState,
      currentDisplayRect: { ...init, width: nextW, height: nextH },
    });
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLElement>): void => {
    if (!dragState) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }

    const canonical = unrotateNormalizedRect(dragState.currentDisplayRect, rotation);
    const targetId = dragState.id;
    setDragState(null);
    updatePlacedSignature(targetId, { rect: canonical });
  };

  const isPlacing = activePlacementSignature !== null;
  if (!isPlacing && pageSigs.length === 0) return null;

  return (
    <div
      ref={layerRef}
      data-signature-layer={pageIndex}
      onPointerDown={handlePlaceClick}
      className={`absolute inset-0 ${
        isPlacing ? 'pointer-events-auto z-[7] cursor-crosshair bg-pg-focus/5' : 'pointer-events-none z-[6]'
      }`}
    >
      {pageSigs.map((sig) => {
        const isDragging = dragState?.id === sig.id;
        const displayRect = isDragging
          ? dragState.currentDisplayRect
          : rotateNormalizedRect(sig.rect, rotation);
        const isSelected = selectedId === sig.id;

        return (
          <div
            key={sig.id}
            style={{
              left: `${displayRect.x * safeW}px`,
              top: `${displayRect.y * safeH}px`,
              width: `${Math.max(24, displayRect.width * safeW)}px`,
              height: `${Math.max(16, displayRect.height * safeH)}px`,
            }}
            onPointerDown={(event) => startDrag(event, sig, 'move')}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
            className={`group pointer-events-auto absolute cursor-move select-none rounded transition-shadow ${
              isSelected
                ? 'ring-2 ring-pg-focus ring-offset-1 ring-offset-white/70'
                : 'hover:ring-1 hover:ring-pg-focus/60'
            }`}
          >
            <img
              src={sig.dataUrl}
              alt="Placed signature"
              draggable={false}
              className="pointer-events-none h-full w-full object-contain"
            />

            <button
              type="button"
              aria-label="Remove signature"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                deletePlacedSignature(sig.id);
              }}
              className="pg-focus-ring absolute -right-2.5 -top-2.5 hidden h-5 w-5 items-center justify-center rounded-full bg-pg-accent-alert text-white shadow group-hover:flex"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>

            <div
              role="presentation"
              title="Drag to resize signature"
              onPointerDown={(event) => startDrag(event, sig, 'resize')}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              onPointerCancel={handleDragEnd}
              className="absolute -bottom-1.5 -right-1.5 hidden h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-pg-focus shadow group-hover:block"
            />
          </div>
        );
      })}
    </div>
  );
}
