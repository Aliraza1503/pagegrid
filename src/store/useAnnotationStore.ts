import { create } from 'zustand';
import {
  applyAnnotationMutations,
  listByDoc,
} from '../db/database';
import { clamp } from '../lib/viewportMath';
import { useReaderStore } from './useReaderStore';
import {
  ANNOTATION_COLOR_PRESETS,
  type AnnotationCommand,
  type AnnotationRecord,
  type AnnotationTool,
  type LineKind,
} from '../types/annotations';

const MAX_HISTORY_SIZE = 100;
const MIN_OPACITY = 0.2;
const MAX_OPACITY = 0.9;
const DEFAULT_COLOR = ANNOTATION_COLOR_PRESETS[0]?.color ?? '#FACC15';
const DEFAULT_OPACITY = 0.38;
const DEFAULT_STROKE_WIDTH = 2.5;

function cloneRecord(record: AnnotationRecord): AnnotationRecord {
  return {
    ...record,
    rects: record.rects.map((rect) => ({ ...rect })),
    line: record.line
      ? {
          start: { ...record.line.start },
          end: { ...record.line.end },
          kind: record.line.kind,
        }
      : undefined,
    pin: record.pin ? { ...record.pin } : undefined,
  };
}

function indexByPage(byId: Record<string, AnnotationRecord>): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  const list = Object.values(byId).sort((a, b) => a.createdAt - b.createdAt);
  for (const record of list) {
    const bucket = map[record.pageIndex];
    if (bucket) {
      bucket.push(record.id);
    } else {
      map[record.pageIndex] = [record.id];
    }
  }
  return map;
}

interface MutationCollector {
  upserts: AnnotationRecord[];
  deletes: string[];
}

function applyCommandForward(
  stateMap: Record<string, AnnotationRecord>,
  command: AnnotationCommand,
  collector: MutationCollector,
): void {
  switch (command.kind) {
    case 'CREATE':
      for (const rec of command.records) {
        const copy = cloneRecord(rec);
        stateMap[copy.id] = copy;
        collector.upserts.push(copy);
      }
      break;
    case 'UPDATE':
      for (const rec of command.after) {
        const copy = cloneRecord(rec);
        stateMap[copy.id] = copy;
        collector.upserts.push(copy);
      }
      break;
    case 'DELETE':
      for (const rec of command.records) {
        delete stateMap[rec.id];
        collector.deletes.push(rec.id);
      }
      break;
    case 'BATCH':
      for (const sub of command.commands) {
        applyCommandForward(stateMap, sub, collector);
      }
      break;
  }
}

function applyCommandInverse(
  stateMap: Record<string, AnnotationRecord>,
  command: AnnotationCommand,
  collector: MutationCollector,
): void {
  switch (command.kind) {
    case 'CREATE':
      for (const rec of command.records) {
        delete stateMap[rec.id];
        collector.deletes.push(rec.id);
      }
      break;
    case 'UPDATE':
      for (const rec of command.before) {
        const copy = cloneRecord(rec);
        stateMap[copy.id] = copy;
        collector.upserts.push(copy);
      }
      break;
    case 'DELETE':
      for (const rec of command.records) {
        const copy = cloneRecord(rec);
        stateMap[copy.id] = copy;
        collector.upserts.push(copy);
      }
      break;
    case 'BATCH':
      for (let i = command.commands.length - 1; i >= 0; i -= 1) {
        const sub = command.commands[i];
        if (sub) {
          applyCommandInverse(stateMap, sub, collector);
        }
      }
      break;
  }
}

function trimHistory(stack: AnnotationCommand[]): AnnotationCommand[] {
  if (stack.length <= MAX_HISTORY_SIZE) return stack;
  return stack.slice(stack.length - MAX_HISTORY_SIZE);
}

let pendingWriteCount = 0;

function updateSyncIndicator(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.annotationSync =
      pendingWriteCount > 0 ? 'saving' : 'idle';
  }
}

function persistCollector(collector: MutationCollector): void {
  if (collector.upserts.length === 0 && collector.deletes.length === 0) return;
  pendingWriteCount += 1;
  updateSyncIndicator();
  void applyAnnotationMutations(collector.upserts, collector.deletes)
    .catch((err: unknown) => {
      console.error('[PageGrid] Failed to persist annotation mutations', err);
    })
    .finally(() => {
      pendingWriteCount = Math.max(0, pendingWriteCount - 1);
      updateSyncIndicator();
    });
}

export type AnnotationUpdatePatch = Partial<
  Pick<
    AnnotationRecord,
    'rects' | 'line' | 'pin' | 'color' | 'opacity' | 'strokeWidth' | 'comment' | 'quoteText'
  >
