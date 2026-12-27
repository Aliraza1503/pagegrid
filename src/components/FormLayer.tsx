import { useEffect, useState } from 'react';
import {
  isRenderingCancelledException,
  type PdfDocumentHandle,
} from '../lib/pdfEngine';
import { useDocumentEditsStore } from '../store/useDocumentEditsStore';
import type { FormFieldDescriptor, FormFieldKind } from '../types/pdfEdit';
import type { RotationAngle } from '../types/pdf';

interface FormLayerProps {
  docHandle: PdfDocumentHandle;
  pageIndex: number;
  width: number;
  height: number;
  rotation: RotationAngle;
}

interface RawPdfAnnotation {
  subtype?: string;
  fieldName?: string;
  fieldType?: string;
  fieldValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  multiLine?: boolean;
  readOnly?: boolean;
  buttonValue?: string;
  options?: ReadonlyArray<{ exportValue?: string; displayValue?: string } | string>;
  rect?: number[];
}

function classifyFieldKind(annot: RawPdfAnnotation): FormFieldKind | null {
  if (annot.subtype !== 'Widget') return null;
  if (annot.fieldType === 'Tx') return 'text';
  if (annot.fieldType === 'Ch') return 'dropdown';
  if (annot.fieldType === 'Btn') {
    if (annot.radioButton) return 'radio';
    if (annot.checkBox) return 'checkbox';
  }
  return null;
}

function normalizeOptions(raw: RawPdfAnnotation['options']): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      out.push(item);
    } else if (item && typeof item === 'object') {
      const val = item.exportValue ?? item.displayValue;
      if (typeof val === 'string') out.push(val);
    }
  }
  return out;
}

/**
 * Renders interactive HTML inputs directly over PDF AcroForm widget annotations,
 * synced bidirectionally with `useDocumentEditsStore.formValues` and `pagegrid_db`.
 */
