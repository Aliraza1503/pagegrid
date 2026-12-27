import { PDFArray, PDFDocument, PDFName, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  applyFormValuesAndMetadata,
  exportAnnotatedPdf,
  hexToRgbNormalized,
  normalizedPointToPdfPoint,
  normalizedRectToPdfRect,
} from '../pdfExporter';
import {
  extractPages,
  mergePdfBuffers,
  reorderAndRotatePages,
} from '../pdfPageOps';
import type { AnnotationRecord } from '../../types/annotations';

async function createSamplePdf(pageCount: number, withFormField = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Page ${i + 1}`, { x: 72, y: 720, size: 18 });
    if (i === 0 && withFormField) {
      const form = doc.getForm();
      const field = form.createTextField('student_name');
      field.addToPage(page, { x: 72, y: 620, width: 200, height: 24 });
      const check = form.createCheckBox('agreed');
      check.addToPage(page, { x: 72, y: 580, width: 18, height: 18 });
    }
  }
  return doc.save();
}

const SAMPLE_ANNOTATIONS: AnnotationRecord[] = [
  {
    id: 'ann_hl_1',
    docId: 'doc_test',
    pageIndex: 0,
    type: 'highlight',
    rects: [{ x: 0.1, y: 0.15, width: 0.4, height: 0.04 }],
    color: '#FACC15',
    opacity: 0.38,
    strokeWidth: 0,
    quoteText: 'Sample highlighted passage',
    comment: 'Important definition',
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'ann_line_1',
    docId: 'doc_test',
    pageIndex: 0,
    type: 'straight_line',
    rects: [],
    line: {
      start: { x: 0.1, y: 0.4 },
      end: { x: 0.7, y: 0.4 },
      kind: 'callout',
    },
    color: '#FF7A1A',
    opacity: 0.9,
    strokeWidth: 2.5,
    comment: 'Key rule',
    createdAt: 1100,
    updatedAt: 1100,
  },
  {
    id: 'ann_note_1',
    docId: 'doc_test',
    pageIndex: 1,
    type: 'note',
    rects: [],
    pin: { x: 0.5, y: 0.5 },
    color: '#2CA6C2',
    opacity: 1,
    strokeWidth: 0,
    comment: 'Review page 2',
    createdAt: 1200,
    updatedAt: 1200,
  },
];

describe('PDF coordinate mapping', () => {
  it('converts hex colors to normalized RGB safely', () => {
    const rgb = hexToRgbNormalized('#FF7A1A');
    expect(rgb.r).toBeCloseTo(1, 3);
    expect(rgb.g).toBeCloseTo(0x7a / 255, 3);
    expect(rgb.b).toBeCloseTo(0x1a / 255, 3);
  });

  it('accounts for non-zero CropBox origin and /Rotate angles', () => {
    const box = { x: 20, y: 40, width: 500, height: 700 };

    // 0° top-left maps to (x, y + height)
    const p0 = normalizedPointToPdfPoint({ x: 0, y: 0 }, box, 0);
    expect(p0.x).toBeCloseTo(20, 4);
    expect(p0.y).toBeCloseTo(740, 4);

    // 0° full rect equals CropBox
    const full0 = normalizedRectToPdfRect({ x: 0, y: 0, width: 1, height: 1 }, box, 0);
    expect(full0.x).toBeCloseTo(20, 4);
    expect(full0.y).toBeCloseTo(40, 4);
    expect(full0.width).toBeCloseTo(500, 4);
    expect(full0.height).toBeCloseTo(700, 4);

    // 90° clockwise: visual top-left (0,0) -> unrotated bottom-left (20, 40)
    const p90 = normalizedPointToPdfPoint({ x: 0, y: 0 }, box, 90);
    expect(p90.x).toBeCloseTo(20, 4);
    expect(p90.y).toBeCloseTo(40, 4);

    // 180°: visual top-left (0,0) -> unrotated bottom-right (520, 40)
    const p180 = normalizedPointToPdfPoint({ x: 0, y: 0 }, box, 180);
    expect(p180.x).toBeCloseTo(520, 4);
    expect(p180.y).toBeCloseTo(40, 4);

    // 270°: visual top-left (0,0) -> unrotated top-right (520, 740)
    const p270 = normalizedPointToPdfPoint({ x: 0, y: 0 }, box, 270);
    expect(p270.x).toBeCloseTo(520, 4);
    expect(p270.y).toBeCloseTo(740, 4);
  });
});

describe('pdfExporter & pdfPageOps', () => {
  it('exports flattened-vector PDFs with annotations, forms, and metadata', async () => {
    const src = await createSamplePdf(2, true);
    const result = await exportAnnotatedPdf({
      sourceBytes: src,
      annotations: SAMPLE_ANNOTATIONS,
      formValues: { student_name: 'Ada Lovelace', agreed: true },
      metadata: {
        title: 'Annotated Paper',
        author: 'PageGrid User',
        subject: 'Geometry',
        keywords: 'pdf, annotations',
      },
      options: {
        mode: 'flattened-vector',
        includeAnnotations: true,
        includeFormValues: true,
        includeMetadata: true,
      },
    });

    expect(result.modeUsed).toBe('flattened-vector');
    expect(result.pageCount).toBe(2);
    expect(result.annotationCount).toBe(3);

    const reloaded = await PDFDocument.load(result.bytes);
    expect(reloaded.getTitle()).toBe('Annotated Paper');
    expect(reloaded.getAuthor()).toBe('PageGrid User');
    expect(reloaded.getSubject()).toBe('Geometry');
    expect(reloaded.getForm().getTextField('student_name').getText()).toBe('Ada Lovelace');
    expect(reloaded.getForm().getCheckBox('agreed').isChecked()).toBe(true);
  });

  it('exports ISO 32000 native /Annots entries when native-annotations mode is selected', async () => {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([612, 792]);
    p1.setRotation(degrees(90));
    doc.addPage([612, 792]);
    const src = await doc.save();

    const result = await exportAnnotatedPdf({
      sourceBytes: src,
      annotations: SAMPLE_ANNOTATIONS,
      options: {
        mode: 'native-annotations',
        includeAnnotations: true,
      },
    });

    expect(result.modeUsed).toBe('native-annotations');
    const reloaded = await PDFDocument.load(result.bytes);
    const p1Annots = reloaded.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    const p2Annots = reloaded.getPage(1).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    expect(p1Annots?.size()).toBe(2);
    expect(p2Annots?.size()).toBe(1);
  });

  it('reorders, deletes, rotates, extracts, and merges PDF pages', async () => {
    const src = await createSamplePdf(3);

    // Reorder [2, 0] (deleting page 1) and rotate new page 0 by 90° CW
    const reordered = await reorderAndRotatePages(src, [
      { id: 'op1', sourceIndex: 2, rotationDelta: 90 },
      { id: 'op2', sourceIndex: 0, rotationDelta: 0 },
    ]);
    const reorderedDoc = await PDFDocument.load(reordered);
    expect(reorderedDoc.getPageCount()).toBe(2);
    expect(reorderedDoc.getPage(0).getRotation().angle).toBe(90);
    expect(reloadedRotation(reorderedDoc, 1)).toBe(0);

    // Extract single page [1]
    const extracted = await extractPages(src, [1]);
    const extractedDoc = await PDFDocument.load(extracted);
    expect(extractedDoc.getPageCount()).toBe(1);

    // Merge reordered (2p) + extracted (1p) = 3p
    const merged = await mergePdfBuffers([reordered, extracted]);
    const mergedDoc = await PDFDocument.load(merged);
    expect(mergedDoc.getPageCount()).toBe(3);

    await applyFormValuesAndMetadata(mergedDoc, {}, { title: 'Merged Output' });
    expect(mergedDoc.getTitle()).toBe('Merged Output');
  });
});

function reloadedRotation(doc: PDFDocument, idx: number): number {
  return doc.getPage(idx).getRotation().angle;
}
