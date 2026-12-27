import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { MessageSquare } from 'lucide-react';
import {
  clampNormalizedPoint,
  createAnnotationId,
  rotateNormalizedPoint,
  rotateNormalizedRect,
  snapAngle,
  unrotateNormalizedPoint,
} from '../lib/geometry';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useReaderStore } from '../store/useReaderStore';
import type {
  AnnotationRecord,
  NormalizedPoint,
} from '../types/annotations';
import type { RotationAngle } from '../types/pdf';
import { NotePopover } from './NotePopover';

interface PageOverlayLayerProps {
  pageIndex: number;
  width: number;
  height: number;
  rotation: RotationAngle;
}

interface DrawPreviewState {
  startDisplay: NormalizedPoint;
  endDisplay: NormalizedPoint;
  angleDeg: number;
  snapped: boolean;
}

type LineDragState =
  | {
      mode: 'endpoint-start' | 'endpoint-end';
      annotationId: string;
      beforeSnapshot: AnnotationRecord;
      startDisplay: NormalizedPoint;
      endDisplay: NormalizedPoint;
      angleDeg: number;
      snapped: boolean;
    }
  | {
      mode: 'move-body';
      annotationId: string;
      beforeSnapshot: AnnotationRecord;
      originDisplay: NormalizedPoint;
      initialStartDisplay: NormalizedPoint;
      initialEndDisplay: NormalizedPoint;
      startDisplay: NormalizedPoint;
      endDisplay: NormalizedPoint;
    };

const EMPTY_IDS: string[] = [];

function getPopoverAnchor(
  record: AnnotationRecord,
  rotation: RotationAngle,
  width: number,
  height: number,
): { x: number; y: number } {
  if (record.pin) {
    const p = rotateNormalizedPoint(record.pin, rotation);
    return { x: p.x * width, y: p.y * height };
  }
  if (record.line) {
    const midCanonical: NormalizedPoint = {
      x: (record.line.start.x + record.line.end.x) / 2,
      y: (record.line.start.y + record.line.end.y) / 2,
    };
    const p = rotateNormalizedPoint(midCanonical, rotation);
    return { x: p.x * width, y: p.y * height };
  }
  const firstRect = record.rects[0];
  if (firstRect) {
    const r = rotateNormalizedRect(firstRect, rotation);
    return { x: (r.x + r.width) * width, y: r.y * height };
  }
  return { x: width * 0.5, y: height * 0.25 };
}

function getBadgeAnchor(
  record: AnnotationRecord,
  rotation: RotationAngle,
  width: number,
  height: number,
): { x: number; y: number } | null {
  if (!record.comment || record.type === 'note') return null;
  if (record.line) {
    const end = rotateNormalizedPoint(record.line.end, rotation);
    return { x: end.x * width, y: end.y * height };
  }
  const firstRect = record.rects[0];
  if (!firstRect) return null;
  const r = rotateNormalizedRect(firstRect, rotation);
  return { x: (r.x + r.width) * width, y: r.y * height };
}

