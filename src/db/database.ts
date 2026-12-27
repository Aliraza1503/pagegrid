import Dexie, { type EntityTable } from 'dexie';
import type { AnnotationRecord } from '../types/annotations';
import type { BookmarkRecord } from '../types/navigation';
import type { DocumentEditsRecord, SignatureRecord } from '../types/pdfEdit';
import type {
  DocumentReadingStatePatch,
  DocumentRecord,
  DocumentSummary,
} from '../types/pdf';

const DB_NAME = 'pagegrid_db';
const DEFAULT_RECENT_LIMIT = 24;

export class PageGridDatabase extends Dexie {
  documents!: EntityTable<DocumentRecord, 'id'>;
  annotations!: EntityTable<AnnotationRecord, 'id'>;
  bookmarks!: EntityTable<BookmarkRecord, 'id'>;
  signatures!: EntityTable<SignatureRecord, 'id'>;
  documentEdits!: EntityTable<DocumentEditsRecord, 'docId'>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      documents: '&id, name, updatedAt',
    });
    this.version(2).stores({
      documents: '&id, name, updatedAt',
      annotations: '&id, docId, [docId+pageIndex], type, updatedAt',
    });
    this.version(3).stores({
      documents: '&id, name, updatedAt',
      annotations: '&id, docId, [docId+pageIndex], type, updatedAt',
      bookmarks: '&id, docId, [docId+pageIndex], createdAt',
    });
    this.version(4).stores({
      documents: '&id, name, updatedAt',
      annotations: '&id, docId, [docId+pageIndex], type, updatedAt',
      bookmarks: '&id, docId, [docId+pageIndex], createdAt',
      signatures: '&id, createdAt',
      documentEdits: '&docId, updatedAt',
    });
  }
}

export const db = new PageGridDatabase();

/**
 * Generates a deterministic document ID from file bytes (when available) or file metadata,
 * allowing re-opened PDFs to resume their saved reading state instead of duplicating records.
 */
export async function computeDocumentId(
  file: Pick<File, 'name' | 'size' | 'lastModified'>,
  bytes?: Uint8Array,
): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && bytes) {
    // Hash up to the first 512 KB plus total size and name to keep hashing fast for huge PDFs
    // while reliably distinguishing distinct files.
    const SAMPLE_LIMIT = 512 * 1024;
    const sample = bytes.byteLength > SAMPLE_LIMIT ? bytes.subarray(0, SAMPLE_LIMIT) : bytes;
    const metaBytes = new TextEncoder().encode(`|${file.size}|${sample.byteLength}|${file.name}`);
    const payload = new Uint8Array(sample.byteLength + metaBytes.byteLength);
    payload.set(sample, 0);
    payload.set(metaBytes, sample.byteLength);

    const digest = await crypto.subtle.digest('SHA-256', payload);
    const hex = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    return `doc_${hex.slice(0, 32)}`;
  }

  const raw = `${file.name}::${file.size}::${file.lastModified}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `doc_${(hash >>> 0).toString(16)}_${file.size}`;
}

export async function saveDocument(record: DocumentRecord): Promise<void> {
  await db.documents.put(record);
}

export async function loadDocument(id: string): Promise<DocumentRecord | undefined> {
  return db.documents.get(id);
}

/**
 * Lists recent documents ordered by most recently updated, omitting the PDF `blob`
 * from the returned summary array so the home screen stays lightweight in memory.
 */
export async function listRecentDocuments(
  limit: number = DEFAULT_RECENT_LIMIT,
): Promise<DocumentSummary[]> {
  const summaries: DocumentSummary[] = [];
  await db.documents
    .orderBy('updatedAt')
    .reverse()
    .limit(limit)
    .each((record) => {
      summaries.push({
        id: record.id,
        name: record.name,
        size: record.size,
        pageCount: record.pageCount,
        lastPage: record.lastPage,
        scrollRatio: record.scrollRatio,
        zoomMode: record.zoomMode,
        zoomLevel: record.zoomLevel,
        rotation: record.rotation,
        theme: record.theme,
        layoutMode: record.layoutMode,
        updatedAt: record.updatedAt,
      });
    });
  return summaries;
}

export async function updateReadingState(
  id: string,
  patch: DocumentReadingStatePatch,
): Promise<void> {
  await db.documents.update(id, {
    ...patch,
    updatedAt: patch.updatedAt ?? Date.now(),
  });
}

export async function deleteDocument(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.documents, db.annotations, db.bookmarks, db.documentEdits],
    async () => {
      await db.documents.delete(id);
      await db.annotations.where('docId').equals(id).delete();
      await db.bookmarks.where('docId').equals(id).delete();
      await db.documentEdits.delete(id);
    },
  );
}

// ---------------------------------------------------------------------------
// Stage 2 Annotation Persistence Helpers (`pagegrid_db.annotations`)
// ---------------------------------------------------------------------------

export async function listByDoc(docId: string): Promise<AnnotationRecord[]> {
  return db.annotations.where('docId').equals(docId).sortBy('createdAt');
}

export async function upsertMany(records: readonly AnnotationRecord[]): Promise<void> {
  if (records.length === 0) return;
  await db.annotations.bulkPut([...records]);
}

export async function deleteById(id: string): Promise<void> {
  await db.annotations.delete(id);
}

export async function deleteManyByIds(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.annotations.bulkDelete([...ids]);
}

export async function deleteByDoc(docId: string): Promise<void> {
  await db.annotations.where('docId').equals(docId).delete();
}

export async function applyAnnotationMutations(
  upserts: readonly AnnotationRecord[],
  deletes: readonly string[],
): Promise<void> {
  if (upserts.length === 0 && deletes.length === 0) return;
  await db.transaction('rw', db.annotations, async () => {
    if (deletes.length > 0) {
      await db.annotations.bulkDelete([...deletes]);
    }
    if (upserts.length > 0) {
      await db.annotations.bulkPut([...upserts]);
    }
  });
}

// ---------------------------------------------------------------------------
// Stage 3 Bookmark Persistence Helpers (`pagegrid_db.bookmarks`)
// ---------------------------------------------------------------------------

export async function listBookmarksByDoc(docId: string): Promise<BookmarkRecord[]> {
  const rows = await db.bookmarks.where('docId').equals(docId).toArray();
  return rows.sort((a, b) =>
    a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex : a.createdAt - b.createdAt,
  );
}

export async function upsertBookmark(record: BookmarkRecord): Promise<void> {
  await db.bookmarks.put(record);
}

export async function deleteBookmarkById(id: string): Promise<void> {
  await db.bookmarks.delete(id);
}

// ---------------------------------------------------------------------------
// Stage 4 Signatures & Document Edits Helpers (`pagegrid_db`)
// ---------------------------------------------------------------------------

export async function listSignatures(): Promise<SignatureRecord[]> {
  return db.signatures.orderBy('createdAt').reverse().toArray();
}

export async function saveSignature(record: SignatureRecord): Promise<void> {
  await db.signatures.put(record);
}

export async function deleteSignatureById(id: string): Promise<void> {
  await db.signatures.delete(id);
}

export async function loadDocumentEdits(docId: string): Promise<DocumentEditsRecord | undefined> {
  return db.documentEdits.get(docId);
}

export async function saveDocumentEdits(record: DocumentEditsRecord): Promise<void> {
  await db.documentEdits.put({
    ...record,
    updatedAt: record.updatedAt ?? Date.now(),
  });
}
