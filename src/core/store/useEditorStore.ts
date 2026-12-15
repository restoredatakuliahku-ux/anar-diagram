import { create } from 'zustand';
import type {
  ConnectorEndpoint,
  DiagramNode,
  NodeStyle,
  Point,
  Rect,
} from '@/core/model/types';
import type { ViewportTransform } from '@/engine/geometry/geometry';
import type {
  AlignmentGuideLine,
  SpacingGuideIndicator,
} from '@/engine/guides/smartGuides';

export type EditorTool = 'select' | 'pan' | 'connector' | 'line' | 'place' | 'text';
export type UiThemeMode = 'light' | 'dark' | 'system';
export type StandaloneLinePreset = 'solid' | 'arrow' | 'dashed';
export type AutoSaveIntervalSec = 15 | 30 | 60 | 120;

const AUTOSAVE_PREFS_KEY = 'nodo_autosave_prefs_v1';

function readStoredAutoSavePrefs(): { enabled: boolean; intervalSec: AutoSaveIntervalSec } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { enabled: true, intervalSec: 30 };
    }
    const raw = window.localStorage.getItem(AUTOSAVE_PREFS_KEY);
    if (!raw) return { enabled: true, intervalSec: 30 };
    const parsed = JSON.parse(raw) as { enabled?: unknown; intervalSec?: unknown };
    const validIntervals: AutoSaveIntervalSec[] = [15, 30, 60, 120];
    const interval = validIntervals.includes(parsed.intervalSec as AutoSaveIntervalSec)
      ? (parsed.intervalSec as AutoSaveIntervalSec)
      : 30;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      intervalSec: interval,
    };
  } catch {
    return { enabled: true, intervalSec: 30 };
  }
}

function writeStoredAutoSavePrefs(enabled: boolean, intervalSec: AutoSaveIntervalSec): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        AUTOSAVE_PREFS_KEY,
        JSON.stringify({ enabled, intervalSec })
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

export interface LibraryDragState {
  kind: 'shape' | 'container' | 'line';
  itemType: string;
  label: string;
  clientX: number;
  clientY: number;
}

export interface ContextMenuState {
  screenX: number;
  screenY: number;
  world: Point;
}

export interface DraftConnectorState {
  from: ConnectorEndpoint;
  startPoint: Point;
  currentPoint: Point;
  hoverTarget?: { shapeId: string; portId?: string; point: Point };
}

export interface EditorStoreState {
  selectedIds: string[];
  hoveredId: string | null;
  activeTool: EditorTool;
  placingShapeType: string | null;
  placingContainerType: string | null;
  placingLinePreset: StandaloneLinePreset | null;
  libraryDrag: LibraryDragState | null;
  favoriteShapes: string[];
  smartGuidesEnabled: boolean;
  validateDangling: boolean;
  viewport: ViewportTransform;
  marquee: Rect | null;
  draftConnector: DraftConnectorState | null;
  activeGuides: AlignmentGuideLine[];
  activeSpacings: SpacingGuideIndicator[];
  dropTargetContainerId: string | null;
  editingNodeId: string | null;
  formatPainterStyle: NodeStyle | null;
  uiThemeMode: UiThemeMode;
  uiScale: number;
  showMinimap: boolean;
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: AutoSaveIntervalSec;
  toastMessage: string | null;
  contextMenu: ContextMenuState | null;
  clipboard: DiagramNode[];
  copiedStyle: NodeStyle | null;
  pasteCount: number;

  setSelection: (ids: string[]) => void;
  selectOnly: (id: string) => void;
  toggleSelect: (id: string) => void;
  clearSelection: () => void;
  setHoveredId: (id: string | null) => void;
  setActiveTool: (tool: EditorTool) => void;
  startPlacingShape: (shapeType: string) => void;
  startPlacingContainer: (containerPreset: string) => void;
  startPlacingLine: (preset: StandaloneLinePreset) => void;
  setLibraryDrag: (drag: LibraryDragState | null) => void;
  toggleFavoriteShape: (shapeType: string) => void;
  setSmartGuidesEnabled: (enabled: boolean) => void;
  setValidateDangling: (enabled: boolean) => void;
  setViewport: (
    vp: ViewportTransform | ((prev: ViewportTransform) => ViewportTransform)
  ) => void;
  setMarquee: (rect: Rect | null) => void;
  setDraftConnector: (draft: DraftConnectorState | null) => void;
  setSmartGuidesVisual: (
    guides: AlignmentGuideLine[],
    spacings: SpacingGuideIndicator[]
  ) => void;
  setDropTargetContainerId: (id: string | null) => void;
  setEditingNodeId: (id: string | null) => void;
  setFormatPainterStyle: (style: NodeStyle | null) => void;
  setUiThemeMode: (mode: UiThemeMode) => void;
  setUiScale: (scale: number) => void;
  setShowMinimap: (show: boolean) => void;
  setAutoSaveEnabled: (enabled: boolean) => void;
  setAutoSaveIntervalSec: (sec: AutoSaveIntervalSec) => void;
  showToast: (msg: string) => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  setClipboard: (nodes: DiagramNode[]) => void;
  incrementPasteCount: () => number;
  setCopiedStyle: (style: NodeStyle | null) => void;
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  selectedIds: [],
  hoveredId: null,
  activeTool: 'select',
  placingShapeType: null,
  placingContainerType: null,
  placingLinePreset: null,
  libraryDrag: null,
  favoriteShapes: ['process', 'decision', 'terminator', 'database', 'router'],
  smartGuidesEnabled: true,
  validateDangling: true,
  viewport: { offsetX: 80, offsetY: 64, zoom: 1 },
  marquee: null,
  draftConnector: null,
  activeGuides: [],
  activeSpacings: [],
  dropTargetContainerId: null,
  editingNodeId: null,
  formatPainterStyle: null,
  uiThemeMode: 'light',
  uiScale: 1,
  showMinimap: true,
  autoSaveEnabled: readStoredAutoSavePrefs().enabled,
  autoSaveIntervalSec: readStoredAutoSavePrefs().intervalSec,
  toastMessage: null,
  contextMenu: null,
  clipboard: [],
  copiedStyle: null,
  pasteCount: 0,

