import type { PDFDocument, PDFPage } from 'pdf-lib';
import type { AnnotationRecord, NormalizedPoint, NormalizedRect } from '../types/annotations';
import type { RotationAngle } from '../types/pdf';
import type {
  DocumentMetadataEdit,
  ExportPdfOptions,
  ExportPdfResult,
  FormFieldValue,
  PageOp,
  PlacedSignature,
} from '../types/pdfEdit';
import { normalizeRotation } from './viewportMath';

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPoint {
  x: number;
  y: number;
}

/**
 * Pure helper mapping a canonical normalized [0..1] point (top-left origin,
 * measured on the intrinsically rotated visible page) into PDF user-space points,
 * accounting for non-zero MediaBox/CropBox origins and `/Rotate` angles.
 */
export function normalizedPointToPdfPoint(
  point: NormalizedPoint,
  box: PdfBox,
  intrinsicRotation: RotationAngle,
): PdfPoint {
  const rot = normalizeRotation(intrinsicRotation);
  const nx = Math.min(Math.max(point.x, 0), 1);
  const ny = Math.min(Math.max(point.y, 0), 1);

  switch (rot) {
    case 90:
      return {
        x: box.x + ny * box.width,
        y: box.y + nx * box.height,
      };
    case 180:
      return {
        x: box.x + (1 - nx) * box.width,
        y: box.y + ny * box.height,
      };
    case 270:
      return {
        x: box.x + (1 - ny) * box.width,
        y: box.y + (1 - nx) * box.height,
      };
    case 0:
    default:
      return {
        x: box.x + nx * box.width,
        y: box.y + (1 - ny) * box.height,
      };
  }
}

/**
 * Pure helper mapping a canonical normalized [0..1] rect into an axis-aligned
 * PDF user-space rectangle accounting for MediaBox/CropBox origin and `/Rotate`.
 */
export function normalizedRectToPdfRect(
  rect: NormalizedRect,
  box: PdfBox,
  intrinsicRotation: RotationAngle,
): PdfBox {
  const p1 = normalizedPointToPdfPoint({ x: rect.x, y: rect.y }, box, intrinsicRotation);
  const p2 = normalizedPointToPdfPoint(
    { x: rect.x + rect.width, y: rect.y + rect.height },
    box,
    intrinsicRotation,
  );
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  return {
    x: minX,
    y: minY,
    width: Math.max(0.5, maxX - minX),
    height: Math.max(0.5, maxY - minY),
  };
}

