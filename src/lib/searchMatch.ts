import type { SearchQueryOptions } from '../types/navigation';

export interface RawPageMatch {
  start: number;
  end: number;
  snippet: string;
}

const SNIPPET_CONTEXT_CHARS = 38;
const MAX_MATCHES_PER_PAGE = 250;

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeSearchableText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Builds a global RegExp for literal text search supporting case sensitivity
 * and safe whole-word matching (even for terms containing symbols like `C++` or `foo-bar`).
 */
export function buildSearchRegex(options: SearchQueryOptions): RegExp | null {
  const query = options.query.trim();
  if (!query) return null;

  const escaped = escapeRegExp(query);
  const flags = options.caseSensitive ? 'g' : 'gi';

  if (!options.wholeWord) {
    return new RegExp(escaped, flags);
  }

  const startsWithWord = /[A-Za-z0-9_]/.test(query.charAt(0));
  const endsWithWord = /[A-Za-z0-9_]/.test(query.charAt(query.length - 1));
  const prefix = startsWithWord ? '(?<![A-Za-z0-9_])' : '';
  const suffix = endsWithWord ? '(?![A-Za-z0-9_])' : '';

  return new RegExp(`${prefix}${escaped}${suffix}`, flags);
}

/**
 * Extracts a compact readable snippet centered on `[start, end]`.
 */
export function buildMatchSnippet(
  text: string,
  start: number,
  end: number,
  contextChars: number = SNIPPET_CONTEXT_CHARS,
): string {
  const safeStart = Math.max(0, start - contextChars);
  const safeEnd = Math.min(text.length, end + contextChars);
  const prefix = safeStart > 0 ? '…' : '';
  const suffix = safeEnd < text.length ? '…' : '';
  const slice = text.slice(safeStart, safeEnd).replace(/\s+/g, ' ').trim();
  return `${prefix}${slice}${suffix}`;
}

/**
 * Runs literal text search over a single page string, capping pathological
 * queries cleanly so results stay responsive on huge PDFs.
 */
export function findMatchesInText(
  text: string,
  options: SearchQueryOptions,
): RawPageMatch[] {
  const regex = buildSearchRegex(options);
  if (!regex || !text) return [];

  const matches: RawPageMatch[] = [];
  let execMatch: RegExpExecArray | null = regex.exec(text);

  while (execMatch !== null) {
    const start = execMatch.index;
    const matchedStr = execMatch[0];
    const end = start + matchedStr.length;

    if (matchedStr.length === 0) {
      regex.lastIndex += 1;
    } else {
      matches.push({
        start,
        end,
        snippet: buildMatchSnippet(text, start, end),
      });
      if (matches.length >= MAX_MATCHES_PER_PAGE) break;
    }

    execMatch = regex.exec(text);
  }

  return matches;
}
