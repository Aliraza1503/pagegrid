import { describe, expect, it } from 'vitest';
import {
  buildMatchSnippet,
  buildSearchRegex,
  escapeRegExp,
  findMatchesInText,
  normalizeSearchableText,
} from '../searchMatch';

describe('searchMatch utilities', () => {
  it('escapes regex metacharacters cleanly', () => {
    expect(escapeRegExp('C++ (v2.0) [test]?*')).toBe('C\\+\\+ \\(v2\\.0\\) \\[test\\]\\?\\*');
  });

  it('normalizes whitespace and builds bounded context snippets', () => {
    expect(normalizeSearchableText('  hello   \n  world\t\tpagegrid  ')).toBe(
      'hello world pagegrid',
    );

    const text = 'Alpha beta gamma delta epsilon zeta eta theta PageGrid iota kappa lambda mu';
    const idx = text.indexOf('PageGrid');
    const snippet = buildMatchSnippet(text, idx, idx + 8, 12);
    expect(snippet).toContain('PageGrid');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
  });

  it('returns null regex for empty or whitespace-only queries', () => {
    expect(buildSearchRegex({ query: '', caseSensitive: false, wholeWord: false })).toBeNull();
    expect(buildSearchRegex({ query: '   ', caseSensitive: true, wholeWord: true })).toBeNull();
  });

  it('finds case-insensitive matches by default and respects case sensitivity', () => {
    const sample = 'PageGrid reads PDFs. pagegrid highlights cleanly. PAGEGRID persists locally.';

    const insensitive = findMatchesInText(sample, {
      query: 'pagegrid',
      caseSensitive: false,
      wholeWord: false,
    });
    expect(insensitive).toHaveLength(3);

    const sensitive = findMatchesInText(sample, {
      query: 'PageGrid',
      caseSensitive: true,
      wholeWord: false,
    });
    expect(sensitive).toHaveLength(1);
    expect(sensitive[0]?.start).toBe(0);
    expect(sensitive[0]?.end).toBe(8);
  });

  it('enforces whole-word boundaries including symbol terms', () => {
    const sample = 'Use art, article, smart, and C++ or C++20 safely.';

    const wholeArt = findMatchesInText(sample, {
      query: 'art',
      caseSensitive: false,
      wholeWord: true,
    });
    expect(wholeArt).toHaveLength(1);
    expect(sample.slice(wholeArt[0]?.start, wholeArt[0]?.end)).toBe('art');

    const literalCpp = findMatchesInText(sample, {
      query: 'C++',
      caseSensitive: true,
      wholeWord: false,
    });
    expect(literalCpp).toHaveLength(2);
  });
});
