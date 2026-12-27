import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { AnnotationsDrawer } from './components/AnnotationsDrawer';
import { AnnotationToolbar } from './components/AnnotationToolbar';
import { CommandPalette, type CommandPaletteAction } from './components/CommandPalette';
import { DropzoneHome } from './components/DropzoneHome';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportNotesModal } from './components/ExportNotesModal';
import { ExportPdfModal } from './components/ExportPdfModal';
import { LeftSidebar } from './components/LeftSidebar';
import { PageOrganizerModal } from './components/PageOrganizerModal';
import { PasswordModal } from './components/PasswordModal';
import { PdfViewport } from './components/PdfViewport';
import { PwaBanner } from './components/PwaBanner';
import { SearchBar } from './components/SearchBar';
import { SignaturePadModal } from './components/SignaturePadModal';
import { Toolbar } from './components/Toolbar';
import {
  computeDocumentId,
  deleteBookmarkById,
  deleteDocument,
  listBookmarksByDoc,
  listRecentDocuments,
  loadDocument as loadDocumentRecord,
  saveDocument,
  upsertBookmark,
} from './db/database';
import { classifyStorageError, validatePdfBytes } from './lib/fileGuards';
import { registerNativeBackButton, syncNativeStatusBar } from './lib/nativeBridge';
import { extractDocumentOutline } from './lib/outlineEngine';
import {
  classifyPasswordError,
  classifyPdfLoadError,
  loadPdfDocument,
  type PdfDocumentHandle,
} from './lib/pdfEngine';
import { PdfSearchEngine, projectPageSearchRects } from './lib/searchEngine';
import { useAnnotationStore } from './store/useAnnotationStore';
import { useDocumentEditsStore } from './store/useDocumentEditsStore';
import { useReaderStore } from './store/useReaderStore';
import type { BookmarkRecord, OutlineNode } from './types/navigation';
import type { DocumentRecord, DocumentSummary } from './types/pdf';

interface PendingOpenSource {
  id: string;
  name: string;
  size: number;
  bytes: Uint8Array;
  blob: Blob;
  existingRecord?: DocumentRecord;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function PageGridApp() {
  const activeDocId = useReaderStore((s) => s.activeDocId);
  const docMeta = useReaderStore((s) => s.docMeta);
  const currentPage = useReaderStore((s) => s.currentPage);
  const theme = useReaderStore((s) => s.theme);
  const darkCanvasFilter = useReaderStore((s) => s.darkCanvasFilter);
  const isLoading = useReaderStore((s) => s.isLoading);
  const loadingProgress = useReaderStore((s) => s.loadingProgress);
  const error = useReaderStore((s) => s.error);
  const passwordRequired = useReaderStore((s) => s.passwordRequired);
  const passwordError = useReaderStore((s) => s.passwordError);
  const pendingFileName = useReaderStore((s) => s.pendingFileName);
  const searchOpen = useReaderStore((s) => s.searchOpen);
  const searchQuery = useReaderStore((s) => s.searchQuery);
  const searchCaseSensitive = useReaderStore((s) => s.searchCaseSensitive);
  const searchWholeWord = useReaderStore((s) => s.searchWholeWord);
  const searchMatches = useReaderStore((s) => s.searchMatches);
  const activeMatchIndex = useReaderStore((s) => s.activeMatchIndex);
  const annotationFilter = useReaderStore((s) => s.annotationFilter);

  const annotationsById = useAnnotationStore((s) => s.annotationsById);
  const activePlacementSignature = useDocumentEditsStore((s) => s.activePlacementSignature);
  const setActivePlacementSignature = useDocumentEditsStore((s) => s.setActivePlacementSignature);

  const setTheme = useReaderStore((s) => s.setTheme);
  const setDarkCanvasFilter = useReaderStore((s) => s.setDarkCanvasFilter);
  const startLoading = useReaderStore((s) => s.startLoading);
  const setLoadingProgress = useReaderStore((s) => s.setLoadingProgress);
  const setDocumentLoaded = useReaderStore((s) => s.setDocumentLoaded);
  const setError = useReaderStore((s) => s.setError);
  const setPasswordPrompt = useReaderStore((s) => s.setPasswordPrompt);
  const resetSession = useReaderStore((s) => s.resetSession);

  const [docHandle, setDocHandle] = useState<PdfDocumentHandle | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentSummary[]>([]);
  const [isLoadingRecents, setIsLoadingRecents] = useState(true);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [isLoadingOutline, setIsLoadingOutline] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportPdfModalOpen, setExportPdfModalOpen] = useState(false);
  const [organizerModalOpen, setOrganizerModalOpen] = useState(false);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [activeSourceBytes, setActiveSourceBytes] = useState<Uint8Array | null>(null);