export function FormLayer({
  docHandle,
  pageIndex,
  width,
  height,
  rotation,
}: FormLayerProps) {
  const [fields, setFields] = useState<Array<FormFieldDescriptor & { radioValue?: string }>>([]);
  const formValues = useDocumentEditsStore((s) => s.formValues);
  const setFormValue = useDocumentEditsStore((s) => s.setFormValue);

  useEffect(() => {
    let disposed = false;

    const loadFields = async (): Promise<void> => {
      try {
        const page = await docHandle.getPage(pageIndex + 1);
        if (disposed || docHandle.isDestroyed()) return;

        const annotations = (await page.getAnnotations({
          intent: 'display',
        })) as RawPdfAnnotation[];
        if (disposed || docHandle.isDestroyed()) return;

        const view = docHandle.getViewport(page, 1, rotation);
        const viewW = Math.max(1, view.width);
        const viewH = Math.max(1, view.height);

        const extracted: Array<FormFieldDescriptor & { radioValue?: string }> = [];
        for (const annot of annotations) {
          const kind = classifyFieldKind(annot);
          if (!kind || !annot.fieldName || !Array.isArray(annot.rect) || annot.rect.length < 4) {
            continue;
          }

          const mapped = view.convertToViewportRectangle(annot.rect);
          const x1 = Math.min(mapped[0] ?? 0, mapped[2] ?? 0);
          const x2 = Math.max(mapped[0] ?? 0, mapped[2] ?? 0);
          const y1 = Math.min(mapped[1] ?? 0, mapped[3] ?? 0);
          const y2 = Math.max(mapped[1] ?? 0, mapped[3] ?? 0);

          const w = Math.max(8, x2 - x1);
          const h = Math.max(8, y2 - y1);

          extracted.push({
            name: annot.fieldName,
            kind,
            pageIndex,
            rect: {
              x: Math.min(Math.max(x1 / viewW, 0), 1),
              y: Math.min(Math.max(y1 / viewH, 0), 1),
              width: Math.min(Math.max(w / viewW, 0), 1),
              height: Math.min(Math.max(h / viewH, 0), 1),
            },
            options: normalizeOptions(annot.options),
            readOnly: Boolean(annot.readOnly),
            multiline: Boolean(annot.multiLine),
            radioValue: annot.buttonValue,
          });
        }

        if (!disposed) {
          setFields(extracted);
        }
      } catch (err: unknown) {
        if (!disposed && !isRenderingCancelledException(err)) {
          setFields([]);
        }
      }
    };

    void loadFields();
    return () => {
      disposed = true;
    };
  }, [docHandle, pageIndex, rotation]);

  if (fields.length === 0) {
    return null;
  }

  return (
    <div
      data-form-layer={pageIndex}
      className="pointer-events-none absolute inset-0 z-[5]"
      aria-label={`Interactive form fields on page ${pageIndex + 1}`}
    >
      {fields.map((field, index) => {
        const left = field.rect.x * width;
        const top = field.rect.y * height;
        const fw = Math.max(14, field.rect.width * width);
        const fh = Math.max(14, field.rect.height * height);
        const currentValue = formValues[field.name];

        if (field.kind === 'checkbox') {
          const checked = currentValue === true || currentValue === 'Yes' || currentValue === 'true';
          return (
            <input
              key={`${field.name}-${index}`}
              type="checkbox"
              checked={checked}
              disabled={field.readOnly}
              aria-label={field.name}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setFormValue(field.name, e.target.checked)}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${Math.min(fw, 24)}px`,
                height: `${Math.min(fh, 24)}px`,
              }}
              className="pointer-events-auto absolute cursor-pointer accent-pg-accent"
            />
          );
        }

        if (field.kind === 'radio') {
          const val = field.radioValue ?? 'On';
          const checked = currentValue === val;
          return (
            <input
              key={`${field.name}-${val}-${index}`}
              type="radio"
              name={field.name}
              value={val}
              checked={checked}
              disabled={field.readOnly}
              aria-label={`${field.name} ${val}`}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={() => setFormValue(field.name, val)}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${Math.min(fw, 22)}px`,
                height: `${Math.min(fh, 22)}px`,
              }}
              className="pointer-events-auto absolute cursor-pointer accent-pg-accent"
            />
          );
        }

        if (field.kind === 'dropdown') {
          return (
            <select
              key={`${field.name}-${index}`}
              value={typeof currentValue === 'string' ? currentValue : ''}
              disabled={field.readOnly}
              aria-label={field.name}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setFormValue(field.name, e.target.value)}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${fw}px`,
                height: `${fh}px`,
              }}
              className="pointer-events-auto absolute rounded border border-pg-focus/60 bg-white/90 px-1 text-[11px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pg-focus"
            >
              <option value="">Select…</option>
              {(field.options ?? []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          );
        }

        if (field.multiline) {
          return (
            <textarea
              key={`${field.name}-${index}`}
              value={typeof currentValue === 'string' ? currentValue : ''}
              disabled={field.readOnly}
              aria-label={field.name}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setFormValue(field.name, e.target.value)}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${fw}px`,
                height: `${fh}px`,
              }}
              className="pointer-events-auto absolute resize-none rounded border border-pg-focus/55 bg-white/85 px-1.5 py-0.5 text-[11px] leading-snug text-slate-900 focus:outline-none focus:ring-2 focus:ring-pg-focus"
            />
          );
        }

        return (
          <input
            key={`${field.name}-${index}`}
            type="text"
            value={typeof currentValue === 'string' ? currentValue : ''}
            disabled={field.readOnly}
            aria-label={field.name}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setFormValue(field.name, e.target.value)}
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${fw}px`,
              height: `${fh}px`,
            }}
            className="pointer-events-auto absolute rounded border border-pg-focus/55 bg-white/85 px-1.5 text-[11px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pg-focus"
          />
        );
      })}
    </div>
  );
}
