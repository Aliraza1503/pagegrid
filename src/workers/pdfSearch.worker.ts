import { findMatchesInText } from '../lib/searchMatch';

export type SearchWorkerIncoming =
  | {
      type: 'RESET';
      docId: string;
    }
  | {
      type: 'INDEX_BATCH';
      docId: string;
      pages: Array<{ pageIndex: number; text: string }>;
    }
  | {
      type: 'SEARCH';
      requestId: number;
      docId: string;
      query: string;
      caseSensitive: boolean;
      wholeWord: boolean;
    }
  | {
      type: 'CANCEL';
      requestId?: number;
    };

export interface WorkerSearchHit {
  pageIndex: number;
  startOffset: number;
  endOffset: number;
  snippet: string;
}

export type SearchWorkerOutgoing = {
  type: 'SEARCH_RESULT';
  requestId: number;
  docId: string;
  hits: WorkerSearchHit[];
  pageCounts: Record<number, number>;
  totalMatches: number;
};

let currentDocId = '';
let latestRequestId = 0;
const pageTextMap = new Map<number, string>();

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<SearchWorkerIncoming>) => void) | null;
  postMessage: (message: SearchWorkerOutgoing) => void;
};

workerScope.onmessage = (event: MessageEvent<SearchWorkerIncoming>) => {
  const msg = event.data;

  switch (msg.type) {
    case 'RESET':
      currentDocId = msg.docId;
      latestRequestId += 1;
      pageTextMap.clear();
      break;

    case 'INDEX_BATCH':
      if (msg.docId !== currentDocId) return;
      for (const page of msg.pages) {
        pageTextMap.set(page.pageIndex, page.text);
      }
      break;

    case 'CANCEL':
      latestRequestId += 1;
      break;

    case 'SEARCH': {
      if (msg.docId !== currentDocId) return;
      latestRequestId = msg.requestId;

      const trimmed = msg.query.trim();
      if (!trimmed) {
        workerScope.postMessage({
          type: 'SEARCH_RESULT',
          requestId: msg.requestId,
          docId: msg.docId,
          hits: [],
          pageCounts: {},
          totalMatches: 0,
        });
        return;
      }

      const sortedPages = Array.from(pageTextMap.keys()).sort((a, b) => a - b);
      const hits: WorkerSearchHit[] = [];
      const pageCounts: Record<number, number> = {};

      for (const pageIndex of sortedPages) {
        if (latestRequestId !== msg.requestId) return;

        const text = pageTextMap.get(pageIndex);
        if (!text) continue;

        const rawMatches = findMatchesInText(text, {
          query: trimmed,
          caseSensitive: msg.caseSensitive,
          wholeWord: msg.wholeWord,
        });

        if (rawMatches.length > 0) {
          pageCounts[pageIndex] = rawMatches.length;
          for (const m of rawMatches) {
            hits.push({
              pageIndex,
              startOffset: m.start,
              endOffset: m.end,
              snippet: m.snippet,
            });
          }
        }
      }

      if (latestRequestId !== msg.requestId) return;

      workerScope.postMessage({
        type: 'SEARCH_RESULT',
        requestId: msg.requestId,
        docId: msg.docId,
        hits,
        pageCounts,
        totalMatches: hits.length,
      });
      break;
    }
  }
};
