import type { AnnotationType, NormalizedRect } from './annotations';

export type LeftDrawerTab = 'thumbnails' | 'outline' | 'bookmarks' | null;

export interface BookmarkRecord {
  id: string;
  docId: string;
  /** 0-based page index */
  pageIndex: number;
  label: string;
  createdAt: number;
}

export interface OutlineNode {
  id: string;
  title: string;
  /** 0-based page index, or null when the destination is external or malformed */
  pageIndex: number | null;
  destLabel: string;
  items: OutlineNode[];
}

export interface SearchMatch {
  id: string;
  /** 0-based page index */
  pageIndex: number;
  snippet: string;
  /** Temporary normalized [0..1] highlight rects in canonical unrotated page space */
  rects: NormalizedRect[];
  /** Global 0-based index in the full search results list */
  matchIndex: number;
  /** Character offset inside the page's normalized searchable text */
  startOffset: number;
  /** Character end offset inside the page's normalized searchable text */
  endOffset: number;
}

export interface SearchQueryOptions {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface AnnotationFilter {
  color?: string;
  type?: AnnotationType | 'all';
  pageIndex?: number | 'all';
  query?: string;
}

export type AnnotationSortMode = 'page' | 'recent';
