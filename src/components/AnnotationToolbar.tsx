import {
  Eraser,
  Highlighter,
  Magnet,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  Redo2,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
} from 'lucide-react';
import { useAnnotationStore } from '../store/useAnnotationStore';
import {
  ANNOTATION_COLOR_PRESETS,
  type AnnotationTool,
  type LineKind,
} from '../types/annotations';

const TOOL_BUTTONS: ReadonlyArray<{
  tool: AnnotationTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { tool: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { tool: 'highlight', label: 'Highlight', shortcut: 'H', icon: Highlighter },
  { tool: 'underline', label: 'Underline', shortcut: 'U', icon: Underline },
  { tool: 'strikethrough', label: 'Strikethrough', shortcut: 'S', icon: Strikethrough },
  { tool: 'straight_line', label: 'Straight Line', shortcut: 'L', icon: Minus },
  { tool: 'note', label: 'Sticky Note', shortcut: 'N', icon: MessageSquarePlus },
  { tool: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
];

const LINE_KINDS: ReadonlyArray<{ value: LineKind; label: string }> = [
  { value: 'rule', label: 'Rule' },
  { value: 'callout', label: 'Callout' },
  { value: 'margin_bar', label: 'Bar' },
];

export function AnnotationToolbar() {
  const activeTool = useAnnotationStore((s) => s.activeTool);
  const activeColor = useAnnotationStore((s) => s.activeColor);
  const activeOpacity = useAnnotationStore((s) => s.activeOpacity);
  const activeStrokeWidth = useAnnotationStore((s) => s.activeStrokeWidth);
  const activeLineKind = useAnnotationStore((s) => s.activeLineKind);
  const angleSnapEnabled = useAnnotationStore((s) => s.angleSnapEnabled);
  const selectedAnnotationId = useAnnotationStore((s) => s.selectedAnnotationId);
  const annotationsById = useAnnotationStore((s) => s.annotationsById);
  const undoCount = useAnnotationStore((s) => s.undoStack.length);
  const redoCount = useAnnotationStore((s) => s.redoStack.length);

  const setActiveTool = useAnnotationStore((s) => s.setActiveTool);
  const setActiveColor = useAnnotationStore((s) => s.setActiveColor);
  const setActiveOpacity = useAnnotationStore((s) => s.setActiveOpacity);
  const setActiveStrokeWidth = useAnnotationStore((s) => s.setActiveStrokeWidth);
  const setActiveLineKind = useAnnotationStore((s) => s.setActiveLineKind);
  const toggleAngleSnap = useAnnotationStore((s) => s.toggleAngleSnap);
  const setEditingNoteId = useAnnotationStore((s) => s.setEditingNoteId);
  const deleteSelected = useAnnotationStore((s) => s.deleteSelected);
  const undo = useAnnotationStore((s) => s.undo);
  const redo = useAnnotationStore((s) => s.redo);

  const selectedRecord = selectedAnnotationId ? annotationsById[selectedAnnotationId] : undefined;
  const showLineControls =
    activeTool === 'straight_line' || selectedRecord?.type === 'straight_line';

  return (
    <div className="pg-safe-bottom pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center gap-2 px-2.5 sm:px-3">
      {/* Contextual sub-pill for straight-line options or active selection */}
      {showLineControls || selectedRecord ? (
        <div className="pointer-events-auto pg-surface-raised flex flex-wrap items-center justify-center gap-2 rounded-full px-3 py-1.5 backdrop-blur-md">
          {showLineControls ? (
            <>
              <div
                role="group"
                aria-label="Straight line kind"
                className="pg-surface-inset flex items-center rounded-full p-0.5"
              >
                {LINE_KINDS.map((kind) => {
                  const active = activeLineKind === kind.value;
                  return (
                    <button
                      key={kind.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveLineKind(kind.value)}
                      className={`pg-focus-ring rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-all ${
                        active
                          ? 'pg-surface-raised-sm text-pg-accent'
                          : 'text-pg-text-muted hover:text-pg-text'
                      }`}
                    >
                      {kind.label}
                    </button>
                  );
                })}
              </div>

              <div className="h-4 w-px bg-pg-border" aria-hidden="true" />

              <label className="flex items-center gap-1.5 text-[11px] font-medium text-pg-text-muted">
                <span>Width</span>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={0.5}
                  value={activeStrokeWidth}
                  onChange={(event) => setActiveStrokeWidth(Number(event.target.value))}
                  aria-label="Line stroke width"
                  className="h-1 w-16 cursor-pointer accent-pg-accent"
                />
                <span className="w-6 font-mono text-[10px] text-pg-text">{activeStrokeWidth}</span>
              </label>

              <div className="h-4 w-px bg-pg-border" aria-hidden="true" />

              <button
                type="button"
                onClick={toggleAngleSnap}
                aria-pressed={angleSnapEnabled}
                title="Toggle 0°/45°/90° magnetic angle snapping (hold Shift for strict lock)"
                className={`pg-focus-ring inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  angleSnapEnabled
                    ? 'pg-surface-inset text-pg-accent'
                    : 'text-pg-text-subtle hover:text-pg-text'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    angleSnapEnabled ? 'pg-alert-led' : 'bg-pg-text-subtle/40'
                  }`}
                />
                <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Snap 0/45/90°</span>
              </button>
            </>
          ) : null}

          {showLineControls && selectedRecord ? (
            <div className="h-4 w-px bg-pg-border" aria-hidden="true" />
          ) : null}

          {selectedRecord ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEditingNoteId(selectedRecord.id)}
                className="pg-focus-ring pg-surface-raised-sm inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-pg-text hover:text-pg-accent"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{selectedRecord.comment ? 'Edit note' : 'Add note'}</span>
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                aria-label="Delete selected annotation"
                title="Delete selected (Del / Backspace)"
                className="pg-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-pg-accent-alert hover:bg-pg-danger-soft"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Main Docked Floating Annotation Tool Strip */}
      <nav
        aria-label="Annotation tools"
        className="pointer-events-auto pg-surface-raised flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full px-2.5 py-1.5 backdrop-blur-md"
      >
        {/* Core Tools */}
        <div role="group" aria-label="Drawing tools" className="pg-surface-inset flex items-center gap-0.5 rounded-full p-0.5">
          {TOOL_BUTTONS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.tool;
            const isEraserActive = active && item.tool === 'eraser';
            return (
              <button
                key={item.tool}
                type="button"
                aria-pressed={active}
                aria-label={`${item.label} (${item.shortcut})`}
                title={`${item.label} (${item.shortcut})`}
                onClick={() => setActiveTool(item.tool)}
                className={`pg-focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  isEraserActive
                    ? 'bg-pg-accent-alert text-white shadow-sm'
                    : active
                      ? 'pg-pill-primary'
                      : 'text-pg-text-muted hover:text-pg-text'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <div className="h-5 w-px shrink-0 bg-pg-border" aria-hidden="true" />

        {/* Color Swatch Presets */}
        <div role="group" aria-label="Annotation color" className="flex shrink-0 items-center gap-1 px-0.5">
          {ANNOTATION_COLOR_PRESETS.map((preset) => {
            const active = activeColor.toLowerCase() === preset.color.toLowerCase();
            return (
              <button
                key={preset.color}
                type="button"
                aria-label={`${preset.name} color`}
                aria-pressed={active}
                title={preset.name}
                onClick={() => setActiveColor(preset.color)}
                className={`pg-focus-ring h-5 w-5 rounded-full transition-transform ${
                  active
                    ? 'scale-110 ring-2 ring-pg-focus ring-offset-2 ring-offset-pg-surface'
                    : 'ring-1 ring-black/15 hover:scale-105'
                }`}
                style={{ backgroundColor: preset.color }}
              />
            );
          })}
        </div>

        <div className="hidden h-5 w-px shrink-0 bg-pg-border sm:block" aria-hidden="true" />

        {/* Opacity Slider (0.2 - 0.9) */}
        <label className="hidden shrink-0 items-center gap-1.5 px-1 text-[11px] font-medium text-pg-text-muted sm:flex">
          <input
            type="range"
            min={0.2}
            max={0.9}
            step={0.05}
            value={activeOpacity}
            onChange={(event) => setActiveOpacity(Number(event.target.value))}
            aria-label="Annotation opacity"
            title="Opacity"
            className="h-1 w-14 cursor-pointer accent-pg-accent"
          />
          <span className="w-8 text-right font-mono text-[10px] text-pg-text">
            {Math.round(activeOpacity * 100)}%
          </span>
        </label>

        <div className="h-5 w-px shrink-0 bg-pg-border" aria-hidden="true" />

        {/* Undo / Redo with live history counters */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={undoCount === 0}
            aria-label={`Undo (${undoCount} available)`}
            title="Undo (Ctrl+Z)"
            className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-pg-text-muted transition-colors hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-mono text-[10px]">{undoCount}</span>
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={redoCount === 0}
            aria-label={`Redo (${redoCount} available)`}
            title="Redo (Ctrl+Shift+Z / Ctrl+Y)"
            className="pg-focus-ring pg-surface-raised-sm inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-pg-text-muted transition-colors hover:text-pg-text disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-mono text-[10px]">{redoCount}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