export function hexToRgbNormalized(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace('#', '').trim();
  const expanded =
    cleaned.length === 3
      ? `${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`
      : cleaned.padEnd(6, '0').slice(0, 6);

  const num = Number.parseInt(expanded, 16);
  if (!Number.isFinite(num)) {
    return { r: 0.98, g: 0.8, b: 0.08 };
  }
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function getVisiblePageBox(page: PDFPage): PdfBox {
  // Prefer CropBox when present and non-degenerate; fall back to MediaBox.
  const crop = page.getCropBox();
  if (crop.width > 0 && crop.height > 0) {
    return { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
  }
  const media = page.getMediaBox();
  return { x: media.x, y: media.y, width: media.width, height: media.height };
}

function decodeDataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const base64 = dataUrl.slice(commaIdx + 1);
  if (!base64 || typeof atob !== 'function') return null;

  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Applies AcroForm field values and document metadata onto a loaded `PDFDocument`.
 */
export async function applyFormValuesAndMetadata(
  pdfDoc: PDFDocument,
  formValues: Record<string, FormFieldValue> = {},
  metadata: DocumentMetadataEdit = {},
  flattenForms: boolean = false,
): Promise<void> {
  const {
    PDFCheckBox,
    PDFDropdown,
    PDFRadioGroup,
    PDFTextField,
  } = await import('pdf-lib');

  // Apply document metadata fields when supplied.
  if (metadata.title !== undefined) pdfDoc.setTitle(metadata.title);
  if (metadata.author !== undefined) pdfDoc.setAuthor(metadata.author);
  if (metadata.subject !== undefined) pdfDoc.setSubject(metadata.subject);
  if (metadata.keywords !== undefined) {
    const keywordList = metadata.keywords
      .split(',')
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    pdfDoc.setKeywords(keywordList);
  }
  pdfDoc.setProducer('PageGrid');
  pdfDoc.setModificationDate(new Date());

  const entries = Object.entries(formValues);
  if (entries.length === 0 && !flattenForms) return;

  try {
    const form = pdfDoc.getForm();
    for (const [name, value] of entries) {
      try {
        const field = form.getField(name);
        if (field instanceof PDFTextField) {
          field.setText(typeof value === 'string' ? value : value ? 'Yes' : '');
        } else if (field instanceof PDFCheckBox) {
          if (value === true || value === 'true' || value === 'Yes') {
            field.check();
          } else {
            field.uncheck();
          }
        } else if (field instanceof PDFRadioGroup) {
          if (typeof value === 'string' && value.length > 0) {
            field.select(value);
          }
        } else if (field instanceof PDFDropdown) {
          if (typeof value === 'string' && value.length > 0) {
            field.select(value);
          }
        }
      } catch {
        // Ignore unknown or read-only fields gracefully.
      }
    }

    if (flattenForms) {
      form.flatten();
    }
  } catch {
    // Document has no AcroForm dictionary; skip cleanly.
  }
}

async function drawFlattenedAnnotationsOnPage(
  page: PDFPage,
  annotations: readonly AnnotationRecord[],
  intrinsicRotation: RotationAngle,
): Promise<void> {
  const { LineCapStyle, rgb } = await import('pdf-lib');
  const box = getVisiblePageBox(page);

  for (const ann of annotations) {
    const c = hexToRgbNormalized(ann.color);
    const color = rgb(c.r, c.g, c.b);

    if (ann.type === 'highlight') {
      for (const rect of ann.rects) {
        const pdfRect = normalizedRectToPdfRect(rect, box, intrinsicRotation);
        page.drawRectangle({
          x: pdfRect.x,
          y: pdfRect.y,
          width: pdfRect.width,
          height: pdfRect.height,
          color,
          opacity: Math.min(0.65, Math.max(0.15, ann.opacity)),
        });
      }
      continue;
    }

    if (ann.type === 'underline' || ann.type === 'strikethrough') {
      const yFactor = ann.type === 'underline' ? 0.93 : 0.52;
      for (const rect of ann.rects) {
        const pStart = normalizedPointToPdfPoint(
          { x: rect.x, y: rect.y + rect.height * yFactor },
          box,
          intrinsicRotation,
        );
        const pEnd = normalizedPointToPdfPoint(
          { x: rect.x + rect.width, y: rect.y + rect.height * yFactor },
          box,
          intrinsicRotation,
        );
        page.drawLine({
          start: pStart,
          end: pEnd,
          thickness: Math.max(1, ann.strokeWidth || 1.5),
          color,
          opacity: Math.min(1, Math.max(0.25, ann.opacity)),
          lineCap: LineCapStyle.Round,
        });
      }
      continue;
    }

    if (ann.type === 'straight_line' && ann.line) {
      const startPt = normalizedPointToPdfPoint(ann.line.start, box, intrinsicRotation);
      const endPt = normalizedPointToPdfPoint(ann.line.end, box, intrinsicRotation);
      const thickness =
        ann.line.kind === 'margin_bar'
          ? Math.max(3.5, ann.strokeWidth * 1.6)
          : Math.max(1.2, ann.strokeWidth);

      page.drawLine({
        start: startPt,
        end: endPt,
        thickness,
        color,
        opacity: Math.min(1, Math.max(0.25, ann.opacity)),
        lineCap: ann.line.kind === 'margin_bar' ? LineCapStyle.Butt : LineCapStyle.Round,
      });

      if (ann.line.kind === 'callout') {
        page.drawCircle({
          x: startPt.x,
          y: startPt.y,
          size: Math.max(2.5, thickness * 1.1),
          color,
          opacity: Math.min(1, ann.opacity),
        });
        const angle = Math.atan2(endPt.y - startPt.y, endPt.x - startPt.x);
        const headLen = Math.max(7, thickness * 3);
        const spread = Math.PI / 6;
        page.drawLine({
          start: endPt,
          end: {
            x: endPt.x - headLen * Math.cos(angle - spread),
            y: endPt.y - headLen * Math.sin(angle - spread),
          },
          thickness: Math.max(1.2, thickness * 0.85),
          color,
          opacity: Math.min(1, ann.opacity),
          lineCap: LineCapStyle.Round,
        });
        page.drawLine({
          start: endPt,
          end: {
            x: endPt.x - headLen * Math.cos(angle + spread),
            y: endPt.y - headLen * Math.sin(angle + spread),
          },
          thickness: Math.max(1.2, thickness * 0.85),
          color,
          opacity: Math.min(1, ann.opacity),
          lineCap: LineCapStyle.Round,
        });
      }
      continue;
    }

    if (ann.type === 'note' && ann.pin) {
      const center = normalizedPointToPdfPoint(ann.pin, box, intrinsicRotation);
      page.drawCircle({
        x: center.x,
        y: center.y,
        size: 8,
        color,
        opacity: 0.95,
        borderColor: rgb(0.1, 0.1, 0.12),
        borderWidth: 0.8,
      });
    }
  }
}

async function attachNativeAnnotationsOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  annotations: readonly AnnotationRecord[],
  intrinsicRotation: RotationAngle,
): Promise<void> {
  const { PDFArray, PDFName, PDFString } = await import('pdf-lib');
  const box = getVisiblePageBox(page);
  const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  const annotsArray = existingAnnots ?? pdfDoc.context.obj([]);

  for (const ann of annotations) {
    const c = hexToRgbNormalized(ann.color);
    const colorArr = [c.r, c.g, c.b];
    const ca = Math.min(1, Math.max(0.1, ann.opacity));

    if (ann.type === 'highlight' || ann.type === 'underline' || ann.type === 'strikethrough') {
      if (ann.rects.length === 0) continue;
      const subtype =
        ann.type === 'highlight'
          ? 'Highlight'
          : ann.type === 'underline'
            ? 'Underline'
            : 'StrikeOut';

      const quadPoints: number[] = [];
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;

      for (const rect of ann.rects) {
        const pr = normalizedRectToPdfRect(rect, box, intrinsicRotation);
        const x1 = pr.x;
        const y1 = pr.y;
        const x2 = pr.x + pr.width;
        const y2 = pr.y + pr.height;
        minX = Math.min(minX, x1);
        minY = Math.min(minY, y1);
        maxX = Math.max(maxX, x2);
        maxY = Math.max(maxY, y2);
        // ISO 32000 QuadPoints order: TL, TR, BL, BR
        quadPoints.push(x1, y2, x2, y2, x1, y1, x2, y1);
      }

      const annotDict = pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: subtype,
        Rect: [minX, minY, maxX, maxY],
        QuadPoints: quadPoints,
        C: colorArr,
        CA: ca,
        F: 4, // Print flag
        T: PDFString.of('PageGrid'),
        Contents: PDFString.of(ann.comment ?? ann.quoteText ?? ''),
      });
      annotsArray.push(pdfDoc.context.register(annotDict));
      continue;
    }

    if (ann.type === 'straight_line' && ann.line) {
      const s = normalizedPointToPdfPoint(ann.line.start, box, intrinsicRotation);
      const e = normalizedPointToPdfPoint(ann.line.end, box, intrinsicRotation);
      const pad = Math.max(4, ann.strokeWidth * 2);
      const rect = [
        Math.min(s.x, e.x) - pad,
        Math.min(s.y, e.y) - pad,
        Math.max(s.x, e.x) + pad,
        Math.max(s.y, e.y) + pad,
      ];

      const annotDict = pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Line',
        Rect: rect,
        L: [s.x, s.y, e.x, e.y],
        BS: { W: Math.max(1, ann.strokeWidth) },
        C: colorArr,
        CA: ca,
        F: 4,
        T: PDFString.of('PageGrid'),
        Contents: PDFString.of(ann.comment ?? ''),
        ...(ann.line.kind === 'callout'
          ? { LE: [PDFName.of('Circle'), PDFName.of('OpenArrow')] }
          : {}),
      });
      annotsArray.push(pdfDoc.context.register(annotDict));
      continue;
    }

    if (ann.type === 'note' && ann.pin) {
      const pt = normalizedPointToPdfPoint(ann.pin, box, intrinsicRotation);
      const annotDict = pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [pt.x - 10, pt.y - 10, pt.x + 10, pt.y + 10],
        Name: 'Comment',
        C: colorArr,
        F: 4,
        T: PDFString.of('PageGrid'),
        Contents: PDFString.of(ann.comment ?? ''),
      });
      annotsArray.push(pdfDoc.context.register(annotDict));
    }
  }

  if (!existingAnnots) {
    page.node.set(PDFName.of('Annots'), annotsArray);
  }
}

