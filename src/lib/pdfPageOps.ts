import type { PageOp } from '../types/pdfEdit';
import { normalizeRotation } from './viewportMath';

/**
 * Dynamically imports `pdf-lib` on demand so Stage 1–3 initial loads stay fast.
 */
async function loadPdfLib() {
  return import('pdf-lib');
}

/**
 * Reorders, omits (deletes), and applies per-page clockwise rotation deltas to a PDF.
 */
export async function reorderAndRotatePages(
  sourceBytes: Uint8Array,
  pageOps: readonly PageOp[],
): Promise<Uint8Array> {
  if (pageOps.length === 0) {
    throw new Error('A PDF document must retain at least one page.');
  }

  const { PDFDocument, degrees } = await loadPdfLib();
  const srcDoc = await PDFDocument.load(sourceBytes.slice(), {
    ignoreEncryption: false,
  });
  const totalSrc = srcDoc.getPageCount();

  for (const op of pageOps) {
    if (!Number.isInteger(op.sourceIndex) || op.sourceIndex < 0 || op.sourceIndex >= totalSrc) {
      throw new Error(`Invalid source page index: ${op.sourceIndex}`);
    }
  }

  const outDoc = await PDFDocument.create();
  const indices = pageOps.map((op) => op.sourceIndex);
  const copiedPages = await outDoc.copyPages(srcDoc, indices);

  copiedPages.forEach((page, i) => {
    const op = pageOps[i];
    if (!op) return;
    if (op.rotationDelta !== 0) {
      const current = page.getRotation().angle;
      page.setRotation(degrees(normalizeRotation(current + op.rotationDelta)));
    }
    outDoc.addPage(page);
  });

  // Preserve basic document metadata where available.
  const title = srcDoc.getTitle();
  const author = srcDoc.getAuthor();
  const subject = srcDoc.getSubject();
  if (title) outDoc.setTitle(title);
  if (author) outDoc.setAuthor(author);
  if (subject) outDoc.setSubject(subject);
  outDoc.setProducer('PageGrid');

  return outDoc.save();
}

/**
 * Extracts a subset of 0-based page indices into a standalone PDF document.
 */
export async function extractPages(
  sourceBytes: Uint8Array,
  pageIndices: readonly number[],
): Promise<Uint8Array> {
  if (pageIndices.length === 0) {
    throw new Error('Select at least one page to extract.');
  }

  const { PDFDocument } = await loadPdfLib();
  const srcDoc = await PDFDocument.load(sourceBytes.slice(), {
    ignoreEncryption: false,
  });
  const total = srcDoc.getPageCount();
  const validIndices = pageIndices.filter(
    (idx) => Number.isInteger(idx) && idx >= 0 && idx < total,
  );
  if (validIndices.length === 0) {
    throw new Error('No valid page indices selected for extraction.');
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, validIndices);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  outDoc.setProducer('PageGrid');

  return outDoc.save();
}

/**
 * Merges multiple PDF byte buffers sequentially into a single PDF document.
 */
export async function mergePdfBuffers(buffers: readonly Uint8Array[]): Promise<Uint8Array> {
  if (buffers.length === 0) {
    throw new Error('Provide at least one PDF buffer to merge.');
  }

  const { PDFDocument } = await loadPdfLib();
  const merged = await PDFDocument.create();

  for (const buffer of buffers) {
    const doc = await PDFDocument.load(buffer.slice(), {
      ignoreEncryption: false,
    });
    const indices = doc.getPageIndices();
    const copied = await merged.copyPages(doc, indices);
    for (const page of copied) {
      merged.addPage(page);
    }
  }

  merged.setProducer('PageGrid');
  merged.setModificationDate(new Date());

  return merged.save();
}
