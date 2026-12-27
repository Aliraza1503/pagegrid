import { describe, expect, it } from 'vitest';
import {
  formatAnnotationsAsJson,
  formatAnnotationsAsMarkdown,
} from '../exportNotes';
import type { AnnotationRecord } from '../../types/annotations';

const SAMPLE_ANNOTATIONS: AnnotationRecord[] = [
  {
    id: 'a3',
    docId: 'doc_1',
    pageIndex: 4,
    type: 'note',
    rects: [],
    pin: { x: 0.4, y: 0.2 },
    color: '#2CA6C2',
    opacity: 1,
    strokeWidth: 0,
    comment: 'Follow up on appendix formula.',
    createdAt: 3000,
    updatedAt: 3000,
  },
  {
    id: 'a1',
    docId: 'doc_1',
    pageIndex: 1,
    type: 'highlight',
    rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.03 }],
    color: '#FACC15',
    opacity: 0.4,
    strokeWidth: 0,
    quoteText: 'Precision straight-line highlighting improves reading focus.',
    comment: 'Key thesis statement',
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'a2',
    docId: 'doc_1',
    pageIndex: 1,
    type: 'straight_line',
    rects: [],
    line: {
      start: { x: 0.1, y: 0.5 },
      end: { x: 0.6, y: 0.5 },
      kind: 'rule',
    },
    color: '#FF7A1A',
    opacity: 0.9,
    strokeWidth: 2.5,
    comment: 'Section divider',
    createdAt: 2000,
    updatedAt: 2000,
  },
  {
    id: 'a4',
    docId: 'doc_1',
    pageIndex: 1,
    type: 'strikethrough',
    rects: [{ x: 0.1, y: 0.7, width: 0.3, height: 0.02 }],
    color: '#FF5A4F',
    opacity: 0.85,
    strokeWidth: 2,
    quoteText: 'Deprecated clause',
    createdAt: 2500,
    updatedAt: 2500,
  },
];

describe('exportNotes formatters', () => {
  it('groups Markdown output by ascending page number with quotes, lines, and comments', () => {
    const md = formatAnnotationsAsMarkdown('research_paper.pdf', SAMPLE_ANNOTATIONS, {
      filterSummary: 'type=all',
      exportedAt: Date.UTC(2026, 11, 27),
    });

    expect(md).toContain('# research_paper.pdf — Study Notes');
    expect(md).toContain('- **Exported:** 2026-12-27');
    expect(md).toContain('- **Annotations:** 4');
    expect(md).toContain('- **Filter:** type=all');

    const page2Pos = md.indexOf('## Page 2');
    const page5Pos = md.indexOf('## Page 5');
    expect(page2Pos).toBeGreaterThan(-1);
    expect(page5Pos).toBeGreaterThan(page2Pos);

    expect(md).toContain('> Precision straight-line highlighting improves reading focus.');
    expect(md).toContain('Key thesis statement');
    expect(md).toContain('**Straight Line** (Rule, 0°) `#FF7A1A` — Section divider');
    expect(md).toContain('> ~~Deprecated clause~~');
    expect(md).toContain('**Sticky Note** `#2CA6C2`: Follow up on appendix formula.');
  });

  it('handles empty annotation sets cleanly in Markdown', () => {
    const md = formatAnnotationsAsMarkdown('empty.pdf', [], {
      exportedAt: Date.UTC(2026, 11, 27),
    });
    expect(md).toContain('- **Annotations:** 0');
    expect(md).toContain('_No annotations match the selected scope._');
  });

  it('produces valid structured JSON preserving annotation coordinates', () => {
    const json = formatAnnotationsAsJson('research_paper.pdf', SAMPLE_ANNOTATIONS, {
      exportedAt: Date.UTC(2026, 11, 27),
    });
    const parsed = JSON.parse(json) as {
      document: string;
      count: number;
      annotations: AnnotationRecord[];
    };

    expect(parsed.document).toBe('research_paper.pdf');
    expect(parsed.count).toBe(4);
    expect(parsed.annotations[0]?.pageIndex).toBe(1);
    expect(parsed.annotations[parsed.annotations.length - 1]?.pageIndex).toBe(4);
  });
});
