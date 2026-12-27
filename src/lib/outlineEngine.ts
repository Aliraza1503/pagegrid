import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { OutlineNode } from '../types/navigation';

interface RawOutlineItem {
  title?: string;
  dest?: string | readonly unknown[] | null;
  url?: string | null;
  items?: readonly RawOutlineItem[];
}

interface RefLike {
  num: number;
  gen: number;
}

function isRefLike(value: unknown): value is RefLike {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as { num?: unknown; gen?: unknown };
  return typeof record.num === 'number' && typeof record.gen === 'number';
}

async function resolveDestToPageIndex(
  doc: PDFDocumentProxy,
  dest: string | readonly unknown[] | null | undefined,
): Promise<number | null> {
  if (!dest) return null;

  try {
    const resolvedArray =
      typeof dest === 'string'
        ? await doc.getDestination(dest)
        : Array.isArray(dest)
          ? dest
          : null;

    if (!Array.isArray(resolvedArray) || resolvedArray.length === 0) {
      return null;
    }

    const first = resolvedArray[0];
    if (isRefLike(first)) {
      const idx = await doc.getPageIndex(first);
      if (Number.isInteger(idx) && idx >= 0 && idx < doc.numPages) {
        return idx;
      }
      return null;
    }

    if (typeof first === 'number' && Number.isInteger(first)) {
      if (first >= 0 && first < doc.numPages) {
        return first;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function mapOutlineItems(
  doc: PDFDocumentProxy,
  items: readonly RawOutlineItem[],
  prefix: string,
): Promise<OutlineNode[]> {
  const nodes: OutlineNode[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const raw = items[i];
    if (!raw) continue;

    const id = `${prefix}-${i}`;
    const title = (raw.title ?? '').trim() || 'Untitled section';
    const pageIndex = await resolveDestToPageIndex(doc, raw.dest);
    const destLabel =
      pageIndex !== null
        ? `p. ${pageIndex + 1}`
        : raw.url
          ? 'External link'
          : '—';

    const children =
      Array.isArray(raw.items) && raw.items.length > 0
        ? await mapOutlineItems(doc, raw.items, id)
        : [];

    nodes.push({
      id,
      title,
      pageIndex,
      destLabel,
      items: children,
    });
  }

  return nodes;
}

/**
 * Extracts a PDF document's nested Table of Contents (`getOutline()`) and resolves
 * internal destinations to 0-based `pageIndex` values safely.
 */
export async function extractDocumentOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  try {
    const rawOutline = await doc.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) {
      return [];
    }
    return mapOutlineItems(doc, rawOutline as readonly RawOutlineItem[], 'toc');
  } catch {
    return [];
  }
}

/**
 * Returns the deepest outline node ID whose resolved `pageIndex` is `<= currentPageIndex`.
 */
export function findActiveOutlineNodeId(
  nodes: readonly OutlineNode[],
  currentPageIndex: number,
): string | null {
  let bestId: string | null = null;
  let bestPage = -1;

  const visit = (list: readonly OutlineNode[]): void => {
    for (const node of list) {
      if (
        node.pageIndex !== null &&
        node.pageIndex <= currentPageIndex &&
        node.pageIndex >= bestPage
      ) {
        bestPage = node.pageIndex;
        bestId = node.id;
      }
      if (node.items.length > 0) {
        visit(node.items);
      }
    }
  };

  visit(nodes);
  return bestId;
}
