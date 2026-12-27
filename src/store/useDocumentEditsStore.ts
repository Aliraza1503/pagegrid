import { create } from 'zustand';
import {
  deleteSignatureById,
  listSignatures,
  loadDocumentEdits,
  saveDocumentEdits,
  saveSignature,
} from '../db/database';
import type {
  DocumentMetadataEdit,
  FormFieldValue,
  PageOp,
  PlacedSignature,
  SignatureRecord,
} from '../types/pdfEdit';
import { useReaderStore } from './useReaderStore';

export interface DocumentEditsStoreState {
  activeDocId: string | null;
  pageOps: PageOp[];
  placedSignatures: PlacedSignature[];
  formValues: Record<string, FormFieldValue>;
  metadata: DocumentMetadataEdit;
  signaturesLibrary: SignatureRecord[];
  activePlacementSignature: SignatureRecord | null;

  loadEditsForDoc: (docId: string, pageCount: number) => Promise<void>;
  clearEdits: () => void;

  loadSignaturesLibrary: () => Promise<void>;
  addSignatureToLibrary: (record: SignatureRecord) => Promise<void>;
  removeSignatureFromLibrary: (id: string) => Promise<void>;
  setActivePlacementSignature: (sig: SignatureRecord | null) => void;

  placeSignature: (placed: PlacedSignature) => void;
  updatePlacedSignature: (id: string, patch: Partial<Pick<PlacedSignature, 'rect'>>) => void;
  deletePlacedSignature: (id: string) => void;

  setFormValue: (name: string, value: FormFieldValue) => void;
  setMetadata: (patch: Partial<DocumentMetadataEdit>) => void;
  setPageOps: (ops: PageOp[]) => void;
  markSaved: () => void;
}

function buildIdentityOps(pageCount: number): PageOp[] {
  const ops: PageOp[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    ops.push({ id: `p_${i}`, sourceIndex: i, rotationDelta: 0 });
  }
  return ops;
}

function persistEdits(state: DocumentEditsStoreState): void {
  if (!state.activeDocId) return;
  void saveDocumentEdits({
    docId: state.activeDocId,
    pageOps: state.pageOps,
    placedSignatures: state.placedSignatures,
    formValues: state.formValues,
    metadata: state.metadata,
    updatedAt: Date.now(),
  }).catch((err: unknown) => {
    console.error('[PageGrid] Failed to save document edits', err);
  });
}

export const useDocumentEditsStore = create<DocumentEditsStoreState>((set, get) => ({
  activeDocId: null,
  pageOps: [],
  placedSignatures: [],
  formValues: {},
  metadata: {},
  signaturesLibrary: [],
  activePlacementSignature: null,

  loadEditsForDoc: async (docId, pageCount) => {
    const identity = buildIdentityOps(pageCount);
    set({
      activeDocId: docId,
      pageOps: identity,
      placedSignatures: [],
      formValues: {},
      metadata: {},
      activePlacementSignature: null,
    });

    try {
      const saved = await loadDocumentEdits(docId);
      if (get().activeDocId !== docId) return;

      if (saved) {
        set({
          pageOps: saved.pageOps.length > 0 ? saved.pageOps : identity,
          placedSignatures: saved.placedSignatures,
          formValues: saved.formValues,
          metadata: saved.metadata,
        });
      }
    } catch (err: unknown) {
      console.error('[PageGrid] Failed to load document edits', err);
    }
  },

  clearEdits: () => {
    set({
      activeDocId: null,
      pageOps: [],
      placedSignatures: [],
      formValues: {},
      metadata: {},
      activePlacementSignature: null,
    });
  },

  loadSignaturesLibrary: async () => {
    try {
      const list = await listSignatures();
      set({ signaturesLibrary: list });
    } catch (err: unknown) {
      console.error('[PageGrid] Failed to load signatures', err);
    }
  },

  addSignatureToLibrary: async (record) => {
    set((state) => ({
      signaturesLibrary: [record, ...state.signaturesLibrary],
    }));
    await saveSignature(record);
  },

  removeSignatureFromLibrary: async (id) => {
    set((state) => ({
      signaturesLibrary: state.signaturesLibrary.filter((s) => s.id !== id),
      activePlacementSignature:
        state.activePlacementSignature?.id === id ? null : state.activePlacementSignature,
    }));
    await deleteSignatureById(id);
  },

  setActivePlacementSignature: (sig) => {
    set({ activePlacementSignature: sig });
  },

  placeSignature: (placed) => {
    set((state) => {
      const next = {
        ...state,
        placedSignatures: [...state.placedSignatures, placed],
        activePlacementSignature: null,
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  updatePlacedSignature: (id, patch) => {
    set((state) => {
      const next = {
        ...state,
        placedSignatures: state.placedSignatures.map((s) =>
          s.id === id ? { ...s, ...patch } : s,
        ),
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  deletePlacedSignature: (id) => {
    set((state) => {
      const next = {
        ...state,
        placedSignatures: state.placedSignatures.filter((s) => s.id !== id),
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  setFormValue: (name, value) => {
    set((state) => {
      const next = {
        ...state,
        formValues: { ...state.formValues, [name]: value },
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  setMetadata: (patch) => {
    set((state) => {
      const next = {
        ...state,
        metadata: { ...state.metadata, ...patch },
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  setPageOps: (ops) => {
    set((state) => {
      const next = {
        ...state,
        pageOps: ops,
      };
      persistEdits(next);
      return next;
    });
    useReaderStore.getState().setHasUnsavedEdits(true);
  },

  markSaved: () => {
    useReaderStore.getState().setHasUnsavedEdits(false);
  },
}));