  setSelection: (ids) => set({ selectedIds: Array.from(new Set(ids)) }),
  selectOnly: (id) => set({ selectedIds: [id] }),
  toggleSelect: (id) =>
    set((state) => {
      const exists = state.selectedIds.includes(id);
      return {
        selectedIds: exists
          ? state.selectedIds.filter((s) => s !== id)
          : [...state.selectedIds, id],
      };
    }),
  clearSelection: () => set({ selectedIds: [] }),
  setHoveredId: (hoveredId) => set({ hoveredId }),
  setActiveTool: (activeTool) =>
    set({
      activeTool,
      placingShapeType: activeTool === 'place' ? get().placingShapeType : null,
      placingContainerType: activeTool === 'place' ? get().placingContainerType : null,
      placingLinePreset: activeTool === 'place' ? get().placingLinePreset : null,
      draftConnector: null,
    }),
  startPlacingShape: (shapeType) =>
    set({
      activeTool: 'place',
      placingShapeType: shapeType,
      placingContainerType: null,
      placingLinePreset: null,
    }),
  startPlacingContainer: (containerType) =>
    set({
      activeTool: 'place',
      placingShapeType: null,
      placingContainerType: containerType,
      placingLinePreset: null,
    }),
  startPlacingLine: (preset) =>
    set({
      activeTool: 'place',
      placingShapeType: null,
      placingContainerType: null,
      placingLinePreset: preset,
    }),
  setLibraryDrag: (libraryDrag) => set({ libraryDrag }),
  toggleFavoriteShape: (shapeType) =>
    set((state) => ({
      favoriteShapes: state.favoriteShapes.includes(shapeType)
        ? state.favoriteShapes.filter((s) => s !== shapeType)
        : [...state.favoriteShapes, shapeType],
    })),
  setSmartGuidesEnabled: (smartGuidesEnabled) => set({ smartGuidesEnabled }),
  setValidateDangling: (validateDangling) => set({ validateDangling }),
  setViewport: (vp) =>
    set((state) => ({
      viewport: typeof vp === 'function' ? vp(state.viewport) : vp,
    })),
  setMarquee: (marquee) => set({ marquee }),
  setDraftConnector: (draftConnector) => set({ draftConnector }),
  setSmartGuidesVisual: (activeGuides, activeSpacings) =>
    set({ activeGuides, activeSpacings }),
  setDropTargetContainerId: (dropTargetContainerId) => set({ dropTargetContainerId }),
  setEditingNodeId: (editingNodeId) => set({ editingNodeId }),
  setFormatPainterStyle: (formatPainterStyle) => set({ formatPainterStyle }),
  setUiThemeMode: (uiThemeMode) => set({ uiThemeMode }),
  setUiScale: (uiScale) => set({ uiScale }),
  setShowMinimap: (showMinimap) => set({ showMinimap }),
  setAutoSaveEnabled: (autoSaveEnabled) => {
    writeStoredAutoSavePrefs(autoSaveEnabled, get().autoSaveIntervalSec);
    set({ autoSaveEnabled });
  },
  setAutoSaveIntervalSec: (autoSaveIntervalSec) => {
    writeStoredAutoSavePrefs(get().autoSaveEnabled, autoSaveIntervalSec);
    set({ autoSaveIntervalSec });
  },
  showToast: (toastMessage) => {
    set({ toastMessage });
    window.setTimeout(() => {
      if (get().toastMessage === toastMessage) {
        set({ toastMessage: null });
      }
    }, 2400);
  },
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setClipboard: (nodes) =>
    set({
      clipboard: nodes.map((n) => structuredClone(n)),
      pasteCount: 0,
    }),
  incrementPasteCount: () => {
    const next = get().pasteCount + 1;
    set({ pasteCount: next });
    return next;
  },
  setCopiedStyle: (copiedStyle) =>
    set({ copiedStyle: copiedStyle ? structuredClone(copiedStyle) : null }),
}));