async function drawSignaturesOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  signatures: readonly PlacedSignature[],
  intrinsicRotation: RotationAngle,
): Promise<number> {
  const { degrees } = await import('pdf-lib');
  const box = getVisiblePageBox(page);
  let drawn = 0;

  for (const sig of signatures) {
    const bytes = decodeDataUrlToBytes(sig.dataUrl);
    if (!bytes) continue;

    try {
      const pngImage = await pdfDoc.embedPng(bytes);
      const visualBL = normalizedPointToPdfPoint(
        { x: sig.rect.x, y: sig.rect.y + sig.rect.height },
        box,
        intrinsicRotation,
      );
      const rot = normalizeRotation(intrinsicRotation);
      const pdfWidth =
        rot === 90 || rot === 270 ? sig.rect.height * box.width : sig.rect.width * box.width;
      const pdfHeight =
        rot === 90 || rot === 270 ? sig.rect.width * box.height : sig.rect.height * box.height;

      // In visual space, draw width along visual X and height along visual Y.
      const drawW = rot === 90 || rot === 270 ? sig.rect.width * box.height : pdfWidth;
      const drawH = rot === 90 || rot === 270 ? sig.rect.height * box.width : pdfHeight;

      page.drawImage(pngImage, {
        x: visualBL.x,
        y: visualBL.y,
        width: Math.max(4, drawW),
        height: Math.max(4, drawH),
        rotate: rot === 0 ? undefined : degrees(normalizeRotation(360 - rot)),
      });
      drawn += 1;
    } catch {
      // Skip invalid PNG payload cleanly.
    }
  }

  return drawn;
}