export function PageOverlayLayer({
  pageIndex,
  width,
  height,
  rotation,
}: PageOverlayLayerProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const activeDocId = useReaderStore((s) => s.activeDocId);
  const searchOpen = useReaderStore((s) => s.searchOpen);
  const searchMatches = useReaderStore((s) => s.searchMatches);
  const activeMatchIndex = useReaderStore((s) => s.activeMatchIndex);
  const focusedAnnotationId = useReaderStore((s) => s.focusedAnnotationId);

  const pageIds = useAnnotationStore((s) => s.idsByPage[pageIndex] ?? EMPTY_IDS);
  const annotationsById = useAnnotationStore((s) => s.annotationsById);
  const activeTool = useAnnotationStore((s) => s.activeTool);
  const activeColor = useAnnotationStore((s) => s.activeColor);
  const activeOpacity = useAnnotationStore((s) => s.activeOpacity);
  const activeStrokeWidth = useAnnotationStore((s) => s.activeStrokeWidth);
  const activeLineKind = useAnnotationStore((s) => s.activeLineKind);
  const angleSnapEnabled = useAnnotationStore((s) => s.angleSnapEnabled);
  const selectedAnnotationId = useAnnotationStore((s) => s.selectedAnnotationId);
  const editingNoteId = useAnnotationStore((s) => s.editingNoteId);
  const hoveredAnnotationId = useAnnotationStore((s) => s.hoveredAnnotationId);

  const createAnnotations = useAnnotationStore((s) => s.createAnnotations);
  const updateAnnotation = useAnnotationStore((s) => s.updateAnnotation);
  const deleteAnnotation = useAnnotationStore((s) => s.deleteAnnotation);
  const setSelectedAnnotationId = useAnnotationStore((s) => s.setSelectedAnnotationId);
  const setEditingNoteId = useAnnotationStore((s) => s.setEditingNoteId);
  const setHoveredAnnotationId = useAnnotationStore((s) => s.setHoveredAnnotationId);

  const [drawPreview, setDrawPreview] = useState<DrawPreviewState | null>(null);
  const [lineDrag, setLineDrag] = useState<LineDragState | null>(null);

  const pageAnnotations = useMemo<AnnotationRecord[]>(() => {
    const list: AnnotationRecord[] = [];
    for (const id of pageIds) {
      const rec = annotationsById[id];
      if (rec) list.push(rec);
    }
    return list;
  }, [pageIds, annotationsById]);

  const pageSearchMatches = useMemo(() => {
    if (!searchOpen || searchMatches.length === 0) return [];
    return searchMatches.filter((m) => m.pageIndex === pageIndex && m.rects.length > 0);
  }, [searchOpen, searchMatches, pageIndex]);

  const aspectRatio = height > 0 ? width / height : 1;
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);

  const getLocalNormalizedPoint = useCallback(
    (clientX: number, clientY: number): NormalizedPoint => {
      const el = overlayRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      return clampNormalizedPoint({
        x: (clientX - rect.left) / rect.width,
        y: (clientY - rect.top) / rect.height,
      });
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Overlay Root Pointer Handlers (Drawing new Straight Line & Placing Notes)
  // -------------------------------------------------------------------------
  const handleRootPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !activeDocId) return;

    if (activeTool === 'straight_line') {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      const startDisplay = getLocalNormalizedPoint(event.clientX, event.clientY);
      setDrawPreview({
        startDisplay,
        endDisplay: startDisplay,
        angleDeg: 0,
        snapped: false,
      });
      return;
    }

    if (activeTool === 'note') {
      event.preventDefault();
      event.stopPropagation();
      const displayPoint = getLocalNormalizedPoint(event.clientX, event.clientY);
      const canonicalPin = unrotateNormalizedPoint(displayPoint, rotation);
      const now = Date.now();
      const id = createAnnotationId();

      createAnnotations([
        {
          id,
          docId: activeDocId,
          pageIndex,
          type: 'note',
          rects: [],
          pin: canonicalPin,
          color: activeColor,
          opacity: 1,
          strokeWidth: 0,
          comment: '',
          createdAt: now,
          updatedAt: now,
        },
      ]);
      setSelectedAnnotationId(id);
      setEditingNoteId(id);
      return;
    }

    if (activeTool === 'select' && event.target === event.currentTarget) {
      setSelectedAnnotationId(null);
      setEditingNoteId(null);
    }
  };

  const handleRootPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (drawPreview) {
      const current = getLocalNormalizedPoint(event.clientX, event.clientY);
      const snapped = snapAngle(drawPreview.startDisplay, current, {
        enabled: angleSnapEnabled,
        shiftLock: event.shiftKey,
        aspectRatio,
      });
      setDrawPreview({
        startDisplay: drawPreview.startDisplay,
        endDisplay: snapped.point,
        angleDeg: snapped.angleDeg,
        snapped: snapped.snapped,
      });
    }
  };

  const handleRootPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drawPreview || !activeDocId) return;

    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if capture was already released.
    }

    const dxPx = (drawPreview.endDisplay.x - drawPreview.startDisplay.x) * safeW;
    const dyPx = (drawPreview.endDisplay.y - drawPreview.startDisplay.y) * safeH;
    const lengthPx = Math.hypot(dxPx, dyPx);

    const startCanonical = unrotateNormalizedPoint(drawPreview.startDisplay, rotation);
    const endCanonical = unrotateNormalizedPoint(drawPreview.endDisplay, rotation);
    setDrawPreview(null);

    if (lengthPx < 6) return;

    const now = Date.now();
    const id = createAnnotationId();
    createAnnotations([
      {
        id,
        docId: activeDocId,
        pageIndex,
        type: 'straight_line',
        rects: [],
        line: {
          start: startCanonical,
          end: endCanonical,
          kind: activeLineKind,
        },
        color: activeColor,
        opacity: Math.max(0.5, activeOpacity),
        strokeWidth: activeStrokeWidth,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    setSelectedAnnotationId(id);
  };

  const handleRootPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drawPreview) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
    setDrawPreview(null);
  };

  // -------------------------------------------------------------------------
  // Existing Straight-Line Endpoint / Body Drag Handlers (Pointer Capture)
  // -------------------------------------------------------------------------
  const startEndpointDrag = (
    event: ReactPointerEvent<SVGCircleElement>,
    record: AnnotationRecord,
    endpoint: 'start' | 'end',
  ): void => {
    if (event.button !== 0 || !record.line || activeTool === 'eraser') return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);

    const startDisplay = rotateNormalizedPoint(record.line.start, rotation);
    const endDisplay = rotateNormalizedPoint(record.line.end, rotation);

    setSelectedAnnotationId(record.id);
    setLineDrag({
      mode: endpoint === 'start' ? 'endpoint-start' : 'endpoint-end',
      annotationId: record.id,
      beforeSnapshot: record,
      startDisplay,
      endDisplay,
      angleDeg: 0,
      snapped: false,
    });
  };

  const startBodyDrag = (
    event: ReactPointerEvent<SVGLineElement>,
    record: AnnotationRecord,
  ): void => {
    if (event.button !== 0 || !record.line) return;
    event.stopPropagation();

    if (activeTool === 'eraser') {
      event.preventDefault();
      deleteAnnotation(record.id);
      return;
    }

    if (activeTool !== 'select') return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const originDisplay = getLocalNormalizedPoint(event.clientX, event.clientY);
    const startDisplay = rotateNormalizedPoint(record.line.start, rotation);
    const endDisplay = rotateNormalizedPoint(record.line.end, rotation);

    setSelectedAnnotationId(record.id);
    setLineDrag({
      mode: 'move-body',
      annotationId: record.id,
      beforeSnapshot: record,
      originDisplay,
      initialStartDisplay: startDisplay,
      initialEndDisplay: endDisplay,
      startDisplay,
      endDisplay,
    });
  };

  const handleLineDragMove = (event: ReactPointerEvent<SVGElement>): void => {
    if (!lineDrag) return;
    const pointer = getLocalNormalizedPoint(event.clientX, event.clientY);

    if (lineDrag.mode === 'endpoint-end') {
      const snapped = snapAngle(lineDrag.startDisplay, pointer, {
        enabled: angleSnapEnabled,
        shiftLock: event.shiftKey,
        aspectRatio,
      });
      setLineDrag({
        ...lineDrag,
        endDisplay: snapped.point,
        angleDeg: snapped.angleDeg,
        snapped: snapped.snapped,
      });
      return;
    }

    if (lineDrag.mode === 'endpoint-start') {
      const snapped = snapAngle(lineDrag.endDisplay, pointer, {
        enabled: angleSnapEnabled,
        shiftLock: event.shiftKey,
        aspectRatio,
      });
      setLineDrag({
        ...lineDrag,
        startDisplay: snapped.point,
        angleDeg: snapped.angleDeg,
        snapped: snapped.snapped,
      });
      return;
    }

    if (lineDrag.mode !== 'move-body') return;

    // Body translation clamped cleanly inside [0, 1] without shrinking the line.
    let dx = pointer.x - lineDrag.originDisplay.x;
    let dy = pointer.y - lineDrag.originDisplay.y;

    const minX = Math.min(lineDrag.initialStartDisplay.x, lineDrag.initialEndDisplay.x);
    const maxX = Math.max(lineDrag.initialStartDisplay.x, lineDrag.initialEndDisplay.x);
    const minY = Math.min(lineDrag.initialStartDisplay.y, lineDrag.initialEndDisplay.y);
    const maxY = Math.max(lineDrag.initialStartDisplay.y, lineDrag.initialEndDisplay.y);

    if (minX + dx < 0) dx = -minX;
    if (maxX + dx > 1) dx = 1 - maxX;
    if (minY + dy < 0) dy = -minY;
    if (maxY + dy > 1) dy = 1 - maxY;

    setLineDrag({
      ...lineDrag,
      startDisplay: {
        x: lineDrag.initialStartDisplay.x + dx,
        y: lineDrag.initialStartDisplay.y + dy,
      },
      endDisplay: {
        x: lineDrag.initialEndDisplay.x + dx,
        y: lineDrag.initialEndDisplay.y + dy,
      },
    });
  };

  const handleLineDragUp = (event: ReactPointerEvent<SVGElement>): void => {
    if (!lineDrag) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }

    const before = lineDrag.beforeSnapshot;
    const prevLine = before.line;
    const nextStart = unrotateNormalizedPoint(lineDrag.startDisplay, rotation);
    const nextEnd = unrotateNormalizedPoint(lineDrag.endDisplay, rotation);

    setLineDrag(null);

    if (!prevLine) return;
    const moved =
      Math.hypot(nextStart.x - prevLine.start.x, nextStart.y - prevLine.start.y) > 0.0008 ||
      Math.hypot(nextEnd.x - prevLine.end.x, nextEnd.y - prevLine.end.y) > 0.0008;

    if (!moved) return;

    updateAnnotation(
      before.id,
      {
        line: {
          ...prevLine,
          start: nextStart,
          end: nextEnd,
        },
      },
      before,
    );
  };

  const handleMarkupClick = (
    event: ReactPointerEvent<SVGRectElement | SVGLineElement>,
    record: AnnotationRecord,
  ): void => {
    event.stopPropagation();
    if (activeTool === 'eraser') {
      event.preventDefault();
      deleteAnnotation(record.id);
      return;
    }
    if (activeTool === 'select') {
      event.preventDefault();
      setSelectedAnnotationId(record.id);
    }
  };

  const isRootInteractive = activeTool === 'straight_line' || activeTool === 'note';
  const cursorClass =
    activeTool === 'straight_line'
      ? 'cursor-crosshair touch-none'
      : activeTool === 'note'
        ? 'cursor-copy'
        : '';

  const editingAnnotation = editingNoteId ? annotationsById[editingNoteId] : undefined;
  const showEditingPopover =
    editingAnnotation !== undefined && editingAnnotation.pageIndex === pageIndex;

  const canInteractMarkup = activeTool === 'select' || activeTool === 'eraser';

  const highlights = pageAnnotations.filter((r) => r.type === 'highlight');
  const markups = pageAnnotations.filter(
    (r) => r.type === 'underline' || r.type === 'strikethrough',
  );
  const lines = pageAnnotations.filter((r) => r.type === 'straight_line' && r.line);
  const notes = pageAnnotations.filter((r) => r.type === 'note' && r.pin);

  const markerPrefix = `pg-arrow-${pageIndex}`;

  return (
    <div
      ref={overlayRef}
      data-page-index={pageIndex}
      data-page-overlay={pageIndex}
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={handleRootPointerUp}
      onPointerCancel={handleRootPointerCancel}
      className={`absolute inset-0 ${
        isRootInteractive ? `pointer-events-auto z-[4] ${cursorClass}` : 'pointer-events-none'
      }`}
    >
      {/* Layer A: Highlight bands (z-[1], blended beneath TextLayer z-[2] for crisp glyphs) */}
      <svg
        width={safeW}
        height={safeH}
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{ mixBlendMode: 'var(--pg-highlight-blend)' as 'multiply' | 'screen' }}
        aria-hidden="true"
      >
        {highlights.map((record) => {
          const isSelected = selectedAnnotationId === record.id;
          const isFocused = focusedAnnotationId === record.id;
          const isHovered = hoveredAnnotationId === record.id;
          const isEraseHover = activeTool === 'eraser' && isHovered;

          return (
            <g key={record.id} className={isFocused ? 'pg-flash-pulse' : undefined}>
              {record.rects.map((rect, idx) => {
                const r = rotateNormalizedRect(rect, rotation);
                const rx = r.x * safeW;
                const ry = r.y * safeH;
                const rw = Math.max(1, r.width * safeW);
                const rh = Math.max(1, r.height * safeH);

                return (
                  <rect
                    key={`${record.id}-${idx}`}
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    rx={2}
                    fill={isEraseHover ? '#FF3B1F' : record.color}
                    fillOpacity={isEraseHover ? 0.48 : record.opacity}
                    stroke={
                      isSelected || isFocused
                        ? 'var(--pg-focus)'
                        : isEraseHover
                          ? '#FF3B1F'
                          : 'none'
                    }
                    strokeWidth={isSelected || isFocused || isEraseHover ? 2 : 0}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>

      {/* Dedicated ephemeral Stage 3 search highlight overlay (kept separate from saved annotations) */}
      {pageSearchMatches.length > 0 ? (
        <svg
          data-search-overlay={pageIndex}
          width={safeW}
          height={safeH}
          className="pointer-events-none absolute inset-0 z-[2]"
          aria-hidden="true"
        >
          {pageSearchMatches.map((match) => {
            const isActive = match.matchIndex === activeMatchIndex;
            return (
              <g key={match.id}>
                {match.rects.map((rect, idx) => {
                  const r = rotateNormalizedRect(rect, rotation);
                  return (
                    <rect
                      key={`${match.id}-${idx}`}
                      x={r.x * safeW}
                      y={r.y * safeH}
                      width={Math.max(2, r.width * safeW)}
                      height={Math.max(2, r.height * safeH)}
                      rx={2}
                      fill={isActive ? '#FF7A1A' : '#2CA6C2'}
                      fillOpacity={isActive ? 0.42 : 0.24}
                      stroke={isActive ? '#FF7A1A' : '#2CA6C2'}
                      strokeWidth={isActive ? 1.5 : 0}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      ) : null}

      {/* Layer B: Interactive hit layer, underlines, strikethroughs, straight lines & live preview */}
      <svg
        width={safeW}
        height={safeH}
        className={`pointer-events-none absolute inset-0 ${
          isRootInteractive ? 'z-[4]' : 'z-[3]'
        }`}
        aria-label={`Annotations layer for page ${pageIndex + 1}`}
      >
        <defs>
          {lines.map((record) => (
            <marker
              key={`m-${record.id}`}
              id={`${markerPrefix}-${record.id}`}
              markerWidth="8"
              markerHeight="8"
              refX="6.5"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path
                d="M 0 1 L 7 4 L 0 7 z"
                fill={
                  activeTool === 'eraser' && hoveredAnnotationId === record.id
                    ? '#FF3B1F'
                    : record.color
                }
              />
            </marker>
          ))}
        </defs>

        {/* Transparent click/erase hit-targets for highlights so PDF.js text stays crisp */}
        {canInteractMarkup
          ? highlights.map((record) =>
              record.rects.map((rect, idx) => {
                const r = rotateNormalizedRect(rect, rotation);
                return (
                  <rect
                    key={`hit-${record.id}-${idx}`}
                    x={r.x * safeW}
                    y={r.y * safeH}
                    width={Math.max(1, r.width * safeW)}
                    height={Math.max(1, r.height * safeH)}
                    fill="transparent"
                    className={`pointer-events-auto ${
                      activeTool === 'eraser' ? 'cursor-pointer' : 'cursor-pointer'
                    }`}
                    onPointerEnter={() => setHoveredAnnotationId(record.id)}
                    onPointerLeave={() => setHoveredAnnotationId(null)}
                    onPointerDown={(event) => handleMarkupClick(event, record)}
                  />
                );
              }),
            )
          : null}

        {/* Underlines & Strikethroughs */}
        {markups.map((record) => {
          const isSelected = selectedAnnotationId === record.id;
          const isEraseHover = activeTool === 'eraser' && hoveredAnnotationId === record.id;
          const strokeColor = isEraseHover ? '#FF3B1F' : record.color;

          return (
            <g key={record.id}>
              {record.rects.map((rect, idx) => {
                const r = rotateNormalizedRect(rect, rotation);
                const x1 = r.x * safeW;
                const x2 = (r.x + r.width) * safeW;
                const y =
                  record.type === 'underline'
                    ? (r.y + r.height * 0.93) * safeH
                    : (r.y + r.height * 0.52) * safeH;

                return (
                  <g key={`${record.id}-${idx}`}>
                    {isSelected ? (
                      <line
                        x1={x1}
                        y1={y}
                        x2={x2}
                        y2={y}
                        stroke="var(--pg-focus)"
                        strokeWidth={record.strokeWidth + 4}
                        strokeOpacity={0.35}
                        strokeLinecap="round"
                      />
                    ) : null}
                    <line
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      stroke={strokeColor}
                      strokeOpacity={record.opacity}
                      strokeWidth={Math.max(1.5, record.strokeWidth)}
                      strokeLinecap="round"
                    />
                    {canInteractMarkup ? (
                      <line
                        x1={x1}
                        y1={y}
                        x2={x2}
                        y2={y}
                        stroke="transparent"
                        strokeWidth={12}
                        className="pointer-events-auto cursor-pointer"
                        onPointerEnter={() => setHoveredAnnotationId(record.id)}
                        onPointerLeave={() => setHoveredAnnotationId(null)}
                        onPointerDown={(event) => handleMarkupClick(event, record)}
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Straight-Line Ruler / Callout / Margin Bar Annotations */}
        {lines.map((record) => {
          if (!record.line) return null;

          const activeDrag =
            lineDrag && lineDrag.annotationId === record.id ? lineDrag : null;
          const startDisplay = activeDrag
            ? activeDrag.startDisplay
            : rotateNormalizedPoint(record.line.start, rotation);
          const endDisplay = activeDrag
            ? activeDrag.endDisplay
            : rotateNormalizedPoint(record.line.end, rotation);

          const x1 = startDisplay.x * safeW;
          const y1 = startDisplay.y * safeH;
          const x2 = endDisplay.x * safeW;
          const y2 = endDisplay.y * safeH;

          const isSelected = selectedAnnotationId === record.id;
          const isFocused = focusedAnnotationId === record.id;
          const isEraseHover = activeTool === 'eraser' && hoveredAnnotationId === record.id;
          const strokeColor = isEraseHover ? '#FF3B1F' : record.color;
          const effectiveStrokeWidth =
            record.line.kind === 'margin_bar'
              ? Math.max(4, record.strokeWidth * 1.9)
              : Math.max(1.5, record.strokeWidth);

          return (
            <g key={record.id} className={isFocused ? 'pg-flash-pulse' : undefined}>
              {/* Selection halo */}
              {isSelected || isFocused ? (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--pg-focus)"
                  strokeOpacity={0.35}
                  strokeWidth={effectiveStrokeWidth + 6}
                  strokeLinecap={record.line.kind === 'margin_bar' ? 'square' : 'round'}
                />
              ) : null}

              {/* Callout origin anchor dot */}
              {record.line.kind === 'callout' ? (
                <circle
                  cx={x1}
                  cy={y1}
                  r={Math.max(3, effectiveStrokeWidth * 1.3)}
                  fill={strokeColor}
                  fillOpacity={record.opacity}
                />
              ) : null}

              {/* Visible straight segment */}
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeOpacity={record.opacity}
                strokeWidth={effectiveStrokeWidth}
                strokeLinecap={record.line.kind === 'margin_bar' ? 'square' : 'round'}
                markerEnd={
                  record.line.kind === 'callout'
                    ? `url(#${markerPrefix}-${record.id})`
                    : undefined
                }
              />

              {/* Generous interactive hit target for selecting, dragging body, or erasing */}
              {canInteractMarkup ? (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={Math.max(14, effectiveStrokeWidth + 10)}
                  className={`pointer-events-auto touch-none ${
                    activeTool === 'eraser' ? 'cursor-pointer' : 'cursor-move'
                  }`}
                  onPointerEnter={() => setHoveredAnnotationId(record.id)}
                  onPointerLeave={() => setHoveredAnnotationId(null)}
                  onPointerDown={(event) => startBodyDrag(event, record)}
                  onPointerMove={handleLineDragMove}
                  onPointerUp={handleLineDragUp}
                  onPointerCancel={handleLineDragUp}
                />
              ) : null}

              {/* Endpoint drag handles when selected in select mode */}
              {isSelected && activeTool === 'select' ? (
                <>
                  <circle
                    cx={x1}
                    cy={y1}
                    r={6}
                    fill="var(--pg-surface)"
                    stroke="var(--pg-focus)"
                    strokeWidth={2}
                    className="pointer-events-auto cursor-grab touch-none active:cursor-grabbing"
                    onPointerDown={(event) => startEndpointDrag(event, record, 'start')}
                    onPointerMove={handleLineDragMove}
                    onPointerUp={handleLineDragUp}
                    onPointerCancel={handleLineDragUp}
                  />
                  <circle
                    cx={x2}
                    cy={y2}
                    r={6}
                    fill="var(--pg-surface)"
                    stroke="var(--pg-focus)"
                    strokeWidth={2}
                    className="pointer-events-auto cursor-grab touch-none active:cursor-grabbing"
                    onPointerDown={(event) => startEndpointDrag(event, record, 'end')}
                    onPointerMove={handleLineDragMove}
                    onPointerUp={handleLineDragUp}
                    onPointerCancel={handleLineDragUp}
                  />
                </>
              ) : null}
            </g>
          );
        })}

        {/* Live straight-line drawing preview & dashed angle guide */}
        {drawPreview ? (
          <g className="pointer-events-none">
            {drawPreview.snapped ? (
              <line
                x1={drawPreview.startDisplay.x * safeW}
                y1={drawPreview.startDisplay.y * safeH}
                x2={drawPreview.endDisplay.x * safeW}
                y2={drawPreview.endDisplay.y * safeH}
                stroke="var(--pg-focus)"
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="5 4"
              />
            ) : null}
            <line
              x1={drawPreview.startDisplay.x * safeW}
              y1={drawPreview.startDisplay.y * safeH}
              x2={drawPreview.endDisplay.x * safeW}
              y2={drawPreview.endDisplay.y * safeH}
              stroke={activeColor}
              strokeOpacity={Math.max(0.55, activeOpacity)}
              strokeWidth={
                activeLineKind === 'margin_bar'
                  ? Math.max(4, activeStrokeWidth * 1.9)
                  : activeStrokeWidth
              }
              strokeLinecap={activeLineKind === 'margin_bar' ? 'square' : 'round'}
            />
            <circle
              cx={drawPreview.startDisplay.x * safeW}
              cy={drawPreview.startDisplay.y * safeH}
              r={4}
              fill="var(--pg-surface)"
              stroke={activeColor}
              strokeWidth={2}
            />
            <circle
              cx={drawPreview.endDisplay.x * safeW}
              cy={drawPreview.endDisplay.y * safeH}
              r={4}
              fill={activeColor}
              stroke="var(--pg-surface)"
              strokeWidth={1.5}
            />
          </g>
        ) : null}
      </svg>

      {/* Live Angle Badge during straight-line draw or endpoint drag */}
      {drawPreview ? (
        <div
          style={{
            left: `${Math.min(Math.max(8, drawPreview.endDisplay.x * safeW + 12), safeW - 64)}px`,
            top: `${Math.min(Math.max(8, drawPreview.endDisplay.y * safeH - 28), safeH - 28)}px`,
          }}
          className={`pointer-events-none absolute z-20 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold shadow-sm ${
            drawPreview.snapped
              ? 'bg-pg-focus text-white'
              : 'pg-surface-raised-sm text-pg-text-muted'
          }`}
        >
          {Math.round(drawPreview.angleDeg)}°{drawPreview.snapped ? ' ⟋' : ''}
        </div>
      ) : null}

      {lineDrag && (lineDrag.mode === 'endpoint-start' || lineDrag.mode === 'endpoint-end') ? (
        <div
          style={{
            left: `${Math.min(
              Math.max(
                8,
                (lineDrag.mode === 'endpoint-start'
                  ? lineDrag.startDisplay.x
                  : lineDrag.endDisplay.x) *
                  safeW +
                  12,
              ),
              safeW - 64,
            )}px`,
            top: `${Math.min(
              Math.max(
                8,
                (lineDrag.mode === 'endpoint-start'
                  ? lineDrag.startDisplay.y
                  : lineDrag.endDisplay.y) *
                  safeH -
                  28,
              ),
              safeH - 28,
            )}px`,
          }}
          className={`pointer-events-none absolute z-20 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold shadow-sm ${
            lineDrag.snapped ? 'bg-pg-focus text-white' : 'pg-surface-raised-sm text-pg-text-muted'
          }`}
        >
          {Math.round(lineDrag.angleDeg)}°
        </div>
      ) : null}

      {/* Comment Badges on Highlights / Lines with attached notes */}
      {pageAnnotations.map((record) => {
        const badgePos = getBadgeAnchor(record, rotation, safeW, safeH);
        if (!badgePos) return null;
        return (
          <button
            key={`note-badge-${record.id}`}
            type="button"
            aria-label="Open attached note"
            title={record.comment}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (activeTool === 'eraser') {
                deleteAnnotation(record.id);
                return;
              }
              setSelectedAnnotationId(record.id);
              setEditingNoteId(record.id);
            }}
            style={{
              left: `${Math.min(Math.max(4, badgePos.x - 9), safeW - 22)}px`,
              top: `${Math.min(Math.max(4, badgePos.y - 9), safeH - 22)}px`,
              backgroundColor: record.color,
            }}
            className="pg-focus-ring pointer-events-auto absolute z-[5] flex h-5 w-5 items-center justify-center rounded-full text-slate-900 shadow-sm ring-1 ring-white/80 transition-transform hover:scale-110"
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
          </button>
        );
      })}

      {/* Standalone Sticky-Note Pins */}
      {notes.map((record) => {
        if (!record.pin) return null;
        const pos = rotateNormalizedPoint(record.pin, rotation);
        const isSelected = selectedAnnotationId === record.id;
        const isEraseHover = activeTool === 'eraser' && hoveredAnnotationId === record.id;

        return (
          <button
            key={record.id}
            type="button"
            aria-label={record.comment ? `Note: ${record.comment}` : 'Sticky note pin'}
            title={record.comment || 'Click to add note'}
            onPointerEnter={() => setHoveredAnnotationId(record.id)}
            onPointerLeave={() => setHoveredAnnotationId(null)}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (activeTool === 'eraser') {
                deleteAnnotation(record.id);
                return;
              }
              setSelectedAnnotationId(record.id);
              setEditingNoteId(record.id);
            }}
            style={{
              left: `${pos.x * safeW}px`,
              top: `${pos.y * safeH}px`,
              backgroundColor: isEraseHover ? '#FF3B1F' : record.color,
            }}
            className={`pg-focus-ring pointer-events-auto absolute z-[6] flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-slate-950 shadow-md transition-transform hover:scale-110 ${
              focusedAnnotationId === record.id ? 'pg-flash-pulse ' : ''
            }${
              isSelected ? 'ring-2 ring-pg-focus ring-offset-2 ring-offset-white' : 'ring-1 ring-black/15'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}

      {/* Inline Note Editor Popover */}
      {showEditingPopover && editingAnnotation ? (
        (() => {
          const anchor = getPopoverAnchor(editingAnnotation, rotation, safeW, safeH);
          return (
            <NotePopover
              annotation={editingAnnotation}
              anchorX={anchor.x}
              anchorY={anchor.y}
              containerWidth={safeW}
              containerHeight={safeH}
              onSave={(comment) => {
                updateAnnotation(editingAnnotation.id, { comment });
              }}
              onDelete={() => {
                deleteAnnotation(editingAnnotation.id);
                setEditingNoteId(null);
              }}
              onClose={() => setEditingNoteId(null)}
            />
          );
        })()
      ) : null}
    </div>
  );
}
