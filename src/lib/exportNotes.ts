import type { AnnotationRecord } from '../types/annotations';

export interface ExportNotesOptions {
  filterSummary?: string;
  exportedAt?: number;
}

const TYPE_LABELS: Record<AnnotationRecord['type'], string> = {
  highlight: 'Highlight',
  underline: 'Underline',
  strikethrough: 'Strikethrough',
  straight_line: 'Straight Line',
  note: 'Sticky Note',
};

const LINE_KIND_LABELS: Record<'rule' | 'callout' | 'margin_bar', string> = {
  rule: 'Rule',
  callout: 'Callout',
  margin_bar: 'Margin Bar',
};

function computeLineAngleLabel(record: AnnotationRecord): string {
  if (!record.line) return '';
  const dx = record.line.end.x - record.line.start.x;
  const dy = record.line.end.y - record.line.start.y;
  const deg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 180);
  return `${deg === 180 ? 0 : deg}°`;
}

function groupByPage(records: readonly AnnotationRecord[]): Map<number, AnnotationRecord[]> {
  const sorted = [...records].sort((a, b) => {
    if (a.pageIndex !== b.pageIndex) return a.pageIndex - b.pageIndex;
    const ay = a.rects[0]?.y ?? a.line?.start.y ?? a.pin?.y ?? 0;
    const by = b.rects[0]?.y ?? b.line?.start.y ?? b.pin?.y ?? 0;
    if (Math.abs(ay - by) > 0.002) return ay - by;
    return a.createdAt - b.createdAt;
  });

  const groups = new Map<number, AnnotationRecord[]>();
  for (const rec of sorted) {
    const bucket = groups.get(rec.pageIndex);
    if (bucket) {
      bucket.push(rec);
    } else {
      groups.set(rec.pageIndex, [rec]);
    }
  }
  return groups;
}

/**
 * Formats annotations into clean Markdown grouped by page with quoted passages,
 * straight-line metadata markers, and inline notes.
 */
export function formatAnnotationsAsMarkdown(
  docName: string,
  annotations: readonly AnnotationRecord[],
  options: ExportNotesOptions = {},
): string {
  const timestamp = new Date(options.exportedAt ?? Date.now()).toISOString().slice(0, 10);
  const lines: string[] = [
    `# ${docName} — Study Notes`,
    '',
    `- **Exported:** ${timestamp}`,
    `- **Annotations:** ${annotations.length}`,
  ];

  if (options.filterSummary) {
    lines.push(`- **Filter:** ${options.filterSummary}`);
  }

  lines.push('');

  if (annotations.length === 0) {
    lines.push('_No annotations match the selected scope._');
    return lines.join('\n');
  }

  const grouped = groupByPage(annotations);
  for (const [pageIndex, pageRecords] of grouped.entries()) {
    lines.push(`## Page ${pageIndex + 1}`);
    lines.push('');

    for (const rec of pageRecords) {
      const label = TYPE_LABELS[rec.type];

      if (rec.type === 'highlight') {
        if (rec.quoteText) {
          lines.push(`> ${rec.quoteText}`);
        } else {
          lines.push(`> _[${label}]_`);
        }
        lines.push(`- **${label}** \`${rec.color}\`${rec.comment ? ` — ${rec.comment}` : ''}`);
      } else if (rec.type === 'underline') {
        if (rec.quoteText) {
          lines.push(`> _${rec.quoteText}_`);
        }
        lines.push(`- **${label}** \`${rec.color}\`${rec.comment ? ` — ${rec.comment}` : ''}`);
      } else if (rec.type === 'strikethrough') {
        if (rec.quoteText) {
          lines.push(`> ~~${rec.quoteText}~~`);
        }
        lines.push(`- **${label}** \`${rec.color}\`${rec.comment ? ` — ${rec.comment}` : ''}`);
      } else if (rec.type === 'straight_line') {
        const kindLabel = rec.line ? LINE_KIND_LABELS[rec.line.kind] : 'Rule';
        const angleLabel = computeLineAngleLabel(rec);
        lines.push(
          `- **${label}** (${kindLabel}${angleLabel ? `, ${angleLabel}` : ''}) \`${rec.color}\`${
            rec.comment ? ` — ${rec.comment}` : ''
          }`,
        );
      } else {
        lines.push(
          `- **${label}** \`${rec.color}\`${
            rec.comment ? `: ${rec.comment}` : ': _(empty note)_'
          }`,
        );
      }

      lines.push('');
    }
  }

  return lines.join('\n').trimEnd();
}

export function formatAnnotationsAsJson(
  docName: string,
  annotations: readonly AnnotationRecord[],
  options: ExportNotesOptions = {},
): string {
  const payload = {
    document: docName,
    exportedAt: new Date(options.exportedAt ?? Date.now()).toISOString(),
    filter: options.filterSummary ?? 'Full document',
    count: annotations.length,
    annotations: [...annotations].sort((a, b) =>
      a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex : a.createdAt - b.createdAt,
    ),
  };
  return JSON.stringify(payload, null, 2);
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below.
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