>;

export interface AnnotationStoreState {
  activeDocId: string | null;
  isHydrated: boolean;
  annotationsById: Record<string, AnnotationRecord>;
  idsByPage: Record<number, string[]>;

  activeTool: AnnotationTool;
  activeColor: string;
  activeOpacity: number;
  activeStrokeWidth: number;
  activeLineKind: LineKind;
  angleSnapEnabled: boolean;

  selectedAnnotationId: string | null;
  editingNoteId: string | null;
  hoveredAnnotationId: string | null;

  undoStack: AnnotationCommand[];
  redoStack: AnnotationCommand[];

  loadForDocument: (docId: string) => Promise<void>;
  clearDocument: () => void;

  setActiveTool: (tool: AnnotationTool) => void;
  setActiveColor: (color: string) => void;
  setActiveOpacity: (opacity: number) => void;
  setActiveStrokeWidth: (width: number) => void;
  setActiveLineKind: (kind: LineKind) => void;
  toggleAngleSnap: () => void;
  setSelectedAnnotationId: (id: string | null) => void;
  setEditingNoteId: (id: string | null) => void;
  setHoveredAnnotationId: (id: string | null) => void;

  dispatchCommand: (command: AnnotationCommand) => void;
  createAnnotations: (records: AnnotationRecord[]) => void;
  updateAnnotation: (
    id: string,
    patch: AnnotationUpdatePatch,
    explicitBefore?: AnnotationRecord,
  ) => void;
  deleteAnnotation: (id: string) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
}