  const docHandleRef = useRef<PdfDocumentHandle | null>(null);
  const pendingSourceRef = useRef<PendingOpenSource | null>(null);
  const flushReadingStateRef = useRef<(() => Promise<void>) | null>(null);
  const searchEngineRef = useRef<PdfSearchEngine | null>(null);
  const projectedPagesRef = useRef<Map<number, string>>(new Map());

  // Sync theme and dark canvas comfort filter attributes on documentElement + native status bar.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-canvas-filter', darkCanvasFilter);
    void syncNativeStatusBar(theme);
  }, [theme, darkCanvasFilter]);

  // Hydrate Stage 2 annotations + Stage 3 bookmarks + Stage 4 edits/signatures from `pagegrid_db`.
  useEffect(() => {
    const annotationStore = useAnnotationStore.getState();
    const editsStore = useDocumentEditsStore.getState();
    let cancelled = false;

    void editsStore.loadSignaturesLibrary();

    if (activeDocId) {
      void annotationStore.loadForDocument(activeDocId);
      const count = useReaderStore.getState().pageCount || 1;
      void editsStore.loadEditsForDoc(activeDocId, count);
      void listBookmarksByDoc(activeDocId)
        .then((items) => {
          if (!cancelled) setBookmarks(items);
        })
        .catch((err: unknown) => {
          console.error('[PageGrid] Failed to load bookmarks', err);
        });
    } else {
      annotationStore.clearDocument();
      editsStore.clearEdits();
      setBookmarks([]);
    }

    return () => {
      cancelled = true;
    };
  }, [activeDocId]);

  // Warn before closing tab when exported PDF edits haven't been saved yet.
  useEffect(() => {
    const handleUnload = (event: BeforeUnloadEvent): void => {
      if (!useReaderStore.getState().hasUnsavedEdits) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, []);

  // Extract document outline (TOC) & create/dispose Web Worker search engine per active docHandle.
  useEffect(() => {
    let cancelled = false;
    projectedPagesRef.current.clear();

    if (searchEngineRef.current) {
      searchEngineRef.current.dispose();
      searchEngineRef.current = null;
    }

    if (!activeDocId || !docHandle) {
      setOutline([]);
      setIsLoadingOutline(false);
      return undefined;
    }

    setIsLoadingOutline(true);
    void extractDocumentOutline(docHandle.doc)
      .then((nodes) => {
        if (!cancelled) setOutline(nodes);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingOutline(false);
      });

    const engine = new PdfSearchEngine(activeDocId, docHandle);
    engine.setCallbacks({
      onProgress: (ratio) => {
        if (!cancelled) {
          useReaderStore.getState().setSearchIndexProgress(ratio);
        }
      },
      onLiveResults: (payload) => {
        if (!cancelled) {
          projectedPagesRef.current.clear();
          useReaderStore.getState().setSearchResults(payload.matches, payload.pageCounts);
        }
      },
    });
    searchEngineRef.current = engine;

    return () => {
      cancelled = true;
      engine.dispose();
      if (searchEngineRef.current === engine) {
        searchEngineRef.current = null;
      }
    };
  }, [activeDocId, docHandle]);

  // Debounced (200ms) worker-offloaded search whenever query or search options change.
  useEffect(() => {
    const engine = searchEngineRef.current;
    const reader = useReaderStore.getState();

    if (!searchOpen || !engine) return undefined;

    const trimmed = searchQuery.trim();
    if (!trimmed) {
      engine.cancel();
      projectedPagesRef.current.clear();
      reader.setSearchResults([], {});
      return undefined;
    }

    reader.setIsSearching(true);
    const timer = window.setTimeout(() => {
      void engine
        .search({
          query: trimmed,
          caseSensitive: searchCaseSensitive,
          wholeWord: searchWholeWord,
        })
        .then((payload) => {
          projectedPagesRef.current.clear();
          const st = useReaderStore.getState();
          st.setSearchResults(payload.matches, payload.pageCounts);
          const first = payload.matches[0];
          if (first) {
            st.goToPage(first.pageIndex + 1);
          }
        });
    }, 200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, searchCaseSensitive, searchWholeWord]);

  // Project temporary normalized [0..1] highlight rects for active match + nearby visible pages.
  useEffect(() => {
    if (!searchOpen || !docHandle || searchMatches.length === 0) return undefined;

    let cancelled = false;
    const targetPages = new Set<number>();
    const activeMatch =
      activeMatchIndex >= 0 && activeMatchIndex < searchMatches.length
        ? searchMatches[activeMatchIndex]
        : undefined;
    if (activeMatch) {
      targetPages.add(activeMatch.pageIndex);
    }

    const curIdx = Math.max(0, currentPage - 1);
    targetPages.add(curIdx);
    if (curIdx > 0) targetPages.add(curIdx - 1);
    if (curIdx + 1 < docHandle.pageCount) targetPages.add(curIdx + 1);

    const queryKey = `${searchQuery}|${searchCaseSensitive ? 1 : 0}|${searchWholeWord ? 1 : 0}`;

    for (const pIdx of targetPages) {
      const pageMatches = searchMatches.filter((m) => m.pageIndex === pIdx && m.rects.length === 0);
      if (pageMatches.length === 0) continue;

      const cacheToken = `${queryKey}|${pageMatches.length}`;
      if (projectedPagesRef.current.get(pIdx) === cacheToken) continue;
      projectedPagesRef.current.set(pIdx, cacheToken);

      void projectPageSearchRects(docHandle, pIdx, pageMatches).then((rectMap) => {
        if (!cancelled) {
          useReaderStore.getState().mergeSearchMatchRects(pIdx, rectMap);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [
    searchOpen,
    docHandle,
    searchMatches,
    activeMatchIndex,
    currentPage,
    searchQuery,
    searchCaseSensitive,
    searchWholeWord,
  ]);

  const handleAddBookmark = useCallback(
    (pageIndex: number, label: string): void => {
      if (!activeDocId) return;
      const record: BookmarkRecord = {
        id: `bm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        docId: activeDocId,
        pageIndex,
        label,
        createdAt: Date.now(),
      };
      setBookmarks((prev) =>
        [...prev, record].sort((a, b) =>
          a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex : a.createdAt - b.createdAt,
        ),
      );
      void upsertBookmark(record).catch((err: unknown) => {
        console.error('[PageGrid] Failed to save bookmark', err);
      });
    },
    [activeDocId],
  );

  const handleRenameBookmark = useCallback((id: string, label: string): void => {
    setBookmarks((prev) => {
      const next = prev.map((b) => (b.id === id ? { ...b, label } : b));
      const updated = next.find((b) => b.id === id);
      if (updated) {
        void upsertBookmark(updated).catch((err: unknown) => {
          console.error('[PageGrid] Failed to rename bookmark', err);
        });
      }
      return next;
    });
  }, []);

  const handleDeleteBookmark = useCallback((id: string): void => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    void deleteBookmarkById(id).catch((err: unknown) => {
      console.error('[PageGrid] Failed to delete bookmark', err);
    });
  }, []);

  const handleCloseSearch = useCallback((): void => {
    searchEngineRef.current?.cancel();
    projectedPagesRef.current.clear();
    useReaderStore.getState().setSearchOpen(false);
  }, []);

  const refreshRecents = useCallback(async (): Promise<void> => {
    try {
      const items = await listRecentDocuments();
      setRecentDocs(items);
    } catch (err: unknown) {
      console.error('[PageGrid] Failed to read recent documents', err);
    } finally {
      setIsLoadingRecents(false);
    }
  }, []);

  useEffect(() => {
    void refreshRecents();
  }, [refreshRecents]);

  const disposeActiveHandle = useCallback(async (): Promise<void> => {
    const previous = docHandleRef.current;
    docHandleRef.current = null;
    setDocHandle(null);
    if (previous) {
      await previous.destroy();
    }
  }, []);

  useEffect(() => {
    return () => {
      const current = docHandleRef.current;
      docHandleRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, []);

  const openFromSource = useCallback(
    async (source: PendingOpenSource, password?: string): Promise<void> => {
      const isPasswordRetry = password !== undefined;
      if (isPasswordRetry) {
        setIsUnlocking(true);
      } else {
        startLoading(source.name);
      }

      try {
        const handle = await loadPdfDocument(source.bytes, {
          password,
          onProgress: (ratio) => setLoadingProgress(ratio),
        });

        await disposeActiveHandle();
        docHandleRef.current = handle;
        setDocHandle(handle);
        setActiveSourceBytes(source.bytes.slice());

        const now = Date.now();
        const existing = source.existingRecord;
        const currentTheme = useReaderStore.getState().theme;

        const record: DocumentRecord = {
          id: source.id,
          name: source.name,
          size: source.size,
          pageCount: handle.pageCount,
          blob: source.blob,
          lastPage: existing ? Math.min(Math.max(1, existing.lastPage), handle.pageCount) : 1,
          scrollRatio: existing ? existing.scrollRatio : 0,
          zoomMode: existing ? existing.zoomMode : 'fit-width',
          zoomLevel: existing ? existing.zoomLevel : 1.0,
          rotation: existing ? existing.rotation : 0,
          theme: existing ? existing.theme : currentTheme,
          layoutMode: existing ? existing.layoutMode : 'continuous',
          updatedAt: now,
        };

        // Persist PDF bytes + metadata so reload restores immediately from recents.
        // If IndexedDB quota is exceeded or blocked, warn gracefully while keeping reading active.
        try {
          await saveDocument(record);
          setStorageWarning(null);
          void refreshRecents();
        } catch (storageErr: unknown) {
          setStorageWarning(classifyStorageError(storageErr));
        }

        pendingSourceRef.current = null;
        setDocumentLoaded(
          {
            id: record.id,
            name: record.name,
            size: record.size,
            pageCount: record.pageCount,
            updatedAt: record.updatedAt,
          },
          {
            lastPage: record.lastPage,
            scrollRatio: record.scrollRatio,
            zoomMode: record.zoomMode,
            zoomLevel: record.zoomLevel,
            rotation: record.rotation,
            theme: record.theme,
            layoutMode: record.layoutMode,
          },
        );
      } catch (err: unknown) {
        const passwordReason = classifyPasswordError(err);
        if (passwordReason) {
          pendingSourceRef.current = source;
          setPasswordPrompt(true, passwordReason, source.name);
          return;
        }

        pendingSourceRef.current = null;
        setError(classifyPdfLoadError(err));
      } finally {
        setIsUnlocking(false);
      }
    },
    [
      disposeActiveHandle,
      refreshRecents,
      setDocumentLoaded,
      setError,
      setLoadingProgress,
      setPasswordPrompt,
      startLoading,
    ],
  );

  const handleFileSelected = useCallback(
    async (file: File): Promise<void> => {
      startLoading(file.name);
      try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        const bytesCheck = validatePdfBytes(bytes, file.name);
        if (!bytesCheck.ok) {
          pendingSourceRef.current = null;
          setError(bytesCheck.error ?? 'Invalid PDF file.');
          return;
        }
        const id = await computeDocumentId(file, bytes);
        const existingRecord = await loadDocumentRecord(id);
        const blob = new Blob([bytes], { type: 'application/pdf' });

        await openFromSource({
          id,
          name: file.name,
          size: file.size,
          bytes,
          blob,
          existingRecord,
        });
      } catch (err: unknown) {
        pendingSourceRef.current = null;
        setError(classifyPdfLoadError(err));
      }
    },
    [openFromSource, setError, startLoading],
  );

  const handleOpenRecent = useCallback(
    async (id: string): Promise<void> => {
      startLoading();
      try {
        const record = await loadDocumentRecord(id);
        if (!record) {
          setError('This document is no longer available in local storage.');
          void refreshRecents();
          return;
        }
        const arrayBuffer = await record.blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);

        await openFromSource({
          id: record.id,
          name: record.name,
          size: record.size,
          bytes,
          blob: record.blob,
          existingRecord: record,
        });
      } catch (err: unknown) {
        pendingSourceRef.current = null;
        setError(classifyPdfLoadError(err));
      }
    },
    [openFromSource, refreshRecents, setError, startLoading],
  );

  const handleDeleteRecent = useCallback(
    async (id: string): Promise<void> => {
      try {
        await deleteDocument(id);
        setRecentDocs((prev) => prev.filter((doc) => doc.id !== id));
      } catch (err: unknown) {
        console.error('[PageGrid] Failed to delete recent document', err);
      }
    },
    [],
  );

  const handlePasswordSubmit = useCallback(
    (password: string): void => {
      const source = pendingSourceRef.current;
      if (!source) {
        setPasswordPrompt(false);
        return;
      }
      void openFromSource(source, password);
    },
    [openFromSource, setPasswordPrompt],
  );

  const handlePasswordCancel = useCallback((): void => {
    pendingSourceRef.current = null;
    setPasswordPrompt(false);
  }, [setPasswordPrompt]);

  const handleGoHome = useCallback((): void => {
    if (
      useReaderStore.getState().hasUnsavedEdits &&
      !window.confirm(
        'You have edits not yet exported to a PDF file (they remain saved locally in pagegrid_db). Return to library?',
      )
    ) {
      return;
    }

    void (async () => {
      await flushReadingStateRef.current?.();
      searchEngineRef.current?.dispose();
      searchEngineRef.current = null;
      projectedPagesRef.current.clear();
      setExportModalOpen(false);
      setExportPdfModalOpen(false);
      setOrganizerModalOpen(false);
      setSignatureModalOpen(false);
      setCommandPaletteOpen(false);
      setActiveSourceBytes(null);
      pendingSourceRef.current = null;
      resetSession();
      await disposeActiveHandle();
      await refreshRecents();
    })();
  }, [disposeActiveHandle, refreshRecents, resetSession]);

  // Global Command Palette shortcut (`Ctrl/Cmd+K`) active on both Home and Reader views.
  useEffect(() => {
    const handlePaletteKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handlePaletteKey);
    return () => window.removeEventListener('keydown', handlePaletteKey);
  }, []);

  // Android hardware back button handling via Capacitor App plugin.
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void registerNativeBackButton(() => {
      if (commandPaletteOpen) {
        setCommandPaletteOpen(false);
        return true;
      }
      if (exportPdfModalOpen) {
        setExportPdfModalOpen(false);
        return true;
      }
      if (exportModalOpen) {
        setExportModalOpen(false);
        return true;
      }
      if (organizerModalOpen) {
        setOrganizerModalOpen(false);
        return true;
      }
      if (signatureModalOpen) {
        setSignatureModalOpen(false);
        return true;
      }
      const reader = useReaderStore.getState();
      if (reader.searchOpen) {
        handleCloseSearch();
        return true;
      }
      if (reader.rightDrawerOpen) {
        reader.setRightDrawerOpen(false);
        return true;
      }
      if (reader.leftDrawerTab !== null) {
        reader.setLeftDrawerTab(null);
        return true;
      }
      if (reader.activeDocId) {
        handleGoHome();
        return true;
      }
      return false;
    }).then((fn) => {
      cleanup = fn;
    });
    return () => {
      cleanup?.();
    };
  }, [
    commandPaletteOpen,
    exportPdfModalOpen,
    exportModalOpen,
    organizerModalOpen,
    signatureModalOpen,
    handleCloseSearch,
    handleGoHome,
  ]);

  // Global reading keyboard shortcuts (disabled inside editable fields or modal dialogs).
  useEffect(() => {
    if (!activeDocId || !docHandle || passwordRequired) return undefined;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isEditableElement(event.target)) return;

      const store = useReaderStore.getState();
      const annStore = useAnnotationStore.getState();
      const mod = event.ctrlKey || event.metaKey;

      if (mod) {
        const lowerKey = event.key.toLowerCase();
        if (lowerKey === 'f') {
          event.preventDefault();
          store.setSearchOpen(true);
          searchEngineRef.current?.startIndexing();
          return;
        }
        if (lowerKey === 'b') {
          event.preventDefault();
          store.setLeftDrawerTab(store.leftDrawerTab === 'bookmarks' ? null : 'bookmarks');
          return;
        }
        if (lowerKey === 'z') {
          event.preventDefault();
          if (event.shiftKey) {
            annStore.redo();
          } else {
            annStore.undo();
          }
          return;
        }
        if (lowerKey === 'y') {
          event.preventDefault();
          annStore.redo();
          return;
        }
        if (event.key === '=' || event.key === '+') {
          event.preventDefault();
          store.zoomIn();
          return;
        }
        if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          store.zoomOut();
          return;
        }
        if (event.key === '0') {
          event.preventDefault();
          store.setZoomMode('fit-width');
          return;
        }
        return;
      }

      if (event.altKey) return;

      const step = store.layoutMode === 'dual' ? 2 : 1;

      switch (event.key) {
        case 'ArrowDown':
        case 'PageDown':
        case 'ArrowRight':
          event.preventDefault();
          store.goToPage(store.currentPage + step);
          break;
        case 'ArrowUp':
        case 'PageUp':
        case 'ArrowLeft':
          event.preventDefault();
          store.goToPage(store.currentPage - step);
          break;
        case 'r':
        case 'R':
          event.preventDefault();
          store.rotateClockwise();
          break;
        case 'v':
        case 'V':
          event.preventDefault();
          annStore.setActiveTool('select');
          break;
        case 'h':
        case 'H':
          event.preventDefault();
          annStore.setActiveTool('highlight');
          break;
        case 'u':
        case 'U':
          event.preventDefault();
          annStore.setActiveTool('underline');
          break;
        case 's':
        case 'S':
          event.preventDefault();
          annStore.setActiveTool('strikethrough');
          break;
        case 'l':
        case 'L':
          event.preventDefault();
          annStore.setActiveTool('straight_line');
          break;
        case 'n':
        case 'N':
          event.preventDefault();
          annStore.setActiveTool('note');
          break;
        case 'e':
        case 'E':
          event.preventDefault();
          annStore.setActiveTool('eraser');
          break;
        case 'Delete':
        case 'Backspace':
          if (annStore.selectedAnnotationId) {
            event.preventDefault();
            annStore.deleteSelected();
          }
          break;
        case 'Escape':
          if (annStore.editingNoteId) {
            annStore.setEditingNoteId(null);
          } else if (annStore.selectedAnnotationId) {
            annStore.setSelectedAnnotationId(null);
          } else if (annStore.activeTool !== 'select') {
            annStore.setActiveTool('select');
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDocId, docHandle, passwordRequired]);

  const isViewingDocument = activeDocId !== null && docHandle !== null;

  const commandActions = useMemo<CommandPaletteAction[]>(() => {
    const base: CommandPaletteAction[] = [
      {
        id: 'theme-light',
        label: 'Switch to Light theme',
        category: 'Theme',
        keywords: 'cyan airy day',
        run: () => useReaderStore.getState().setTheme('light'),
      },
      {
        id: 'theme-dark',
        label: 'Switch to Dark theme',
        category: 'Theme',
        keywords: 'night charcoal neuromorphic',
        run: () => useReaderStore.getState().setTheme('dark'),
      },
      {
        id: 'theme-sepia',
        label: 'Switch to Sepia reading surface',
        category: 'Theme',
        keywords: 'warm paper eye comfort',
        run: () => useReaderStore.getState().setTheme('sepia'),
      },
      {
        id: 'filter-cycle',
        label: 'Cycle Dark PDF canvas filter (Dim / Invert / Original)',
        category: 'Theme',
        keywords: 'comfort glare',
        run: () => {
          useReaderStore.getState().setTheme('dark');
          useReaderStore.getState().cycleDarkCanvasFilter();
        },
      },
    ];

    if (!isViewingDocument) return base;

    return [
      {
        id: 'nav-home',
        label: 'Back to PageGrid Library',
        category: 'Navigate',
        run: handleGoHome,
      },
      {
        id: 'nav-next',
        label: 'Next page',
        category: 'Navigate',
        shortcut: '→',
        run: () => {
          const st = useReaderStore.getState();
          st.goToPage(st.currentPage + (st.layoutMode === 'dual' ? 2 : 1));
        },
      },
      {
        id: 'nav-prev',
        label: 'Previous page',
        category: 'Navigate',
        shortcut: '←',
        run: () => {
          const st = useReaderStore.getState();
          st.goToPage(st.currentPage - (st.layoutMode === 'dual' ? 2 : 1));
        },
      },
      {
        id: 'nav-first',
        label: 'Jump to first page',
        category: 'Navigate',
        run: () => useReaderStore.getState().goToPage(1),
      },
      {
        id: 'nav-last',
        label: 'Jump to last page',
        category: 'Navigate',
        run: () => {
          const st = useReaderStore.getState();
          st.goToPage(st.pageCount);
        },
      },
      {
        id: 'search-open',
        label: 'Search inside PDF',
        category: 'Search',
        shortcut: 'Ctrl+F',
        run: () => {
          useReaderStore.getState().setSearchOpen(true);
          searchEngineRef.current?.startIndexing();
        },
      },
      {
        id: 'drawer-pages',
        label: 'Open Pages / Thumbnails drawer',
        category: 'Drawer',
        run: () => useReaderStore.getState().setLeftDrawerTab('thumbnails'),
      },
      {
        id: 'drawer-outline',
        label: 'Open Table of Contents / Outline',
        category: 'Drawer',
        run: () => useReaderStore.getState().setLeftDrawerTab('outline'),
      },
      {
        id: 'drawer-bookmarks',
        label: 'Toggle Bookmarks drawer',
        category: 'Drawer',
        shortcut: 'Ctrl+B',
        run: () => {
          const st = useReaderStore.getState();
          st.setLeftDrawerTab(st.leftDrawerTab === 'bookmarks' ? null : 'bookmarks');
        },
      },
      {
        id: 'drawer-annotations',
        label: 'Toggle Annotations Review drawer',
        category: 'Drawer',
        run: () => useReaderStore.getState().toggleRightDrawer(),
      },
      {
        id: 'zoom-in',
        label: 'Zoom in',
        category: 'View',
        shortcut: 'Ctrl++',
        run: () => useReaderStore.getState().zoomIn(),
      },
      {
        id: 'zoom-out',
        label: 'Zoom out',
        category: 'View',
        shortcut: 'Ctrl+-',
        run: () => useReaderStore.getState().zoomOut(),
      },
      {
        id: 'zoom-fit-width',
        label: 'Fit width',
        category: 'View',
        shortcut: 'Ctrl+0',
        run: () => useReaderStore.getState().setZoomMode('fit-width'),
      },
      {
        id: 'zoom-fit-page',
        label: 'Fit page',
        category: 'View',
        run: () => useReaderStore.getState().setZoomMode('fit-page'),
      },
      {
        id: 'rotate-cw',
        label: 'Rotate 90° clockwise',
        category: 'View',
        shortcut: 'R',
        run: () => useReaderStore.getState().rotateClockwise(),
      },
      {
        id: 'layout-continuous',
        label: 'Layout: Continuous scroll',
        category: 'View',
        run: () => useReaderStore.getState().setLayoutMode('continuous'),
      },
      {
        id: 'layout-single',
        label: 'Layout: Single page',
        category: 'View',
        run: () => useReaderStore.getState().setLayoutMode('single'),
      },
      {
        id: 'layout-dual',
        label: 'Layout: Dual spread',
        category: 'View',
        run: () => useReaderStore.getState().setLayoutMode('dual'),
      },
      {
        id: 'tool-select',
        label: 'Tool: Select',
        category: 'Annotate',
        shortcut: 'V',
        run: () => useAnnotationStore.getState().setActiveTool('select'),
      },
      {
        id: 'tool-highlight',
        label: 'Tool: Straight-line Highlight',
        category: 'Annotate',
        shortcut: 'H',
        run: () => useAnnotationStore.getState().setActiveTool('highlight'),
      },
      {
        id: 'tool-underline',
        label: 'Tool: Underline',
        category: 'Annotate',
        shortcut: 'U',
        run: () => useAnnotationStore.getState().setActiveTool('underline'),
      },
      {
        id: 'tool-strike',
        label: 'Tool: Strikethrough',
        category: 'Annotate',
        shortcut: 'S',
        run: () => useAnnotationStore.getState().setActiveTool('strikethrough'),
      },
      {
        id: 'tool-line',
        label: 'Tool: Straight-Line Rule',
        category: 'Annotate',
        shortcut: 'L',
        run: () => useAnnotationStore.getState().setActiveTool('straight_line'),
      },
      {
        id: 'tool-note',
        label: 'Tool: Sticky Note',
        category: 'Annotate',
        shortcut: 'N',
        run: () => useAnnotationStore.getState().setActiveTool('note'),
      },
      {
        id: 'tool-eraser',
        label: 'Tool: Eraser',
        category: 'Annotate',
        shortcut: 'E',
        run: () => useAnnotationStore.getState().setActiveTool('eraser'),
      },
      {
        id: 'hist-undo',
        label: 'Undo last annotation action',
        category: 'Edit',
        shortcut: 'Ctrl+Z',
        run: () => useAnnotationStore.getState().undo(),
      },
      {
        id: 'hist-redo',
        label: 'Redo annotation action',
        category: 'Edit',
        shortcut: 'Ctrl+Shift+Z',
        run: () => useAnnotationStore.getState().redo(),
      },
      {
        id: 'tool-sign',
        label: 'Open Signature Studio',
        category: 'PDF',
        run: () => setSignatureModalOpen(true),
      },
      {
        id: 'tool-organize',
        label: 'Organize Pages (reorder / rotate / extract / merge)',
        category: 'PDF',
        run: () => setOrganizerModalOpen(true),
      },
      {
        id: 'export-notes',
        label: 'Export Study Notes (Markdown / JSON)',
        category: 'Export',
        run: () => setExportModalOpen(true),
      },
      {
        id: 'export-pdf',
        label: 'Export Annotated PDF',
        category: 'Export',
        run: () => setExportPdfModalOpen(true),
      },
      {
        id: 'print-pdf',
        label: 'Print PDF',
        category: 'Export',
        run: () => window.print(),
      },
      ...base,
    ];
  }, [isViewingDocument, handleGoHome]);

  const allAnnotationsList = Object.values(annotationsById);
  const filterQuery = (annotationFilter.query ?? '').trim().toLowerCase();
  const filteredAnnotationsList = allAnnotationsList.filter((rec) => {
    if (annotationFilter.type && annotationFilter.type !== 'all' && rec.type !== annotationFilter.type) {
      return false;
    }
    if (annotationFilter.color && rec.color.toLowerCase() !== annotationFilter.color.toLowerCase()) {
      return false;
    }
    if (typeof annotationFilter.pageIndex === 'number' && rec.pageIndex !== annotationFilter.pageIndex) {
      return false;
    }
    if (filterQuery) {
      const hay = `${rec.quoteText ?? ''} ${rec.comment ?? ''} ${rec.type}`.toLowerCase();
      if (!hay.includes(filterQuery)) return false;
    }
    return true;
  });

  const activeFilterParts: string[] = [];
  if (annotationFilter.type && annotationFilter.type !== 'all') {
    activeFilterParts.push(`type=${annotationFilter.type}`);
  }
  if (annotationFilter.color) {
    activeFilterParts.push(`color=${annotationFilter.color}`);
  }
  if (typeof annotationFilter.pageIndex === 'number') {
    activeFilterParts.push(`page=${annotationFilter.pageIndex + 1}`);
  }
  if (filterQuery) {
    activeFilterParts.push(`query="${filterQuery}"`);
  }
  const activeFilterSummary = activeFilterParts.length > 0 ? activeFilterParts.join(', ') : null;

  return (
    <ErrorBoundary onReset={handleGoHome}>
      <div className="relative h-full w-full overflow-hidden bg-pg-bg text-pg-text">
        {isViewingDocument ? (
          <>
            <Toolbar
              onGoHome={handleGoHome}
              onOpenExport={() => setExportModalOpen(true)}
              onOpenExportPdf={() => setExportPdfModalOpen(true)}
              onOpenOrganizer={() => setOrganizerModalOpen(true)}
              onOpenSignature={() => setSignatureModalOpen(true)}
            />
            {activePlacementSignature ? (
              <div className="pointer-events-none fixed inset-x-0 top-[66px] z-40 flex justify-center px-3">
                <div className="pointer-events-auto pg-surface-raised flex items-center gap-3 rounded-full px-4 py-1.5 text-xs font-semibold text-pg-text shadow-modal ring-2 ring-pg-focus">
                  <span>Click any page to place “{activePlacementSignature.name}”</span>
                  <button
                    type="button"
                    onClick={() => setActivePlacementSignature(null)}
                    className="pg-focus-ring rounded-full bg-pg-danger-soft px-2.5 py-0.5 text-[11px] font-semibold text-pg-accent-alert"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            <div className="flex h-full w-full overflow-hidden">
              <LeftSidebar
                docHandle={docHandle}
                outline={outline}
                isLoadingOutline={isLoadingOutline}
                bookmarks={bookmarks}
                onAddBookmark={handleAddBookmark}
                onRenameBookmark={handleRenameBookmark}
                onDeleteBookmark={handleDeleteBookmark}
              />
              <div className="relative min-w-0 flex-1 overflow-hidden">
                <PdfViewport docHandle={docHandle} flushRef={flushReadingStateRef} />
                <SearchBar onClose={handleCloseSearch} />
                <AnnotationToolbar />
              </div>
              <AnnotationsDrawer onOpenExport={() => setExportModalOpen(true)} />
            </div>
            <ExportNotesModal
              isOpen={exportModalOpen}
              docName={docMeta?.name ?? 'Untitled PDF'}
              allAnnotations={allAnnotationsList}
              filteredAnnotations={filteredAnnotationsList}
              filterSummary={activeFilterSummary}
              onClose={() => setExportModalOpen(false)}
            />
            <ExportPdfModal
              isOpen={exportPdfModalOpen}
              docName={docMeta?.name ?? 'Untitled PDF'}
              sourceBytes={activeSourceBytes}
              onClose={() => setExportPdfModalOpen(false)}
            />
            <PageOrganizerModal
              isOpen={organizerModalOpen}
              docHandle={docHandle}
              docName={docMeta?.name ?? 'Untitled PDF'}
              sourceBytes={activeSourceBytes}
              onClose={() => setOrganizerModalOpen(false)}
            />
            <SignaturePadModal
              isOpen={signatureModalOpen}
              onClose={() => setSignatureModalOpen(false)}
              onSelectForPlacement={(sig) => setActivePlacementSignature(sig)}
            />
          </>
        ) : (
          <DropzoneHome
            recentDocs={recentDocs}
            isLoadingRecents={isLoadingRecents}
            isOpening={isLoading}
            theme={theme}
            darkCanvasFilter={darkCanvasFilter}
            error={error}
            onDismissError={() => setError(null)}
            onThemeChange={setTheme}
            onDarkCanvasFilterChange={setDarkCanvasFilter}
            onFileSelected={(file) => {
              void handleFileSelected(file);
            }}
            onOpenRecent={(id) => {
              void handleOpenRecent(id);
            }}
            onDeleteRecent={(id) => {
              void handleDeleteRecent(id);
            }}
          />
        )}

        {/* Opening / Parsing progress overlay */}
        {isLoading && !passwordRequired ? (
          <div
            role="status"
            aria-live="polite"
            className="fixed inset-0 z-40 flex items-center justify-center bg-pg-canvas/75 backdrop-blur-sm"
          >
            <div className="pg-surface-raised flex w-72 flex-col items-center rounded-card-lg p-6 shadow-modal">
              <Loader2 className="h-6 w-6 animate-spin text-pg-accent" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-pg-text">Opening PDF…</p>
              {pendingFileName ? (
                <p
                  className="mt-1 w-full truncate text-center text-xs text-pg-text-subtle"
                  title={pendingFileName}
                >
                  {pendingFileName}
                </p>
              ) : null}
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-pg-surface-elevated">
                <div
                  className="h-full rounded-full bg-pg-accent transition-all duration-150"
                  style={{
                    width:
                      loadingProgress !== null
                        ? `${Math.max(10, Math.round(loadingProgress * 100))}%`
                        : '35%',
                  }}
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Encrypted PDF password modal */}
        <PasswordModal
          isOpen={passwordRequired}
          fileName={pendingFileName}
          reason={passwordError}
          isSubmitting={isUnlocking}
          onSubmit={handlePasswordSubmit}
          onCancel={handlePasswordCancel}
        />

        {/* Storage quota / write failure recovery banner */}
        {storageWarning ? (
          <div
            role="alert"
            className="pg-surface-raised fixed bottom-20 left-4 z-50 flex max-w-md items-start gap-2.5 rounded-card-lg border border-pg-danger/35 p-3.5 text-xs text-pg-text shadow-modal"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-pg-accent-alert" aria-hidden="true" />
            <span className="flex-1 leading-relaxed">{storageWarning}</span>
            <button
              type="button"
              onClick={() => setStorageWarning(null)}
              aria-label="Dismiss storage warning"
              className="pg-focus-ring rounded-full p-1 text-pg-text-subtle hover:bg-pg-tint hover:text-pg-text"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Command Palette (Ctrl/Cmd+K) */}
        <CommandPalette
          isOpen={commandPaletteOpen}
          actions={commandActions}
          onClose={() => setCommandPaletteOpen(false)}
        />

        {/* PWA update / install notification banner */}
        <PwaBanner />
      </div>
    </ErrorBoundary>
  );
}

export default PageGridApp;
