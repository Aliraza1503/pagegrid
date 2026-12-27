import { create } from 'zustand';
import {
  DEFAULT_ZOOM,
  clamp,
  clampZoom,
  getNextRotation,
  stepZoom,
} from '../lib/viewportMath';
import type {
  AnnotationFilter,
  LeftDrawerTab,
  SearchMatch,
} from '../types/navigation';
import type {
  CanvasFilterMode,
  DocumentMeta,
  LayoutMode,
  NavigationRequest,
  PasswordErrorReason,
  ReadingTheme,
  RotationAngle,
  ZoomMode,
} from '../types/pdf';

const THEME_STORAGE_KEY = 'pagegrid_theme_pref';
const CANVAS_FILTER_STORAGE_KEY = 'pagegrid_dark_canvas_filter';

function readInitialTheme(): ReadingTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'sepia') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return 'light';
}

function persistThemePreference(theme: ReadingTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors.
  }
}

function readInitialDarkCanvasFilter(): CanvasFilterMode {
  if (typeof window === 'undefined') return 'dim';
  try {
    const saved = window.localStorage.getItem(CANVAS_FILTER_STORAGE_KEY);
    if (saved === 'dim' || saved === 'original' || saved === 'invert') {
      return saved;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'dim';
}

function persistDarkCanvasFilter(mode: CanvasFilterMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CANVAS_FILTER_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access errors.
  }
}

export interface RestoreSessionOptions {
  lastPage?: number;
  scrollRatio?: number;
  zoomMode?: ZoomMode;
  zoomLevel?: number;
  rotation?: RotationAngle;
  theme?: ReadingTheme;
  layoutMode?: LayoutMode;
}

export interface ReaderState {
  activeDocId: string | null;
  docMeta: DocumentMeta | null;
  currentPage: number;
  pageCount: number;
  zoomMode: ZoomMode;
  zoomLevel: number;
  effectiveZoom: number;
  rotation: RotationAngle;
  layoutMode: LayoutMode;
  theme: ReadingTheme;
  darkCanvasFilter: CanvasFilterMode;
  isLoading: boolean;
  loadingProgress: number | null;
  error: string | null;
  passwordRequired: boolean;
  passwordError: PasswordErrorReason | null;
  pendingFileName: string | null;
  navigationRequest: NavigationRequest | null;
  initialScrollRatio: number | null;

  // Stage 3 navigation, search, and annotation-review workspace state
  leftDrawerTab: LeftDrawerTab;
  rightDrawerOpen: boolean;
  searchOpen: boolean;
  searchQuery: string;
  searchCaseSensitive: boolean;
  searchWholeWord: boolean;
  searchMatches: SearchMatch[];
  searchPageCounts: Record<number, number>;
  searchIndexProgress: number;
  activeMatchIndex: number;
  isSearching: boolean;
  annotationFilter: AnnotationFilter;
  focusedAnnotationId: string | null;
  // Stage 4 unsaved edit tracking
  hasUnsavedEdits: boolean;

  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoomMode: (mode: ZoomMode) => void;
  setEffectiveZoom: (scale: number) => void;
  rotateClockwise: () => void;
  setLayoutMode: (mode: LayoutMode) => void;
  setTheme: (theme: ReadingTheme) => void;
  setDarkCanvasFilter: (mode: CanvasFilterMode) => void;
  cycleDarkCanvasFilter: () => void;
  setCurrentPage: (page: number) => void;
  goToPage: (page: number) => void;
  clearNavigationRequest: () => void;
  clearInitialScrollRatio: () => void;
  startLoading: (fileName?: string) => void;
  setLoadingProgress: (progress: number | null) => void;
  setDocumentLoaded: (meta: DocumentMeta, restore?: RestoreSessionOptions) => void;
  setError: (message: string | null) => void;
  setPasswordPrompt: (
    required: boolean,
    reason?: PasswordErrorReason | null,
    fileName?: string | null,
  ) => void;
  resetSession: () => void;

  // Stage 3 actions
  setLeftDrawerTab: (tab: LeftDrawerTab) => void;
  toggleLeftDrawer: (preferredTab?: Exclude<LeftDrawerTab, null>) => void;
  setRightDrawerOpen: (open: boolean) => void;
  toggleRightDrawer: () => void;
  setSearchOpen: (open: boolean) => void;
  setSearchQuery: (query: string) => void;
  toggleSearchCaseSensitive: () => void;
  toggleSearchWholeWord: () => void;
  setSearchResults: (matches: SearchMatch[], pageCounts: Record<number, number>) => void;
  mergeSearchMatchRects: (pageIndex: number, rectMap: Map<string, SearchMatch['rects']>) => void;
  setSearchIndexProgress: (progress: number) => void;
  setIsSearching: (searching: boolean) => void;
  setActiveMatchIndex: (index: number) => void;
  nextSearchMatch: () => void;
  prevSearchMatch: () => void;
  clearSearch: () => void;
  setAnnotationFilter: (patch: Partial<AnnotationFilter>) => void;
  resetAnnotationFilter: () => void;
  flashAnnotation: (id: string | null) => void;
  setHasUnsavedEdits: (dirty: boolean) => void;
}

let navNonce = 0;
let flashTimer: number | null = null;

export const useReaderStore = create<ReaderState>((set, get) => ({
  activeDocId: null,
  docMeta: null,
  currentPage: 1,
  pageCount: 0,
  zoomMode: 'fit-width',
  zoomLevel: DEFAULT_ZOOM,
  effectiveZoom: DEFAULT_ZOOM,
  rotation: 0,
  layoutMode: 'continuous',
  theme: readInitialTheme(),
  darkCanvasFilter: readInitialDarkCanvasFilter(),
  isLoading: false,
  loadingProgress: null,
  error: null,
  passwordRequired: false,
  passwordError: null,
  pendingFileName: null,
  navigationRequest: null,
  initialScrollRatio: null,

  leftDrawerTab: null,
  rightDrawerOpen: false,
  searchOpen: false,
  searchQuery: '',
  searchCaseSensitive: false,
  searchWholeWord: false,
  searchMatches: [],
  searchPageCounts: {},
  searchIndexProgress: 0,
  activeMatchIndex: -1,
  isSearching: false,
  annotationFilter: { type: 'all', pageIndex: 'all' },
  focusedAnnotationId: null,
  hasUnsavedEdits: false,

  setZoom: (zoom) => {
    const next = clampZoom(zoom);
    set({
      zoomMode: 'custom',
      zoomLevel: next,
      effectiveZoom: next,
    });
  },

  zoomIn: () => {
    const { zoomMode, zoomLevel, effectiveZoom } = get();
    const base = zoomMode === 'custom' ? zoomLevel : effectiveZoom;
    const next = stepZoom(base, 1);
    set({
      zoomMode: 'custom',
      zoomLevel: next,
      effectiveZoom: next,
    });
  },

  zoomOut: () => {
    const { zoomMode, zoomLevel, effectiveZoom } = get();
    const base = zoomMode === 'custom' ? zoomLevel : effectiveZoom;
    const next = stepZoom(base, -1);
    set({
      zoomMode: 'custom',
      zoomLevel: next,
      effectiveZoom: next,
    });
  },

  setZoomMode: (mode) => {
    const currentEffective = get().effectiveZoom;
    set((state) => ({
      zoomMode: mode,
      zoomLevel: mode === 'custom' ? clampZoom(currentEffective || state.zoomLevel) : state.zoomLevel,
    }));
  },

  setEffectiveZoom: (scale) => {
    const next = clampZoom(scale);
    if (Math.abs(get().effectiveZoom - next) > 0.001) {
      set({ effectiveZoom: next });
    }
  },

  rotateClockwise: () => {
    set((state) => ({
      rotation: getNextRotation(state.rotation),
    }));
  },

  setLayoutMode: (mode) => {
    const currentPage = get().currentPage;
    navNonce += 1;
    set({
      layoutMode: mode,
      navigationRequest: get().pageCount > 0 ? { page: currentPage, nonce: navNonce } : null,
    });
  },

  setTheme: (theme) => {
    persistThemePreference(theme);
    set({ theme });
  },

  setDarkCanvasFilter: (mode) => {
    persistDarkCanvasFilter(mode);
    set({ darkCanvasFilter: mode });
  },

  cycleDarkCanvasFilter: () => {
    const current = get().darkCanvasFilter;
    const next: CanvasFilterMode =
      current === 'dim' ? 'invert' : current === 'invert' ? 'original' : 'dim';
    persistDarkCanvasFilter(next);
    set({ darkCanvasFilter: next });
  },

  setCurrentPage: (page) => {
    const { pageCount, currentPage } = get();
    if (pageCount <= 0) return;
    const clamped = Math.round(clamp(page, 1, pageCount));
    if (clamped !== currentPage) {
      set({ currentPage: clamped });
    }
  },

  goToPage: (page) => {
    const { pageCount } = get();
    if (pageCount <= 0) return;
    const clamped = Math.round(clamp(page, 1, pageCount));
    navNonce += 1;
    set({
      currentPage: clamped,
      navigationRequest: { page: clamped, nonce: navNonce },
    });
  },

  clearNavigationRequest: () => {
    if (get().navigationRequest !== null) {
      set({ navigationRequest: null });
    }
  },

  clearInitialScrollRatio: () => {
    if (get().initialScrollRatio !== null) {
      set({ initialScrollRatio: null });
    }
  },

  startLoading: (fileName) => {
    set({
      isLoading: true,
      loadingProgress: 0,
      error: null,
      passwordRequired: false,
      passwordError: null,
      pendingFileName: fileName ?? get().pendingFileName,
    });
  },

  setLoadingProgress: (progress) => {
    set({ loadingProgress: progress === null ? null : clamp(progress, 0, 1) });
  },

  setDocumentLoaded: (meta, restore) => {
    const safePageCount = Math.max(1, meta.pageCount);
    const restoredPage = Math.round(clamp(restore?.lastPage ?? 1, 1, safePageCount));
    const restoredZoomMode = restore?.zoomMode ?? 'fit-width';
    const restoredZoomLevel = clampZoom(restore?.zoomLevel ?? DEFAULT_ZOOM);
    const restoredRotation = restore?.rotation ?? 0;
    const restoredLayout = restore?.layoutMode ?? 'continuous';
    const restoredTheme = restore?.theme ?? get().theme;
    const scrollRatio =
      typeof restore?.scrollRatio === 'number' && Number.isFinite(restore.scrollRatio)
        ? clamp(restore.scrollRatio, 0, 1)
        : null;

    persistThemePreference(restoredTheme);
    navNonce += 1;

    set({
      activeDocId: meta.id,
      docMeta: meta,
      currentPage: restoredPage,
      pageCount: safePageCount,
      zoomMode: restoredZoomMode,
      zoomLevel: restoredZoomLevel,
      effectiveZoom: restoredZoomLevel,
      rotation: restoredRotation,
      layoutMode: restoredLayout,
      theme: restoredTheme,
      isLoading: false,
      loadingProgress: null,
      error: null,
      passwordRequired: false,
      passwordError: null,
      pendingFileName: null,
      navigationRequest: restoredPage > 1 ? { page: restoredPage, nonce: navNonce } : null,
      initialScrollRatio: scrollRatio,
      searchOpen: false,
      searchQuery: '',
      searchMatches: [],
      searchPageCounts: {},
      searchIndexProgress: 0,
      activeMatchIndex: -1,
      isSearching: false,
      annotationFilter: { type: 'all', pageIndex: 'all' },
      focusedAnnotationId: null,
      hasUnsavedEdits: false,
    });
  },

  setError: (message) => {
    set({
      error: message,
      isLoading: false,
      loadingProgress: null,
      passwordRequired: false,
      passwordError: null,
    });
  },

  setPasswordPrompt: (required, reason = null, fileName = null) => {
    set((state) => ({
      passwordRequired: required,
      passwordError: required ? reason : null,
      isLoading: false,
      loadingProgress: null,
      error: null,
      pendingFileName: required ? (fileName ?? state.pendingFileName) : null,
    }));
  },

  resetSession: () => {
    set({
      activeDocId: null,
      docMeta: null,
      currentPage: 1,
      pageCount: 0,
      zoomMode: 'fit-width',
      zoomLevel: DEFAULT_ZOOM,
      effectiveZoom: DEFAULT_ZOOM,
      rotation: 0,
      layoutMode: 'continuous',
      isLoading: false,
      loadingProgress: null,
      error: null,
      passwordRequired: false,
      passwordError: null,
      pendingFileName: null,
      navigationRequest: null,
      initialScrollRatio: null,
      leftDrawerTab: null,
      rightDrawerOpen: false,
      searchOpen: false,
      searchQuery: '',
      searchMatches: [],
      searchPageCounts: {},
      searchIndexProgress: 0,
      activeMatchIndex: -1,
      isSearching: false,
      annotationFilter: { type: 'all', pageIndex: 'all' },
      focusedAnnotationId: null,
      hasUnsavedEdits: false,
    });
  },

  setLeftDrawerTab: (tab) => {
    set({ leftDrawerTab: tab });
  },

  toggleLeftDrawer: (preferredTab = 'thumbnails') => {
    set((state) => ({
      leftDrawerTab: state.leftDrawerTab === null ? preferredTab : null,
    }));
  },

  setRightDrawerOpen: (open) => {
    set({ rightDrawerOpen: open });
  },

  toggleRightDrawer: () => {
    set((state) => ({ rightDrawerOpen: !state.rightDrawerOpen }));
  },

  setSearchOpen: (open) => {
    if (!open) {
      set({
        searchOpen: false,
        searchQuery: '',
        searchMatches: [],
        searchPageCounts: {},
        activeMatchIndex: -1,
        isSearching: false,
      });
      return;
    }
    set({ searchOpen: true });
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  toggleSearchCaseSensitive: () => {
    set((state) => ({ searchCaseSensitive: !state.searchCaseSensitive }));
  },

  toggleSearchWholeWord: () => {
    set((state) => ({ searchWholeWord: !state.searchWholeWord }));
  },

  setSearchResults: (matches, pageCounts) => {
    set((state) => {
      if (matches.length === 0) {
        return {
          searchMatches: [],
          searchPageCounts: pageCounts,
          activeMatchIndex: -1,
          isSearching: false,
        };
      }
      const nextIndex =
        state.activeMatchIndex >= 0 && state.activeMatchIndex < matches.length
          ? state.activeMatchIndex
          : 0;
      return {
        searchMatches: matches,
        searchPageCounts: pageCounts,
        activeMatchIndex: nextIndex,
        isSearching: false,
      };
    });
  },

  mergeSearchMatchRects: (pageIndex, rectMap) => {
    if (rectMap.size === 0) return;
    set((state) => {
      let changed = false;
      const updated = state.searchMatches.map((match) => {
        if (match.pageIndex !== pageIndex) return match;
        const rects = rectMap.get(match.id);
        if (!rects) return match;
        changed = true;
        return { ...match, rects };
      });
      return changed ? { searchMatches: updated } : state;
    });
  },

  setSearchIndexProgress: (progress) => {
    set({ searchIndexProgress: clamp(progress, 0, 1) });
  },

  setIsSearching: (searching) => {
    set({ isSearching: searching });
  },

  setActiveMatchIndex: (index) => {
    const matches = get().searchMatches;
    if (matches.length === 0) return;
    const wrapped = ((index % matches.length) + matches.length) % matches.length;
    const target = matches[wrapped];
    set({ activeMatchIndex: wrapped });
    if (target) {
      get().goToPage(target.pageIndex + 1);
    }
  },

  nextSearchMatch: () => {
    const { searchMatches, activeMatchIndex } = get();
    if (searchMatches.length === 0) return;
    get().setActiveMatchIndex(activeMatchIndex + 1);
  },

  prevSearchMatch: () => {
    const { searchMatches, activeMatchIndex } = get();
    if (searchMatches.length === 0) return;
    get().setActiveMatchIndex(activeMatchIndex - 1);
  },

  clearSearch: () => {
    set({
      searchQuery: '',
      searchMatches: [],
      searchPageCounts: {},
      activeMatchIndex: -1,
      isSearching: false,
    });
  },

  setAnnotationFilter: (patch) => {
    set((state) => ({
      annotationFilter: { ...state.annotationFilter, ...patch },
    }));
  },

  resetAnnotationFilter: () => {
    set({
      annotationFilter: { type: 'all', pageIndex: 'all' },
    });
  },

  flashAnnotation: (id) => {
    if (flashTimer !== null) {
      window.clearTimeout(flashTimer);
      flashTimer = null;
    }
    set({ focusedAnnotationId: id });
    if (id !== null) {
      flashTimer = window.setTimeout(() => {
        flashTimer = null;
        if (get().focusedAnnotationId === id) {
          set({ focusedAnnotationId: null });
        }
      }, 1500);
    }
  },

  setHasUnsavedEdits: (dirty) => {
    if (get().hasUnsavedEdits !== dirty) {
      set({ hasUnsavedEdits: dirty });
    }
  },
}));