export const useAnnotationStore = create<AnnotationStoreState>((set, get) => ({
  activeDocId: null,
  isHydrated: false,
  annotationsById: {},
  idsByPage: {},

  activeTool: 'select',
  activeColor: DEFAULT_COLOR,
  activeOpacity: DEFAULT_OPACITY,
  activeStrokeWidth: DEFAULT_STROKE_WIDTH,
  activeLineKind: 'rule',
  angleSnapEnabled: true,

  selectedAnnotationId: null,
  editingNoteId: null,
  hoveredAnnotationId: null,

  undoStack: [],
  redoStack: [],

  loadForDocument: async (docId) => {
    set({
      activeDocId: docId,
      isHydrated: false,
      annotationsById: {},
      idsByPage: {},
      selectedAnnotationId: null,
      editingNoteId: null,
      hoveredAnnotationId: null,
      undoStack: [],
      redoStack: [],
    });

    try {
      const records = await listByDoc(docId);
      if (get().activeDocId !== docId) return;

      const byId: Record<string, AnnotationRecord> = {};
      for (const rec of records) {
        byId[rec.id] = cloneRecord(rec);
      }

      set({
        annotationsById: byId,
        idsByPage: indexByPage(byId),
        isHydrated: true,
      });
    } catch (err: unknown) {
      console.error('[PageGrid] Failed to load annotations from pagegrid_db', err);
      if (get().activeDocId === docId) {
        set({ isHydrated: true });
      }
    }
  },

  clearDocument: () => {
    set({
      activeDocId: null,
      isHydrated: false,
      annotationsById: {},
      idsByPage: {},
      selectedAnnotationId: null,
      editingNoteId: null,
      hoveredAnnotationId: null,
      undoStack: [],
      redoStack: [],
    });
  },

  setActiveTool: (tool) => {
    set((state) => ({
      activeTool: tool,
      selectedAnnotationId: tool === 'select' ? state.selectedAnnotationId : null,
      editingNoteId: tool === 'note' || tool === 'select' ? state.editingNoteId : null,
    }));
  },

  setActiveColor: (color) => {
    set({ activeColor: color });
    const selectedId = get().selectedAnnotationId;
    if (selectedId) {
      get().updateAnnotation(selectedId, { color });
    }
  },

  setActiveOpacity: (opacity) => {
    const clamped = Math.round(clamp(opacity, MIN_OPACITY, MAX_OPACITY) * 100) / 100;
    set({ activeOpacity: clamped });
    const selectedId = get().selectedAnnotationId;
    if (selectedId) {
      get().updateAnnotation(selectedId, { opacity: clamped });
    }
  },

  setActiveStrokeWidth: (width) => {
    const clamped = Math.round(clamp(width, 1, 10) * 2) / 2;
    set({ activeStrokeWidth: clamped });
    const selectedId = get().selectedAnnotationId;
    const selected = selectedId ? get().annotationsById[selectedId] : undefined;
    if (selectedId && selected?.type === 'straight_line') {
      get().updateAnnotation(selectedId, { strokeWidth: clamped });
    }
  },

  setActiveLineKind: (kind) => {
    set({ activeLineKind: kind });
    const selectedId = get().selectedAnnotationId;
    const selected = selectedId ? get().annotationsById[selectedId] : undefined;
    if (selectedId && selected?.type === 'straight_line' && selected.line) {
      get().updateAnnotation(selectedId, {
        line: { ...selected.line, kind },
      });
    }
  },

  toggleAngleSnap: () => {
    set((state) => ({ angleSnapEnabled: !state.angleSnapEnabled }));
  },

  setSelectedAnnotationId: (id) => {
    const rec = id ? get().annotationsById[id] : undefined;
    set((state) => ({
      selectedAnnotationId: id,
      activeColor: rec ? rec.color : state.activeColor,
      activeOpacity: rec ? rec.opacity : state.activeOpacity,
      activeStrokeWidth: rec?.type === 'straight_line' ? rec.strokeWidth : state.activeStrokeWidth,
      activeLineKind: rec?.line?.kind ?? state.activeLineKind,
    }));
  },

  setEditingNoteId: (id) => {
    set({ editingNoteId: id });
  },

  setHoveredAnnotationId: (id) => {
    if (get().hoveredAnnotationId !== id) {
      set({ hoveredAnnotationId: id });
    }
  },

  dispatchCommand: (command) => {
    const nextById = { ...get().annotationsById };
    const collector: MutationCollector = { upserts: [], deletes: [] };

    applyCommandForward(nextById, command, collector);
    if (collector.upserts.length === 0 && collector.deletes.length === 0) return;

    const prevSelected = get().selectedAnnotationId;
    const prevEditing = get().editingNoteId;

    set((state) => ({
      annotationsById: nextById,
      idsByPage: indexByPage(nextById),
      undoStack: trimHistory([...state.undoStack, command]),
      redoStack: [],
      selectedAnnotationId: prevSelected && nextById[prevSelected] ? prevSelected : null,
      editingNoteId: prevEditing && nextById[prevEditing] ? prevEditing : null,
    }));

    persistCollector(collector);
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  createAnnotations: (records) => {
    if (records.length === 0) return;
    get().dispatchCommand({ kind: 'CREATE', records: records.map(cloneRecord) });
  },

  updateAnnotation: (id, patch, explicitBefore) => {
    const current = get().annotationsById[id];
    if (!current) return;

    const before = cloneRecord(explicitBefore ?? current);
    const after: AnnotationRecord = cloneRecord({
      ...current,
      ...patch,
      updatedAt: Date.now(),
    });

    get().dispatchCommand({
      kind: 'UPDATE',
      before: [before],
      after: [after],
    });
  },

  deleteAnnotation: (id) => {
    const current = get().annotationsById[id];
    if (!current) return;
    get().dispatchCommand({
      kind: 'DELETE',
      records: [cloneRecord(current)],
    });
  },

  deleteSelected: () => {
    const selectedId = get().selectedAnnotationId;
    if (!selectedId) return;
    get().deleteAnnotation(selectedId);
  },

  undo: () => {
    const { undoStack, annotationsById } = get();
    if (undoStack.length === 0) return;

    const command = undoStack[undoStack.length - 1];
    if (!command) return;

    const nextById = { ...annotationsById };
    const collector: MutationCollector = { upserts: [], deletes: [] };
    applyCommandInverse(nextById, command, collector);

    const prevSelected = get().selectedAnnotationId;
    const prevEditing = get().editingNoteId;

    set((state) => ({
      annotationsById: nextById,
      idsByPage: indexByPage(nextById),
      undoStack: state.undoStack.slice(0, -1),
      redoStack: trimHistory([...state.redoStack, command]),
      selectedAnnotationId: prevSelected && nextById[prevSelected] ? prevSelected : null,
      editingNoteId: prevEditing && nextById[prevEditing] ? prevEditing : null,
    }));

    persistCollector(collector);
  },

  redo: () => {
    const { redoStack, annotationsById } = get();
    if (redoStack.length === 0) return;

    const command = redoStack[redoStack.length - 1];
    if (!command) return;

    const nextById = { ...annotationsById };
    const collector: MutationCollector = { upserts: [], deletes: [] };
    applyCommandForward(nextById, command, collector);

    const prevSelected = get().selectedAnnotationId;
    const prevEditing = get().editingNoteId;

    set((state) => ({
      annotationsById: nextById,
      idsByPage: indexByPage(nextById),
      redoStack: state.redoStack.slice(0, -1),
      undoStack: trimHistory([...state.undoStack, command]),
      selectedAnnotationId: prevSelected && nextById[prevSelected] ? prevSelected : null,
      editingNoteId: prevEditing && nextById[prevEditing] ? prevEditing : null,
    }));

    persistCollector(collector);
  },
}));