export interface ExportDocumentInput {
  sourceBytes: Uint8Array;
  annotations: readonly AnnotationRecord[];
  placedSignatures?: readonly PlacedSignature[];
  formValues?: Record<string, FormFieldValue>;
  metadata?: DocumentMetadataEdit;
  pageOps?: readonly PageOp[];
  options: ExportPdfOptions;
}

/**
 * Exports a standards-compliant PDF with optional annotations (`flattened-vector`
 * or `native-annotations` with automatic safe fallback), placed signatures,
 * AcroForm values, metadata edits, and page reorder/rotate/delete operations.
 */
export async function exportAnnotatedPdf(input: ExportDocumentInput): Promise<ExportPdfResult> {
  const { PDFDocument, degrees } = await import('pdf-lib');
  const {
    sourceBytes,
    annotations,
    placedSignatures = [],
    formValues = {},
    metadata = {},
    pageOps,
    options,
  } = input;

  const includeAnnotations = options.includeAnnotations ?? true;
  const includeSignatures = options.includeSignatures ?? true;
  const includeFormValues = options.includeFormValues ?? true;
  const includeMetadata = options.includeMetadata ?? true;
  const applyPageOps = options.applyPageOps ?? true;

  // Load original document and apply annotations/signatures on source page indices FIRST
  // so page reordering or deletions never shift annotation coordinates.
  const workingDoc = await PDFDocument.load(sourceBytes.slice(), {
    ignoreEncryption: false,
  });

  if (includeFormValues || includeMetadata || options.flattenForms) {
    await applyFormValuesAndMetadata(
      workingDoc,
      includeFormValues ? formValues : {},
      includeMetadata ? metadata : {},
      options.flattenForms ?? false,
    );
  }

  const pageCountSrc = workingDoc.getPageCount();
  let modeUsed = options.mode;
  let fallbackReason: string | undefined;
  let annotationCount = 0;
  let signatureCount = 0;

  if (includeAnnotations && annotations.length > 0) {
    const byPage = new Map<number, AnnotationRecord[]>();
    for (const ann of annotations) {
      if (ann.pageIndex < 0 || ann.pageIndex >= pageCountSrc) continue;
      const list = byPage.get(ann.pageIndex);
      if (list) list.push(ann);
      else byPage.set(ann.pageIndex, [ann]);
      annotationCount += 1;
    }

    if (options.mode === 'native-annotations') {
      try {
        for (const [pageIdx, list] of byPage.entries()) {
          const page = workingDoc.getPage(pageIdx);
          const rot = normalizeRotation(page.getRotation().angle);
          await attachNativeAnnotationsOnPage(workingDoc, page, list, rot);
        }
      } catch (err: unknown) {
        modeUsed = 'flattened-vector';
        fallbackReason =
          err instanceof Error
            ? `Native annotations fell back to flattened vectors: ${err.message}`
            : 'Native annotations fell back to flattened vectors.';
        for (const [pageIdx, list] of byPage.entries()) {
          const page = workingDoc.getPage(pageIdx);
          const rot = normalizeRotation(page.getRotation().angle);
          await drawFlattenedAnnotationsOnPage(page, list, rot);
        }
      }
    } else {
      for (const [pageIdx, list] of byPage.entries()) {
        const page = workingDoc.getPage(pageIdx);
        const rot = normalizeRotation(page.getRotation().angle);
        await drawFlattenedAnnotationsOnPage(page, list, rot);
      }
    }
  }

  if (includeSignatures && placedSignatures.length > 0) {
    const sigByPage = new Map<number, PlacedSignature[]>();
    for (const sig of placedSignatures) {
      if (sig.pageIndex < 0 || sig.pageIndex >= pageCountSrc) continue;
      const list = sigByPage.get(sig.pageIndex);
      if (list) list.push(sig);
      else sigByPage.set(sig.pageIndex, [sig]);
    }
    for (const [pageIdx, list] of sigByPage.entries()) {
      const page = workingDoc.getPage(pageIdx);
      const rot = normalizeRotation(page.getRotation().angle);
      signatureCount += await drawSignaturesOnPage(workingDoc, page, list, rot);
    }
  }

  // Apply page reorder / delete / per-page rotation if requested and non-identity.
  const isCustomOps =
    applyPageOps &&
    pageOps !== undefined &&
    pageOps.length > 0 &&
    (pageOps.length !== pageCountSrc ||
      pageOps.some((op, idx) => op.sourceIndex !== idx || op.rotationDelta !== 0));

  if (isCustomOps && pageOps) {
    const finalDoc = await PDFDocument.create();
    const indices = pageOps.map((op) => op.sourceIndex);
    const copied = await finalDoc.copyPages(workingDoc, indices);

    copied.forEach((page, i) => {
      const op = pageOps[i];
      if (!op) return;
      if (op.rotationDelta !== 0) {
        const cur = page.getRotation().angle;
        page.setRotation(degrees(normalizeRotation(cur + op.rotationDelta)));
      }
      finalDoc.addPage(page);
    });

    if (includeMetadata) {
      await applyFormValuesAndMetadata(finalDoc, {}, metadata, false);
    } else {
      finalDoc.setProducer('PageGrid');
    }

    const bytes = await finalDoc.save();
    return {
      bytes,
      modeUsed,
      fallbackReason,
      pageCount: finalDoc.getPageCount(),
      annotationCount,
      signatureCount,
    };
  }

  const bytes = await workingDoc.save();
  return {
    bytes,
    modeUsed,
    fallbackReason,
    pageCount: workingDoc.getPageCount(),
    annotationCount,
    signatureCount,
  };
}
