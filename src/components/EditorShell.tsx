import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Clock,
  Command,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Grid,
  Group,
  Hand,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Spline,
  Sun,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlock,
  X,
} from 'lucide-react';
import {
  createAddNodesCommand,
  createAddNodesWithAssetsCommand,
  useDocumentStore,
} from '@/core/store/useDocumentStore';
import {
  useEditorStore,
  type StandaloneLinePreset,
  type UiThemeMode,
} from '@/core/store/useEditorStore';
import {
  cloneNodesWithNewIds,
  createAlignNodesCommand,
  createArrangeNodesCommand,
  createDeleteNodesCommand,
  createDistributeNodesCommand,
  createGroupNodesCommand,
  createMoveNodesCommand,
  createSameSizeNodesCommand,
  createSetNodesLockedCommand,
  createUngroupNodesCommand,
  createUpdateGridCommand,
} from '@/core/commands/nodeCommands';
import {
  createAddConnectorCommand,
  createQuickCreateConnectedShapeCommand,
} from '@/core/commands/connectorCommands';
import { createStandaloneLineNode } from '@/engine/connectors/connectorGeometry';
import {
  createAddContainerCommand,
  createSetDiagramModeCommand,
} from '@/core/commands/domainCommands';
import {
  createAutoLayoutCommand,
  createAutoTidyConnectorsCommand,
  type AutoLayoutAlgorithm,
} from '@/engine/layout/autoLayout';
import {
  createAddPageCommand,
  createDeletePageCommand,
  createRenameDocumentCommand,
  createRenamePageCommand,
  createSwitchPageCommand,
} from '@/core/commands/pageLayerCommands';
import {
  buildFlattenedScene,
  collectRelevantConnectors,
  collectSelectionSubgraph,
  getActivePage,
} from '@/core/model/sceneHelpers';
import {
  createBlankDocument,
  type ConnectorNode,
  type ContainerNode,
  type CustomShapeRecord,
  type DiagramMode,
  type FlowForgeDocument,
  type Page,
  type ShapeNode,
} from '@/core/model/types';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  DIAGRAM_MODE_CONFIGS,
  SHAPE_DEFINITIONS,
  syncCustomShapesToRegistry,
} from '@/engine/shapes/shapeRegistry';
import {
  createDeleteProjectCustomShapeCommand,
  createUniqueCustomShapeId,
  createUpsertProjectCustomShapeCommand,
  deleteGlobalCustomShape,
  loadGlobalCustomShapes,
  upsertGlobalCustomShape,
} from '@/engine/shapes/customShapeStore';
import type { CustomShapeSaveTarget } from '@/components/CustomShapeEditorModal';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';
import {
  clamp,
  fitRectToViewport,
  getShapeAABB,
  MAX_ZOOM,
  mergeRects,
  MIN_ZOOM,
  zoomViewportAtPoint,
} from '@/engine/geometry/geometry';
import type { ContentRenderTelemetry } from '@/engine/renderer/multiLayerRenderer';
import { DesktopMenuBar } from '@/components/DesktopMenuBar';
import { CanvasWorkspace } from '@/components/CanvasWorkspace';
import { ShapeLibraryPanel } from '@/components/ShapeLibraryPanel';
import {
  LayersManagerPanel,
  PagesManagerPanel,
} from '@/components/LayersPagesPanel';
import { PropertyInspector } from '@/components/PropertyInspector';
import {
  CommandPalette,
  type PaletteItem,
} from '@/components/CommandPalette';
import { FindReplaceModal } from '@/components/FindReplaceModal';
const WelcomeScreen = lazy(() =>
  import('@/components/WelcomeScreen').then((m) => ({ default: m.WelcomeScreen }))
);
const ExportDialog = lazy(() =>
  import('@/components/ExportDialog').then((m) => ({ default: m.ExportDialog }))
);
const VersionHistoryModal = lazy(() =>
  import('@/components/VersionHistoryModal').then((m) => ({
    default: m.VersionHistoryModal,
  }))
);
const ShortcutsHelpModal = lazy(() =>
  import('@/components/ShortcutsHelpModal').then((m) => ({
    default: m.ShortcutsHelpModal,
  }))
);
const PowerToolsModal = lazy(() =>
  import('@/components/PowerToolsModal').then((m) => ({
    default: m.PowerToolsModal,
  }))
);
const CustomShapeEditorModal = lazy(() =>
  import('@/components/CustomShapeEditorModal').then((m) => ({
    default: m.CustomShapeEditorModal,
  }))
);
import {
  migrateDocumentSchema,
  packFfdArchive,
  unpackFfdArchive,
} from '@/engine/io/ffdCodec';
import {
  computeContentHash,
  parseCustomSvgShape,
} from '@/engine/io/importSanitizer';
import {
  collectDocumentAssetBlobs,
  computeFittedImageSize,
  hydrateDocumentAssets,
  mimeTypeToExtension,
  probeImageDimensions,
  registerAssetBytes,
} from '@/engine/io/assetCache';
import {
  clearAutosaveSession,
  downloadBytes,
  loadAutosaveSession,
  parseDocumentFromJson,
  saveAutosaveSession,
  upsertRecentFile,
  type AutosaveEntry,
} from '@/engine/io/persistenceService';
import {
  buildSuggestedFfdFilename,
  clearActiveFileBinding,
  deriveProjectTitleFromFilename,
  getActiveFileBinding,
  getTauriDefaultSaveDir,
  isTauriDesktopRuntime,
  openNewAppWindow,
  openProjectFileWithPicker,
  saveProjectBytes,
  saveProjectToTauriPath,
  setActiveFileBinding,
  shouldSyncTitleOnSave,
} from '@/engine/io/fileSessionService';
import { printDiagram } from '@/engine/export/printEngine';

let idCounter = 1;
function nextNodeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${idCounter++}`;
}

const LEFT_SIDEBAR_DEFAULT = 240;
const LEFT_SIDEBAR_MIN = 200;
const LEFT_SIDEBAR_MAX = 420;
const RIGHT_SIDEBAR_DEFAULT = 280;
const RIGHT_SIDEBAR_MIN = 240;
const RIGHT_SIDEBAR_MAX = 420;
const LEFT_WIDTH_STORAGE_KEY = 'flowforge_left_sidebar_w_v1';
const RIGHT_WIDTH_STORAGE_KEY = 'flowforge_right_sidebar_w_v1';

function readStoredSidebarWidth(
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return clamp(Math.round(parsed), min, max);
  } catch {
    return fallback;
  }
}

export const EditorShell: React.FC = () => {
  const { t, i18n } = useTranslation();

  const doc = useDocumentStore((s) => s.document);
  const history = useDocumentStore((s) => s.history);
  const dirty = useDocumentStore((s) => s.dirty);
  const dispatch = useDocumentStore((s) => s.dispatch);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);
  const replaceDocument = useDocumentStore((s) => s.replaceDocument);
  const setDocumentTitleSilent = useDocumentStore((s) => s.setDocumentTitleSilent);
  const markClean = useDocumentStore((s) => s.markClean);

  const selectedIds = useEditorStore((s) => s.selectedIds);
  const activeTool = useEditorStore((s) => s.activeTool);
  const viewport = useEditorStore((s) => s.viewport);
  const clipboard = useEditorStore((s) => s.clipboard);
  const smartGuidesEnabled = useEditorStore((s) => s.smartGuidesEnabled);
  const uiThemeMode = useEditorStore((s) => s.uiThemeMode);
  const uiScale = useEditorStore((s) => s.uiScale);
  const showMinimap = useEditorStore((s) => s.showMinimap);
  const editingNodeId = useEditorStore((s) => s.editingNodeId);
  const toastMessage = useEditorStore((s) => s.toastMessage);
  const autoSaveEnabled = useEditorStore((s) => s.autoSaveEnabled);
  const autoSaveIntervalSec = useEditorStore((s) => s.autoSaveIntervalSec);

  const setSelection = useEditorStore((s) => s.setSelection);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setViewport = useEditorStore((s) => s.setViewport);
  const setClipboard = useEditorStore((s) => s.setClipboard);
  const incrementPasteCount = useEditorStore((s) => s.incrementPasteCount);
  const setSmartGuidesEnabled = useEditorStore((s) => s.setSmartGuidesEnabled);
  const setUiThemeMode = useEditorStore((s) => s.setUiThemeMode);
  const setUiScale = useEditorStore((s) => s.setUiScale);
  const setShowMinimap = useEditorStore((s) => s.setShowMinimap);
  const setEditingNodeId = useEditorStore((s) => s.setEditingNodeId);
  const showToast = useEditorStore((s) => s.showToast);
  const setAutoSaveEnabled = useEditorStore((s) => s.setAutoSaveEnabled);

  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );
  const [leftTab, setLeftTab] = useState<'library' | 'layers' | 'pages'>('library');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState<number>(() =>
    readStoredSidebarWidth(
      LEFT_WIDTH_STORAGE_KEY,
      LEFT_SIDEBAR_DEFAULT,
      LEFT_SIDEBAR_MIN,
      LEFT_SIDEBAR_MAX
    )
  );
  const [rightWidth, setRightWidth] = useState<number>(() =>
    readStoredSidebarWidth(
      RIGHT_WIDTH_STORAGE_KEY,
      RIGHT_SIDEBAR_DEFAULT,
      RIGHT_SIDEBAR_MIN,
      RIGHT_SIDEBAR_MAX
    )
  );
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [powerToolsOpen, setPowerToolsOpen] = useState(false);
  const [customShapeOpen, setCustomShapeOpen] = useState(false);
  const [editingCustomShape, setEditingCustomShape] = useState<{
    record: CustomShapeRecord;
    scope: CustomShapeSaveTarget;
  } | null>(null);
  const [globalCustomShapes, setGlobalCustomShapes] = useState<CustomShapeRecord[]>(() =>
    loadGlobalCustomShapes()
  );
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [recoveryEntry, setRecoveryEntry] = useState<AutosaveEntry | null>(null);
  const [lastAutosaveAt, setLastAutosaveAt] = useState<string | null>(null);
  const [currentFileName, setCurrentFileName] = useState<string | null>(null);
  const [saveAsModalOpen, setSaveAsModalOpen] = useState(false);
  const [saveAsFilenameDraft, setSaveAsFilenameDraft] = useState('');
  const [saveAsIsTauriPath, setSaveAsIsTauriPath] = useState(false);
  const [pendingCloseAction, setPendingCloseAction] = useState<
    'close-window' | 'new-doc' | 'open-file' | 'open-welcome' | null
  >(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [editingDocTitle, setEditingDocTitle] = useState(false);
  const [docTitleDraft, setDocTitleDraft] = useState('');
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageNameDraft, setPageNameDraft] = useState('');
  const [fileDropActive, setFileDropActive] = useState(false);

  const openFileInputRef = useRef<HTMLInputElement | null>(null);
  const importAssetInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const fileDropDepthRef = useRef(0);
  const dirtyRef = useRef(dirty);
  const allowCloseRef = useRef(false);
  const postFallbackSaveActionRef = useRef<(() => void) | null>(null);
  dirtyRef.current = dirty;

  const [telemetry, setTelemetry] = useState<
    ContentRenderTelemetry & { workerRouteMs: number | null }
  >({
    frameTimeMs: 0,
    visibleShapes: 0,
    visibleConnectors: 0,
    totalShapes: 0,
    totalConnectors: 0,
    workerRouteMs: null,
  });
  const stageSizeRef = useRef({ width: 900, height: 640 });
  const hasInitialFittedRef = useRef(false);
  const lastFittedDocIdRef = useRef<string | null>(null);

  const isDark = uiThemeMode === 'dark' || (uiThemeMode === 'system' && systemDark);
  const scene = useMemo(() => buildFlattenedScene(doc), [doc]);
  const activePage = getActivePage(doc);

  const selectedShapes = useMemo(() => {
    const out: ShapeNode[] = [];
    for (const id of selectedIds) {
      const s = scene.shapeMap.get(id);
      if (s) out.push(s);
    }
    return out;
  }, [selectedIds, scene.shapeMap]);

  const selectedConnector = useMemo<ConnectorNode | null>(() => {
    if (selectedIds.length !== 1) return null;
    return scene.connectors.find((c) => c.id === selectedIds[0]) ?? null;
  }, [selectedIds, scene.connectors]);

  const selectedConnectors = useMemo<ConnectorNode[]>(
    () => collectRelevantConnectors(scene, selectedIds),
    [scene, selectedIds]
  );

  const selectedContainer = useMemo<ContainerNode | null>(() => {
    if (selectedIds.length !== 1) return null;
    return scene.containerMap.get(selectedIds[0]) ?? null;
  }, [selectedIds, scene.containerMap]);

  const singleShape =
    selectedShapes.length === 1 && !selectedConnector && !selectedContainer
      ? selectedShapes[0]
      : null;
  const anySelectedLocked = selectedShapes.some((s) => s.locked);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const hasGroupedSelection = useMemo(
    () => scene.groups.some((g) => g.childIds.some((cid) => selectedSet.has(cid))),
    [scene.groups, selectedSet]
  );
  const isSingleExactGroup = useMemo(
    () =>
      scene.groups.some(
        (g) =>
          g.childIds.length > 0 &&
          g.childIds.every((cid) => selectedSet.has(cid)) &&
          selectedShapes.every((s) => g.childIds.includes(s.id))
      ),
    [scene.groups, selectedSet, selectedShapes]
  );
  const canGroup = selectedIds.length >= 2 && !isSingleExactGroup;

  const alignUnitCount = useMemo(() => {
    const unlockedShapes = selectedShapes.filter((s) => !s.locked);
    if (unlockedShapes.length === 0) return 0;
    const unlockedSet = new Set(unlockedShapes.map((s) => s.id));
    const groupedIds = new Set<string>();
    let units = 0;
    for (const g of scene.groups) {
      const members = g.childIds.filter((id) => unlockedSet.has(id));
      if (members.length > 0 && members.length === g.childIds.length) {
        units += 1;
        for (const id of members) groupedIds.add(id);
      }
    }
    for (const s of unlockedShapes) {
      if (!groupedIds.has(s.id)) units += 1;
    }
    return units;
  }, [selectedShapes, scene.groups]);

  const handleGroup = useCallback(() => {
    if (!canGroup) {
      if (isSingleExactGroup) showToast('Objek sudah berada dalam 1 grup');
      return;
    }
    dispatch(createGroupNodesCommand(selectedIds, nextNodeId('grp')));
    showToast(`${selectedIds.length} objek digrup (Ctrl+Shift+G untuk pisah)`);
  }, [canGroup, isSingleExactGroup, dispatch, selectedIds, showToast]);

  const handleUngroup = useCallback(() => {
    if (!hasGroupedSelection) return;
    dispatch(createUngroupNodesCommand(selectedIds));
    showToast('Grup dipisahkan');
  }, [hasGroupedSelection, dispatch, selectedIds, showToast]);

  const lastUndoLabel = history.past[history.past.length - 1]?.label;
  const nextRedoLabel = history.future[history.future.length - 1]?.label;
  const undoTooltip = lastUndoLabel
    ? `${t('toolbar.undo')}: ${lastUndoLabel} (Ctrl+Z)`
    : `${t('toolbar.undo')} (Ctrl+Z)`;
  const redoTooltip = nextRedoLabel
    ? `${t('toolbar.redo')}: ${nextRedoLabel} (Ctrl+Y)`
    : `${t('toolbar.redo')} (Ctrl+Y)`;

  const contextualHint = useMemo(() => {
    if (selectedIds.length > 1) return t('status.hintMulti');
    if (selectedConnector) return t('status.hintConnector');
    if (selectedContainer) return t('status.hintContainer');
    if (singleShape) return t('status.hintShape');
    return t('status.hintEmpty');
  }, [selectedIds.length, selectedConnector, selectedContainer, singleShape, t]);

  // Close More popover on outside click
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [moreMenuOpen]);

  const commitDocTitle = useCallback(
    (rawTitle?: string) => {
      const value = (rawTitle ?? docTitleDraft).trim();
      setEditingDocTitle(false);
      if (value && value !== doc.title) {
        dispatch(createRenameDocumentCommand(value));
      }
    },
    [docTitleDraft, doc.title, dispatch]
  );

  const commitPageRename = useCallback(
    (pageId: string, rawName?: string) => {
      const value = (rawName ?? pageNameDraft).trim();
      setEditingPageId(null);
      const pg = doc.pages.find((p) => p.id === pageId);
      if (value && pg && value !== pg.name) {
        dispatch(createRenamePageCommand(pageId, value));
      }
    },
    [pageNameDraft, doc.pages, dispatch]
  );

  const startSidebarResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = side === 'left' ? leftWidth : rightWidth;
      const min = side === 'left' ? LEFT_SIDEBAR_MIN : RIGHT_SIDEBAR_MIN;
      const max = side === 'left' ? LEFT_SIDEBAR_MAX : RIGHT_SIDEBAR_MAX;
      let latestW = startW;

      setResizingSide(side);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
        latestW = clamp(Math.round(startW + delta), min, max);
        if (side === 'left') setLeftWidth(latestW);
        else setRightWidth(latestW);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setResizingSide(null);
        try {
          window.localStorage.setItem(
            side === 'left' ? LEFT_WIDTH_STORAGE_KEY : RIGHT_WIDTH_STORAGE_KEY,
            String(latestW)
          );
        } catch {
          // ignore storage quota errors
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [leftWidth, rightWidth]
  );

  const resetSidebarWidth = useCallback((side: 'left' | 'right') => {
    const def = side === 'left' ? LEFT_SIDEBAR_DEFAULT : RIGHT_SIDEBAR_DEFAULT;
    if (side === 'left') setLeftWidth(def);
    else setRightWidth(def);
    try {
      window.localStorage.setItem(
        side === 'left' ? LEFT_WIDTH_STORAGE_KEY : RIGHT_WIDTH_STORAGE_KEY,
        String(def)
      );
    } catch {
      // ignore
    }
  }, []);

  // Sync system dark preference & root dark class + UI Scale (100%-150%)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.round(13 * uiScale)}px`;
  }, [uiScale]);

  // Responsive window breakpoints (PRD 5.5: <1100px collapse inspector, <800px collapse library)
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 800) {
        setLeftOpen(false);
        setRightOpen(false);
      } else if (window.innerWidth < 1100) {
        setRightOpen(false);
      }
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleInsertShapeAtCenter = useCallback(
    (shapeType: string) => {
      const idx = scene.shapes.length;
      const cx = (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
      const cy = (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
      const offset = (idx % 6) * 14;
      const id = nextNodeId('shape');
      const node = createShapeNodeFromDefinition(shapeType, id, cx + offset, cy + offset);
      dispatch(createAddNodesCommand([node], `Add ${shapeType}`));
      setSelection([id]);
    },
    [scene.shapes.length, viewport, dispatch, setSelection]
  );

  const handleInsertContainerAtCenter = useCallback(
    (containerPreset: string) => {
      const cx = (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
      const cy = (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
      const id = nextNodeId('cont');
      const cont = createContainerNodeFromDefinition(containerPreset, id, cx, cy);
      dispatch(createAddContainerCommand(cont));
      setSelection([id]);
    },
    [viewport, dispatch, setSelection]
  );

  const handleInsertLineAtCenter = useCallback(
    (preset: StandaloneLinePreset = 'solid') => {
      const cx = (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
      const cy = (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
      const id = nextNodeId('line');
      const lineNode = createStandaloneLineNode(
        id,
        { x: cx - 80, y: cy },
        { x: cx + 80, y: cy },
        preset
      );
      dispatch(createAddConnectorCommand(lineNode));
      setSelection([id]);
    },
    [viewport, dispatch, setSelection]
  );

  const centerFitPageInViewport = useCallback(
    (page: Page | undefined, stageW: number, stageH: number) => {
      if (!page || stageW < 100 || stageH < 100) return;
      const fitted = fitRectToViewport(
        { x: 0, y: 0, w: page.size.width, h: page.size.height },
        stageW,
        stageH,
        40
      );
      const zoom = Math.min(1, fitted.zoom);
      setViewport({
        zoom,
        offsetX: (stageW - page.size.width * zoom) / 2,
        offsetY: (stageH - page.size.height * zoom) / 2,
      });
    },
    [setViewport]
  );

  const handleViewportContainerSize = useCallback(
    (sz: { width: number; height: number }) => {
      stageSizeRef.current = sz;
      if (!hasInitialFittedRef.current && sz.width > 100 && sz.height > 100 && activePage) {
        hasInitialFittedRef.current = true;
        lastFittedDocIdRef.current = doc.id;
        centerFitPageInViewport(activePage, sz.width, sz.height);
      }
    },
    [activePage, doc.id, centerFitPageInViewport]
  );

  // Re-center & fit page cleanly whenever a different document is opened/created
  useEffect(() => {
    if (!hasInitialFittedRef.current || !activePage) return;
    if (lastFittedDocIdRef.current === doc.id) return;
    lastFittedDocIdRef.current = doc.id;
    centerFitPageInViewport(
      activePage,
      stageSizeRef.current.width,
      stageSizeRef.current.height
    );
  }, [doc.id, activePage, centerFitPageInViewport]);

  const handleAddPage = useCallback(() => {
    const newPageNum = doc.pages.length + 1;
    dispatch(createAddPageCommand(nextNodeId('page'), `Halaman ${newPageNum}`));
    clearSelection();
    if (activePage) {
      centerFitPageInViewport(
        activePage,
        stageSizeRef.current.width,
        stageSizeRef.current.height
      );
    }
    showToast(`Halaman ${newPageNum} ditambahkan`);
  }, [doc.pages.length, dispatch, clearSelection, activePage, centerFitPageInViewport, showToast]);

  const handleCopy = useCallback(() => {
    if (selectedIds.length === 0) return;
    const nodes = collectSelectionSubgraph(scene, selectedIds);
    setClipboard(nodes);
    const shapeCount = nodes.filter((n) => n.kind === 'shape').length;
    const connCount = nodes.filter((n) => n.kind === 'connector').length;
    if (shapeCount > 0 && connCount > 0) {
      showToast(`${shapeCount} shape & ${connCount} konektor disalin`);
    } else {
      showToast(`${nodes.length} objek disalin`);
    }
  }, [selectedIds, scene, setClipboard, showToast]);

  const handlePaste = useCallback(
    (inPlace = false) => {
      if (clipboard.length === 0) return;
      const step = inPlace ? 0 : incrementPasteCount() * 20;
      const { cloned } = cloneNodesWithNewIds(clipboard, step, step, (old) =>
        nextNodeId(old.split('-')[0] || 'node')
      );
      dispatch(createAddNodesCommand(cloned, inPlace ? 'Paste in place' : 'Paste'));
      const nextSel = cloned
        .filter((n) => n.kind === 'shape' || n.kind === 'container' || n.kind === 'connector')
        .map((n) => n.id);
      setSelection(nextSel);
    },
    [clipboard, incrementPasteCount, dispatch, setSelection]
  );

  const handleDuplicate = useCallback(() => {
    if (selectedIds.length === 0) return;
    const nodes = collectSelectionSubgraph(scene, selectedIds);
    const { cloned } = cloneNodesWithNewIds(nodes, 24, 24, (old) =>
      nextNodeId(old.split('-')[0] || 'node')
    );
    dispatch(createAddNodesCommand(cloned, 'Duplicate'));
    const nextSel = cloned
      .filter((n) => n.kind === 'shape' || n.kind === 'container' || n.kind === 'connector')
      .map((n) => n.id);
    setSelection(nextSel);
  }, [selectedIds, scene, dispatch, setSelection]);

  const handleDelete = useCallback(() => {
    if (selectedIds.length === 0) return;
    dispatch(createDeleteNodesCommand(selectedIds));
    clearSelection();
  }, [selectedIds, dispatch, clearSelection]);

  const handleFitPage = useCallback(() => {
    if (!activePage) return;
    setViewport(
      fitRectToViewport(
        { x: 0, y: 0, w: activePage.size.width, h: activePage.size.height },
        stageSizeRef.current.width,
        stageSizeRef.current.height
      )
    );
  }, [activePage, setViewport]);

  const handleFitSelection = useCallback(() => {
    const merged = mergeRects(selectedShapes.map((s) => getShapeAABB(s)));
    if (!merged) return;
    setViewport(
      fitRectToViewport(
        merged,
        stageSizeRef.current.width,
        stageSizeRef.current.height,
        64
      )
    );
  }, [selectedShapes, setViewport]);

  const handleZoomBy = useCallback(
    (factor: number) => {
      const center = {
        x: stageSizeRef.current.width / 2,
        y: stageSizeRef.current.height / 2,
      };
      setViewport((prev) => zoomViewportAtPoint(prev, center, prev.zoom * factor));
    },
    [setViewport]
  );

  // Sync Project-scoped (`doc.customShapes`) + Global App custom shapes into live registry
  useEffect(() => {
    syncCustomShapesToRegistry(doc.customShapes ?? [], globalCustomShapes);
    setLibraryVersion((v) => v + 1);
  }, [doc.customShapes, globalCustomShapes]);

  const handleSaveCustomShape = useCallback(
    (
      recordInput: CustomShapeRecord,
      targetScope: CustomShapeSaveTarget,
      insertOnCanvas: boolean
    ) => {
      // Safety net: when creating a new shape (not editing), guarantee its ID never collides with existing shapes
      const existingIds = [
        ...(doc.customShapes ?? []).map((s) => s.id),
        ...globalCustomShapes.map((s) => s.id),
      ];
      const record: CustomShapeRecord =
        !editingCustomShape && existingIds.includes(recordInput.id)
          ? {
              ...recordInput,
              id: createUniqueCustomShapeId(recordInput.name, existingIds),
            }
          : recordInput;
      let nextGlobal = globalCustomShapes;
      const inProject = targetScope === 'project' || targetScope === 'both';
      const inApp = targetScope === 'app' || targetScope === 'both';

      if (inApp) {
        nextGlobal = upsertGlobalCustomShape(record);
        setGlobalCustomShapes(nextGlobal);
      } else if (editingCustomShape && (editingCustomShape.scope === 'app' || editingCustomShape.scope === 'both')) {
        // User moved shape out of Global App into Project-only
        nextGlobal = deleteGlobalCustomShape(record.id);
        setGlobalCustomShapes(nextGlobal);
      }

      if (inProject) {
        dispatch(createUpsertProjectCustomShapeCommand(record));
      } else if (doc.customShapes?.some((s) => s.id === record.id)) {
        // User moved shape out of Project into Global App-only
        dispatch(createDeleteProjectCustomShapeCommand(record.id));
      }

      // Immediately sync registry so `handleInsertShapeAtCenter` finds the brand-new shape right away
      const nextProject = inProject
        ? [
            ...(doc.customShapes ?? []).filter((s) => s.id !== record.id),
            { ...record, scope: 'project' as const },
          ]
        : (doc.customShapes ?? []).filter((s) => s.id !== record.id);
      syncCustomShapesToRegistry(nextProject, nextGlobal);
      setLibraryVersion((v) => v + 1);

      const scopeText =
        targetScope === 'both'
          ? 'Project & Aplikasi'
          : targetScope === 'app'
            ? 'Aplikasi Global'
            : 'Project ini';
      showToast(`Shape "${record.name}" disimpan ke ${scopeText}`);

      if (insertOnCanvas) {
        handleInsertShapeAtCenter(record.id);
      }
    },
    [
      globalCustomShapes,
      editingCustomShape,
      doc.customShapes,
      dispatch,
      showToast,
      handleInsertShapeAtCenter,
    ]
  );

  const handleDeleteCustomShape = useCallback(
    (shapeId: string, scope: CustomShapeSaveTarget) => {
      let nextGlobal = globalCustomShapes;
      if (scope === 'app' || scope === 'both') {
        nextGlobal = deleteGlobalCustomShape(shapeId);
        setGlobalCustomShapes(nextGlobal);
      }
      if (scope === 'project' || scope === 'both' || doc.customShapes?.some((s) => s.id === shapeId)) {
        dispatch(createDeleteProjectCustomShapeCommand(shapeId));
      }
      const nextProject = (doc.customShapes ?? []).filter((s) => s.id !== shapeId);
      syncCustomShapesToRegistry(nextProject, nextGlobal);
      setLibraryVersion((v) => v + 1);
      showToast('Shape kustom dihapus dari Library (shape di kanvas tetap aman)');
    },
    [globalCustomShapes, doc.customShapes, dispatch, showToast]
  );

  const handleLoadBenchmark = useCallback(() => {
    clearSelection();
    replaceDocument(createStressBenchmarkDocument(2000, 3000));
    setViewport({ offsetX: 24, offsetY: 24, zoom: 0.65 });
    showToast('Benchmark 2.000 shape + 3.000 konektor dimuat');
  }, [clearSelection, replaceDocument, setViewport, showToast]);

  const handleAutoLayout = useCallback(
    (algorithm: AutoLayoutAlgorithm) => {
      const targetIds =
        selectedShapes.length > 1 ? selectedShapes.map((s) => s.id) : undefined;
      dispatch(createAutoLayoutCommand(algorithm, targetIds));
      showToast(`Auto-Layout (${algorithm}) diterapkan`);
    },
    [selectedShapes, dispatch, showToast]
  );

  const handleAutoTidy = useCallback(() => {
    dispatch(createAutoTidyConnectorsCommand());
    showToast('Konektor dirapikan (Auto-Tidy)');
  }, [dispatch, showToast]);

  const cycleTheme = useCallback(() => {
    const order: UiThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(uiThemeMode) + 1) % order.length];
    setUiThemeMode(next);
  }, [uiThemeMode, setUiThemeMode]);

  // Check for crash-recovery autosave session on startup
  useEffect(() => {
    void loadAutosaveSession().then((entry) => {
      if (entry && entry.payloadJson) {
        setRecoveryEntry(entry);
      }
    });
  }, []);

  // Configurable background Auto-Save loop (PRD 4.11 + Phase 21 Auto-Save Option)
  useEffect(() => {
    if (!autoSaveEnabled || !dirty) return;
    const intervalMs = Math.max(15, autoSaveIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const binding = getActiveFileBinding();
          if (
            binding &&
            (binding.kind === 'tauri-path' || binding.kind === 'fs-handle')
          ) {
            const assetBlobs = collectDocumentAssetBlobs(doc);
            const res = await saveProjectBytes(
              () => packFfdArchive(doc, assetBlobs),
              doc.title,
              false
            );
            if (res.status === 'saved') {
              markClean();
              setLastAutosaveAt(new Date().toISOString());
              await clearAutosaveSession(doc.id);
              return;
            }
          }
        } catch {
          // Fallback silently to crash-recovery storage if file target is temporarily unavailable
        }
        const saved = await saveAutosaveSession(doc);
        setLastAutosaveAt(saved.savedAt);
      })();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [doc, dirty, autoSaveEnabled, autoSaveIntervalSec, markClean]);

  const handleLoadDocument = useCallback(
    (
      nextDoc: FlowForgeDocument,
      filePath?: string,
      assetBlobs: Record<string, Uint8Array> = {},
      preserveBinding = false
    ) => {
      if (!preserveBinding) {
        clearActiveFileBinding();
        setCurrentFileName(filePath ?? null);
      } else if (filePath) {
        setCurrentFileName(filePath);
      }
      hydrateDocumentAssets(nextDoc, assetBlobs);
      clearSelection();
      replaceDocument(nextDoc);
      setViewport({ offsetX: 60, offsetY: 48, zoom: 1 });
      if (filePath) {
        void upsertRecentFile(filePath, nextDoc.title, JSON.stringify(nextDoc));
      }
      showToast(`Dokumen "${nextDoc.title}" dibuka`);
    },
    [clearSelection, replaceDocument, setViewport, showToast]
  );

  useEffect(() => {
    document.title = `${doc.title}${dirty ? ' •' : ''} — ${t('app.name')}`;
  }, [doc.title, dirty, t]);

  // Warn before closing browser tab OR Tauri desktop window with unsaved edits
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current || allowCloseRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    let unlistenTauri: (() => void) | null = null;
    if (isTauriDesktopRuntime()) {
      void import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => {
          const win = getCurrentWindow();
          return win.onCloseRequested((event) => {
            if (dirtyRef.current && !allowCloseRef.current) {
              event.preventDefault();
              setPendingCloseAction('close-window');
            }
          });
        })
        .then((unlisten) => {
          unlistenTauri = unlisten;
        })
        .catch(() => {
          // Ignore if Tauri window API is unavailable
        });
    }

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (unlistenTauri) unlistenTauri();
    };
  }, []);

  const handleSaveFfd = useCallback(
    async (forceSaveAs = false): Promise<boolean> => {
      try {
        const assetBlobs = collectDocumentAssetBlobs(doc);
        let savedDocSnapshot = doc;
        const result = await saveProjectBytes(
          (chosenName) => {
            const derived = deriveProjectTitleFromFilename(chosenName);
            const nextTitle = shouldSyncTitleOnSave(doc.title, forceSaveAs)
              ? derived
              : doc.title;
            savedDocSnapshot =
              nextTitle !== doc.title ? { ...doc, title: nextTitle } : doc;
            return packFfdArchive(savedDocSnapshot, assetBlobs);
          },
          doc.title,
          forceSaveAs
        );

        if (result.status === 'cancelled') {
          return false;
        }
        if (result.status === 'needs-fallback-dialog') {
          const suggestedFile =
            currentFileName || buildSuggestedFfdFilename(doc.title);
          if (isTauriDesktopRuntime()) {
            const existingBinding = getActiveFileBinding();
            const defaultDir = await getTauriDefaultSaveDir();
            const baseName = suggestedFile.split(/[\\/]/).pop() || buildSuggestedFfdFilename(doc.title);
            const prefillPath =
              existingBinding?.kind === 'tauri-path' && existingBinding.path
                ? existingBinding.path
                : defaultDir
                  ? `${defaultDir.replace(/[\\/]+$/, '')}/${baseName}`
                  : baseName;
            setSaveAsIsTauriPath(true);
            setSaveAsFilenameDraft(prefillPath);
          } else {
            setSaveAsIsTauriPath(false);
            setSaveAsFilenameDraft(suggestedFile);
          }
          setSaveAsModalOpen(true);
          return false;
        }

        const savedName = result.fileName || buildSuggestedFfdFilename(doc.title);
        if (result.virtualBytes) {
          downloadBytes(result.virtualBytes, savedName, 'application/zip');
        }
        if (savedDocSnapshot.title !== doc.title) {
          setDocumentTitleSilent(savedDocSnapshot.title);
        }
        setCurrentFileName(savedName);
        markClean();
        await upsertRecentFile(
          result.filePath || savedName,
          savedDocSnapshot.title,
          JSON.stringify(savedDocSnapshot)
        );
        await clearAutosaveSession(doc.id);
        setRecoveryEntry(null);
        showToast(
          result.inPlace
            ? `Perubahan disimpan ke ${savedName}`
            : `Tersimpan di ${savedName}`
        );
        return true;
      } catch (err) {
        showToast(
          `Gagal menyimpan: ${err instanceof Error ? err.message : String(err)}`
        );
        return false;
      }
    },
    [doc, currentFileName, setDocumentTitleSilent, markClean, showToast]
  );

  const handleConfirmFallbackSaveAs = useCallback(async () => {
    const raw = saveAsFilenameDraft.trim() || buildSuggestedFfdFilename(doc.title);
    const finalTarget = raw.toLowerCase().endsWith('.ffd') ? raw : `${raw}.ffd`;
    const displayName = finalTarget.split(/[\\/]/).pop() || 'nodo-diagram.ffd';
    const derivedTitle = deriveProjectTitleFromFilename(displayName);
    const savedDoc =
      derivedTitle && derivedTitle !== doc.title ? { ...doc, title: derivedTitle } : doc;
    const assetBlobs = collectDocumentAssetBlobs(savedDoc);
    const zipBytes = packFfdArchive(savedDoc, assetBlobs);

    try {
      if (saveAsIsTauriPath && isTauriDesktopRuntime()) {
        await saveProjectToTauriPath(finalTarget, zipBytes);
      } else {
        downloadBytes(zipBytes, displayName, 'application/zip');
        setActiveFileBinding({ kind: 'virtual', name: displayName });
      }

      if (savedDoc.title !== doc.title) {
        setDocumentTitleSilent(savedDoc.title);
      }
      setCurrentFileName(displayName);
      markClean();
      await upsertRecentFile(finalTarget, savedDoc.title, JSON.stringify(savedDoc));
      await clearAutosaveSession(doc.id);
      setRecoveryEntry(null);
      setSaveAsModalOpen(false);
      showToast(`Tersimpan sebagai ${displayName}`);

      const postAction = postFallbackSaveActionRef.current;
      postFallbackSaveActionRef.current = null;
      if (postAction) postAction();
    } catch (err) {
      showToast(
        `Gagal menyimpan file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }, [
    saveAsFilenameDraft,
    saveAsIsTauriPath,
    doc,
    setDocumentTitleSilent,
    markClean,
    showToast,
  ]);

  const processOpenedFile = useCallback(
    async (file: File, preserveBinding = false) => {
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const text = await file.text();
          const parsed = migrateDocumentSchema(JSON.parse(text));
          handleLoadDocument(parsed, file.name, {}, false);
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const { document: unpacked, assetBlobs } = unpackFfdArchive(bytes);
          handleLoadDocument(unpacked, file.name, assetBlobs, preserveBinding);
        }
      } catch (err) {
        showToast(
          `Gagal membuka file: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
    [handleLoadDocument, showToast]
  );

  const handleTriggerOpenFile = useCallback(async () => {
    try {
      const picked = await openProjectFileWithPicker();
      if (picked.status === 'cancelled') return;
      if (picked.status === 'opened' && picked.file) {
        await processOpenedFile(picked.file, Boolean(picked.binding));
        return;
      }
    } catch (err) {
      showToast(
        `Gagal membuka dialog file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    openFileInputRef.current?.click();
  }, [processOpenedFile, showToast]);

  const executePendingCloseAction = useCallback(
    async (action: 'close-window' | 'new-doc' | 'open-file' | 'open-welcome') => {
      if (action === 'new-doc') {
        handleLoadDocument(createBlankDocument('Untitled Diagram'));
        return;
      }
      if (action === 'open-file') {
        await handleTriggerOpenFile();
        return;
      }
      if (action === 'open-welcome') {
        setWelcomeOpen(true);
        return;
      }
      if (action === 'close-window') {
        allowCloseRef.current = true;
        if (isTauriDesktopRuntime()) {
          try {
            const { getCurrentWindow } = await import('@tauri-apps/api/window');
            await getCurrentWindow().destroy();
            return;
          } catch {
            // fallback to window.close
          }
        }
        window.close();
      }
    },
    [handleLoadDocument, handleTriggerOpenFile]
  );

  const handleRequestNewDocument = useCallback(() => {
    if (dirtyRef.current) {
      setPendingCloseAction('new-doc');
      return;
    }
    handleLoadDocument(createBlankDocument('Untitled Diagram'));
  }, [handleLoadDocument]);

  const handleRequestOpenFile = useCallback(() => {
    if (dirtyRef.current) {
      setPendingCloseAction('open-file');
      return;
    }
    void handleTriggerOpenFile();
  }, [handleTriggerOpenFile]);

  const handleRequestOpenWelcome = useCallback(() => {
    if (dirtyRef.current) {
      setPendingCloseAction('open-welcome');
      return;
    }
    setWelcomeOpen(true);
  }, []);

  const handleNewWindow = useCallback(async () => {
    try {
      const mode = await openNewAppWindow();
      showToast(
        mode === 'tauri'
          ? 'Jendela Nodo baru dibuka'
          : 'Tab baru Nodo dibuka'
      );
    } catch (err) {
      showToast(
        `Gagal membuka jendela baru: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }, [showToast]);

  const handleConfirmSaveAndContinue = useCallback(async () => {
    const action = pendingCloseAction;
    if (!action) return;
    setPendingCloseAction(null);
    postFallbackSaveActionRef.current = () => {
      void executePendingCloseAction(action);
    };
    const savedImmediately = await handleSaveFfd(false);
    if (savedImmediately) {
      postFallbackSaveActionRef.current = null;
      await executePendingCloseAction(action);
    }
  }, [pendingCloseAction, handleSaveFfd, executePendingCloseAction]);

  const handleConfirmDiscardAndContinue = useCallback(async () => {
    const action = pendingCloseAction;
    if (!action) return;
    setPendingCloseAction(null);
    await executePendingCloseAction(action);
  }, [pendingCloseAction, executePendingCloseAction]);

  const handleOpenFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      await processOpenedFile(file, false);
    },
    [processOpenedFile]
  );

  const importAssetFile = useCallback(
    async (file: File, targetWorld?: { x: number; y: number }) => {
      try {
        const cx =
          targetWorld?.x ??
          (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
        const cy =
          targetWorld?.y ??
          (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
        const id = nextNodeId('img');

        if (file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml') {
          const rawSvg = await file.text();
          const parsed = parseCustomSvgShape(rawSvg);
          const svgBytes = new TextEncoder().encode(parsed.sanitizedSvg);
          const hash = computeContentHash(svgBytes);
          const cached = registerAssetBytes(
            hash,
            svgBytes,
            'image/svg+xml',
            parsed.width,
            parsed.height
          );
          const fitted = computeFittedImageSize(parsed.width, parsed.height, 280);
          const node = createShapeNodeFromDefinition('rounded', id, cx, cy);
          node.w = fitted.w;
          node.h = fitted.h;
          node.x = Math.round(cx - fitted.w / 2);
          node.y = Math.round(cy - fitted.h / 2);
          node.aspectLocked = true;
          node.style = {
            ...node.style,
            fill: 'transparent',
            fillType: 'image',
            stroke: 'transparent',
            strokeWidth: 0,
            cornerRadius: 0,
          };
          node.text = { ...node.text, content: '' };
          node.data = {
            domain: 'image',
            imageAssetHash: hash,
            importedSvgHash: hash,
            imageDataUrl: cached.dataUrl,
            mimeType: 'image/svg+xml',
            naturalWidth: parsed.width,
            naturalHeight: parsed.height,
            imageFit: 'contain',
            fileName: file.name,
            showCaption: false,
            customPaths: parsed.pathStrings,
          };
          const assetEntry = {
            hash,
            mimeType: 'image/svg+xml',
            path: `assets/${hash}.svg`,
            byteSize: svgBytes.byteLength,
            width: parsed.width,
            height: parsed.height,
          };
          dispatch(createAddNodesWithAssetsCommand([node], [assetEntry], 'Import SVG'));
          setSelection([id]);
          showToast(`SVG "${file.name}" diimpor (ter-sanitasi)`);
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const mimeType = file.type || 'image/png';
          const hash = computeContentHash(bytes);
          const cached = registerAssetBytes(hash, bytes, mimeType);
          const nat = await probeImageDimensions(cached.dataUrl);
          cached.width = nat.width;
          cached.height = nat.height;
          const fitted = computeFittedImageSize(nat.width, nat.height, 320);

          const node = createShapeNodeFromDefinition('rect', id, cx, cy);
          node.w = fitted.w;
          node.h = fitted.h;
          node.x = Math.round(cx - fitted.w / 2);
          node.y = Math.round(cy - fitted.h / 2);
          node.aspectLocked = true;
          node.style = {
            ...node.style,
            fill: 'transparent',
            fillType: 'image',
            stroke: '#CBD5E1',
            strokeWidth: 1,
            cornerRadius: 6,
          };
          node.text = { ...node.text, content: '' };
          node.data = {
            domain: 'image',
            imageAssetHash: hash,
            imageDataUrl: cached.dataUrl,
            mimeType,
            naturalWidth: nat.width,
            naturalHeight: nat.height,
            imageFit: 'contain',
            fileName: file.name || 'image.png',
            showCaption: false,
          };
          const ext = mimeTypeToExtension(mimeType);
          const assetEntry = {
            hash,
            mimeType,
            path: `assets/${hash}.${ext}`,
            byteSize: bytes.byteLength,
            width: nat.width,
            height: nat.height,
          };
          dispatch(createAddNodesWithAssetsCommand([node], [assetEntry], 'Import image'));
          setSelection([id]);
          showToast(`Gambar "${file.name || 'clipboard'}" (${nat.width}×${nat.height}) diimpor`);
        }
      } catch (err) {
        showToast(`Impor gagal: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [viewport, dispatch, setSelection, showToast]
  );

  const handleImportAssetChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      await importAssetFile(file);
    },
    [importAssetFile]
  );

  // Support Ctrl+V pasting screenshots / image files directly from OS clipboard onto canvas
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void importAssetFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [importAssetFile]);

  // Command Palette items (Actions + 41 Shapes + All Pages)
  const paletteItems = useMemo<PaletteItem[]>(() => {
    const lang = i18n.language === 'en' ? 'en' : 'id';
    const actions: PaletteItem[] = [
      { id: 'act-new-doc', group: 'action', label: 'Dokumen Baru (New Document)', onSelect: handleRequestNewDocument },
      { id: 'act-new-window', group: 'action', label: 'Jendela Baru (New Window)', shortcut: 'Ctrl+Shift+N', onSelect: () => void handleNewWindow() },
      { id: 'act-save', group: 'action', label: 'Save (.ffd)', shortcut: 'Ctrl+S', onSelect: () => void handleSaveFfd(false) },
      { id: 'act-save-as', group: 'action', label: 'Save As (.ffd)...', shortcut: 'Ctrl+Shift+S', onSelect: () => void handleSaveFfd(true) },
      { id: 'act-open', group: 'action', label: 'Open .ffd / .json File', shortcut: 'Ctrl+O', onSelect: handleRequestOpenFile },
      { id: 'act-export', group: 'action', label: 'Export SVG / PNG / PDF', shortcut: 'Ctrl+E', onSelect: () => setExportOpen(true) },
      { id: 'act-welcome', group: 'action', label: 'Open Welcome & Templates', onSelect: handleRequestOpenWelcome },
      { id: 'act-history', group: 'action', label: 'Open Version Snapshots', onSelect: () => setHistoryOpen(true) },
      { id: 'act-undo', group: 'action', label: 'Undo', shortcut: 'Ctrl+Z', onSelect: undo },
      { id: 'act-redo', group: 'action', label: 'Redo', shortcut: 'Ctrl+Y', onSelect: redo },
      { id: 'act-group', group: 'action', label: 'Group Selected Objects', shortcut: 'Ctrl+G', onSelect: handleGroup },
      { id: 'act-ungroup', group: 'action', label: 'Ungroup Selected Objects', shortcut: 'Ctrl+Shift+G', onSelect: handleUngroup },
      { id: 'act-fit', group: 'action', label: 'Fit to Page', shortcut: 'Ctrl+0', onSelect: handleFitPage },
      { id: 'act-find', group: 'action', label: 'Find & Replace Text', shortcut: 'Ctrl+F', onSelect: () => setFindOpen(true) },
      {
        id: 'act-addpage',
        group: 'action',
        label: 'Add New Page',
        shortcut: 'Ctrl+N',
        onSelect: handleAddPage,
      },
      {
        id: 'act-insert-line',
        group: 'action',
        label: 'Insert Line (Tool L)',
        shortcut: 'L',
        onSelect: () => setActiveTool('line'),
      },
      { id: 'act-theme', group: 'action', label: 'Cycle UI Theme (Light/Dark/System)', onSelect: cycleTheme },
      { id: 'act-minimap', group: 'action', label: 'Toggle Minimap', onSelect: () => setShowMinimap(!showMinimap) },
      { id: 'act-powertools', group: 'action', label: 'Power Tools (Mermaid / PlantUML / .drawio / SQL / CSV)', onSelect: () => setPowerToolsOpen(true) },
      {
        id: 'act-custom-shape',
        group: 'action',
        label: 'Custom Shape & Port Editor',
        onSelect: () => {
          setEditingCustomShape(null);
          setCustomShapeOpen(true);
        },
      },
      { id: 'act-layout-tb', group: 'action', label: 'Auto-Layout: Hierarchical (Top-Down)', onSelect: () => handleAutoLayout('hierarchical-tb') },
      { id: 'act-layout-lr', group: 'action', label: 'Auto-Layout: Hierarchical (Left-Right)', onSelect: () => handleAutoLayout('hierarchical-lr') },
      { id: 'act-layout-tree', group: 'action', label: 'Auto-Layout: Tree', onSelect: () => handleAutoLayout('tree') },
      { id: 'act-layout-radial', group: 'action', label: 'Auto-Layout: Radial', onSelect: () => handleAutoLayout('radial') },
      { id: 'act-layout-organic', group: 'action', label: 'Auto-Layout: Organic (Force-Directed)', onSelect: () => handleAutoLayout('organic') },
      { id: 'act-layout-grid', group: 'action', label: 'Auto-Layout: Grid', onSelect: () => handleAutoLayout('grid') },
      { id: 'act-autotidy', group: 'action', label: 'Auto-Tidy Connectors', onSelect: handleAutoTidy },
      { id: 'act-bench', group: 'action', label: 'Load 2,000 Shape Stress Benchmark', onSelect: handleLoadBenchmark },
    ];

    const pageItems: PaletteItem[] = doc.pages.map((pg) => ({
      id: `pg-${pg.id}`,
      group: 'page',
      label: `Page: ${pg.name}`,
      keywords: pg.name,
      onSelect: () => {
        dispatch(createSwitchPageCommand(pg.id));
        clearSelection();
      },
    }));

    const shapeItems: PaletteItem[] = SHAPE_DEFINITIONS.map((def) => ({
      id: `shp-${def.type}`,
      group: 'shape',
      label: `Insert ${lang === 'id' ? def.labelId : def.labelEn}`,
      keywords: `${def.type} ${def.category} ${def.labelId} ${def.labelEn}`,
      onSelect: () => handleInsertShapeAtCenter(def.type),
    }));

    return [...actions, ...pageItems, ...shapeItems];
  }, [
    i18n.language,
    undo,
    redo,
    handleGroup,
    handleUngroup,
    handleFitPage,
    dispatch,
    clearSelection,
    cycleTheme,
    showMinimap,
    setShowMinimap,
    handleLoadBenchmark,
    handleAutoLayout,
    handleAutoTidy,
    libraryVersion,
    doc.pages,
    handleInsertShapeAtCenter,
  ]);

  // Global keyboard shortcuts (PRD 4.13 complete set)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = Boolean(
        target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      );
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'n') {
        e.preventDefault();
        if (e.shiftKey) void handleNewWindow();
        else handleAddPage();
        return;
      }
      if (mod && key === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        void handleSaveFfd(e.shiftKey);
        return;
      }
      if (mod && key === 'o') {
        e.preventDefault();
        handleRequestOpenFile();
        return;
      }
      if (mod && key === 'e') {
        e.preventDefault();
        setExportOpen(true);
        return;
      }
      if (mod && key === 'p') {
        e.preventDefault();
        printDiagram(doc, { area: 'page', activePage, selectedIds });
        return;
      }
      if (mod && (key === 'f' || key === 'h')) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        setLeftOpen((v) => !v);
        return;
      }

      if (isInput) return;

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && key === 'a') {
        e.preventDefault();
        const unlocked = scene.shapes
          .filter((s) => !s.locked && !scene.nodeLayerMap.get(s.id)?.locked)
          .map((s) => s.id);
        setSelection(unlocked);
        return;
      }
      if (mod && key === 'c' && !e.altKey) {
        e.preventDefault();
        handleCopy();
        return;
      }
      if (mod && key === 'x') {
        e.preventDefault();
        handleCopy();
        handleDelete();
        return;
      }
      if (mod && key === 'v' && !e.altKey) {
        e.preventDefault();
        handlePaste(e.shiftKey);
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        handleDuplicate();
        return;
      }
      if (mod && (key === 'g' || e.code === 'KeyG')) {
        e.preventDefault();
        if (e.shiftKey) handleUngroup();
        else handleGroup();
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleZoomBy(1.15);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        handleZoomBy(0.87);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        handleFitPage();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'F2') && !mod && !editingNodeId) {
        if (e.key === 'Enter' && target?.tagName === 'BUTTON') return;
        const anyModalOpen =
          paletteOpen ||
          findOpen ||
          welcomeOpen ||
          exportOpen ||
          historyOpen ||
          helpOpen ||
          powerToolsOpen ||
          customShapeOpen;
        if (!anyModalOpen) {
          if (selectedConnector && !selectedConnector.locked) {
            e.preventDefault();
            setEditingNodeId(selectedConnector.id);
            return;
          }
          if (singleShape && !singleShape.locked) {
            e.preventDefault();
            setEditingNodeId(singleShape.id);
            return;
          }
          if (selectedContainer && !selectedContainer.locked) {
            e.preventDefault();
            setEditingNodeId(selectedContainer.id);
            return;
          }
        }
      }
      if (e.key === 'Tab' && singleShape && !singleShape.locked) {
        e.preventDefault();
        const newShapeId = nextNodeId('shape');
        const newConnId = nextNodeId('conn');
        dispatch(
          createQuickCreateConnectedShapeCommand(
            singleShape,
            'E',
            newShapeId,
            newConnId
          )
        );
        setSelection([newShapeId]);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDelete();
        }
        return;
      }
      if (key === 'v' && !mod) {
        setActiveTool('select');
        return;
      }
      if (key === 'h' && !mod) {
        setActiveTool('pan');
        return;
      }
      if (key === 'c' && !mod) {
        setActiveTool('connector');
        return;
      }
      if (key === 'l' && !mod) {
        setActiveTool('line');
        return;
      }
      if (key === 't' && !mod) {
        setActiveTool('text');
        return;
      }
      if (e.key === 'F1' || (e.key === '?' && !mod)) {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setActiveTool('select');
        setPaletteOpen(false);
        setFindOpen(false);
        setHelpOpen(false);
        setPowerToolsOpen(false);
        setCustomShapeOpen(false);
        setMoreMenuOpen(false);
        clearSelection();
        return;
      }
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        selectedIds.length > 0
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        dispatch(createMoveNodesCommand(selectedIds, dx, dy));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    doc,
    activePage,
    scene,
    setSelection,
    handleCopy,
    handleDelete,
    handlePaste,
    handleDuplicate,
    handleGroup,
    handleUngroup,
    dispatch,
    selectedIds,
    handleZoomBy,
    handleFitPage,
    singleShape,
    selectedConnector,
    selectedContainer,
    editingNodeId,
    setEditingNodeId,
    paletteOpen,
    findOpen,
    welcomeOpen,
    exportOpen,
    historyOpen,
    helpOpen,
    powerToolsOpen,
    customShapeOpen,
    handleSaveFfd,
    handleRequestOpenFile,
    handleAddPage,
    handleNewWindow,
    setActiveTool,
    clearSelection,
  ]);

  const hasDroppedProjectFile = useCallback((dt: DataTransfer | null): boolean => {
    if (!dt) return false;
    if (
      dt.types.includes('application/x-flowforge-shape') ||
      dt.types.includes('application/x-flowforge-container')
    ) {
      return false;
    }
    if (dt.items && dt.items.length > 0) {
      const anyFile = Array.from(dt.items).some((it) => it.kind === 'file');
      if (!anyFile) return false;
      const anyImage = Array.from(dt.items).some((it) => it.type.startsWith('image/'));
      if (anyImage) return false;
      return true;
    }
    return dt.types.includes('Files');
  }, []);

  const handleWindowDragEnter = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!hasDroppedProjectFile(e.dataTransfer)) return;
      fileDropDepthRef.current += 1;
      setFileDropActive(true);
    },
    [hasDroppedProjectFile]
  );

  const handleWindowDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!hasDroppedProjectFile(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    [hasDroppedProjectFile]
  );

  const handleWindowDragLeave = useCallback(() => {
    if (fileDropDepthRef.current > 0) {
      fileDropDepthRef.current -= 1;
      if (fileDropDepthRef.current === 0) setFileDropActive(false);
    }
  }, []);

  const handleWindowDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      fileDropDepthRef.current = 0;
      setFileDropActive(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const docFile = Array.from(files).find((f) => /\.(ffd|json)$/i.test(f.name));
      if (docFile) {
        e.preventDefault();
        void processOpenedFile(docFile, false);
      }
    },
    [processOpenedFile]
  );

  return (
    <div
      onDragEnter={handleWindowDragEnter}
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
      className="relative flex h-screen w-screen flex-col bg-app text-ink"
    >
      {/* Title Bar (44px) — Minimalist & Uniform */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-panel px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-control transition-colors hover:bg-app ${
              leftOpen ? 'text-ink' : 'text-muted hover:text-ink'
            }`}
            title="Toggle Library (Ctrl+\)"
            aria-label="Toggle Library Panel"
            aria-pressed={leftOpen}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <div className="flex shrink-0 items-center gap-1.5" title={t('app.name')}>
            <img
              src="/nodo-logo.png"
              alt="Nodo"
              className="h-6 w-6 shrink-0 rounded-control object-contain"
            />
            <span className="hidden text-xs font-bold tracking-tight text-ink sm:inline">
              {t('app.name')}
            </span>
          </div>

          <div className="hidden h-4 w-px shrink-0 bg-border md:block" />

          <div className="hidden md:flex">
            <DesktopMenuBar
              onNewDocument={handleRequestNewDocument}
              onNewWindow={() => void handleNewWindow()}
              onOpenWelcome={handleRequestOpenWelcome}
              onOpenFile={handleRequestOpenFile}
              onSave={() => void handleSaveFfd(false)}
              onSaveAs={() => void handleSaveFfd(true)}
              onOpenHistory={() => setHistoryOpen(true)}
              onOpenExport={() => setExportOpen(true)}
              onPrint={() => printDiagram(doc, { area: 'page', activePage, selectedIds })}
              autoSaveEnabled={autoSaveEnabled}
              onToggleAutoSave={(enabled) => {
                setAutoSaveEnabled(enabled);
                showToast(
                  enabled ? 'Auto-Save diaktifkan' : 'Auto-Save dinonaktifkan'
                );
              }}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              hasSelection={selectedIds.length > 0}
              hasClipboard={clipboard.length > 0}
              onUndo={undo}
              onRedo={redo}
              onCut={() => {
                handleCopy();
                handleDelete();
              }}
              onCopy={handleCopy}
              onPaste={() => handlePaste(false)}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onSelectAll={() => {
                const unlocked = scene.shapes
                  .filter((s) => !s.locked && !scene.nodeLayerMap.get(s.id)?.locked)
                  .map((s) => s.id);
                setSelection(unlocked);
              }}
              onOpenFind={() => setFindOpen(true)}
              onAddPage={handleAddPage}
              onInsertTextTool={() => setActiveTool('text')}
              onInsertConnectorTool={() => setActiveTool('connector')}
              onInsertLine={(preset) => handleInsertLineAtCenter(preset)}
              onImportAsset={() => importAssetInputRef.current?.click()}
              onOpenCustomShape={() => {
                setEditingCustomShape(null);
                setCustomShapeOpen(true);
              }}
              onOpenPowerTools={() => setPowerToolsOpen(true)}
              selectedShapeCount={selectedShapes.length}
              alignUnitCount={alignUnitCount}
              canGroup={canGroup}
              canUngroup={hasGroupedSelection}
              anyLocked={anySelectedLocked}
              onAlign={(mode) => dispatch(createAlignNodesCommand(selectedIds, mode))}
              onDistribute={(axis) =>
                dispatch(createDistributeNodesCommand(selectedIds, axis))
              }
              onSameSize={() => dispatch(createSameSizeNodesCommand(selectedIds, 'both'))}
              onGroup={handleGroup}
              onUngroup={handleUngroup}
              onBringToFront={() => dispatch(createArrangeNodesCommand(selectedIds, 'front'))}
              onSendToBack={() => dispatch(createArrangeNodesCommand(selectedIds, 'back'))}
              onToggleLock={() =>
                dispatch(createSetNodesLockedCommand(selectedIds, !anySelectedLocked))
              }
              onAutoTidy={handleAutoTidy}
              leftOpen={leftOpen}
              rightOpen={rightOpen}
              showMinimap={showMinimap}
              gridVisible={Boolean(activePage?.grid.visible)}
              gridSnap={Boolean(activePage?.grid.snap)}
              smartGuides={smartGuidesEnabled}
              onZoomIn={() => handleZoomBy(1.15)}
              onZoomOut={() => handleZoomBy(0.87)}
              onZoomReset={() => setViewport((prev) => ({ ...prev, zoom: 1 }))}
              onFitPage={handleFitPage}
              onFitSelection={handleFitSelection}
              onToggleLeft={() => setLeftOpen((v) => !v)}
              onToggleRight={() => setRightOpen((v) => !v)}
              onToggleMinimap={() => setShowMinimap(!showMinimap)}
              onToggleGrid={() =>
                activePage &&
                dispatch(createUpdateGridCommand({ visible: !activePage.grid.visible }))
              }
              onToggleSnap={() =>
                activePage &&
                dispatch(createUpdateGridCommand({ snap: !activePage.grid.snap }))
              }
              onToggleGuides={() => setSmartGuidesEnabled(!smartGuidesEnabled)}
              onCycleTheme={cycleTheme}
              onOpenShortcuts={() => setHelpOpen(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              onLoadBenchmark={handleLoadBenchmark}
            />
          </div>

          <div className="hidden h-4 w-px shrink-0 bg-border sm:block" />

          {editingDocTitle ? (
            <input
              autoFocus
              type="text"
              aria-label="Document Title"
              value={docTitleDraft}
              onChange={(e) => setDocTitleDraft(e.target.value)}
              onBlur={(e) => commitDocTitle(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitDocTitle(e.currentTarget.value);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingDocTitle(false);
                }
              }}
              className="h-7 w-44 rounded-control border border-primary bg-app px-2 text-xs font-semibold text-ink focus:outline-none sm:w-52"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDocTitleDraft(doc.title);
                setEditingDocTitle(true);
              }}
              title={
                currentFileName
                  ? `${t('toolbar.renameDocumentHint')} · File: ${currentFileName}`
                  : t('toolbar.renameDocumentHint')
              }
              className="group flex h-7 max-w-[200px] items-center gap-1.5 rounded-control px-1.5 text-left transition-colors hover:bg-app"
            >
              <span className="truncate text-xs font-semibold text-ink">{doc.title}</span>
              {dirty && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                  aria-label="Unsaved changes"
                />
              )}
              <Pencil className="h-3 w-3 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          )}

          <div className="hidden h-4 w-px shrink-0 bg-border sm:block" />

          <select
            aria-label="Diagram Mode"
            value={doc.diagramMode ?? 'general'}
            onChange={(e) =>
              dispatch(createSetDiagramModeCommand(e.target.value as DiagramMode))
            }
            className="h-7 rounded-control border border-transparent bg-app px-2 text-xs font-medium text-ink transition-colors hover:border-border focus:border-primary focus:outline-none"
          >
            {DIAGRAM_MODE_CONFIGS.map((cfg) => (
              <option key={cfg.mode} value={cfg.mode}>
                {i18n.language === 'en' ? cfg.labelEn : cfg.labelId}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          {/* Quick Save button (shows dirty highlight; Open / Save As / Home live cleanly in File menu) */}
          <button
            type="button"
            onClick={() => void handleSaveFfd(false)}
            title={
              currentFileName
                ? `Simpan ke ${currentFileName} (Ctrl+S)`
                : `${t('toolbar.save')}`
            }
            aria-label={t('toolbar.save')}
            className={`flex h-7 w-7 items-center justify-center rounded-control transition-colors hover:bg-app ${
              dirty ? 'bg-primary-soft text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title={t('toolbar.commandPalette')}
            className="hidden h-7 items-center gap-1.5 rounded-control bg-app px-2.5 text-xs text-muted transition-colors hover:text-ink md:flex"
          >
            <Command className="h-3 w-3" />
            <span className="font-mono text-[10px]">Ctrl+K</span>
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Single Primary CTA: Export */}
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            title={t('toolbar.export')}
            className="flex h-7 items-center gap-1.5 rounded-control bg-primary px-2.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ekspor</span>
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Quick Theme Toggle */}
          <button
            type="button"
            onClick={cycleTheme}
            className="flex h-7 w-7 items-center justify-center rounded-control text-muted transition-colors hover:bg-app hover:text-ink"
            title={`${t('toolbar.theme')}: ${uiThemeMode}`}
            aria-label="Switch UI Theme"
          >
            {uiThemeMode === 'system' ? (
              <Monitor className="h-3.5 w-3.5" />
            ) : isDark ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Preferences Popover (Language & UI Scale only — zero overlap with File/Help menus) */}
          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              title="Preferensi (Bahasa & Skala UI)"
              aria-label={t('toolbar.more')}
              aria-expanded={moreMenuOpen}
              className={`flex h-7 w-7 items-center justify-center rounded-control transition-colors hover:bg-app ${
                moreMenuOpen ? 'bg-app text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-9 z-40 w-52 rounded-card border border-border bg-panel p-2 text-xs shadow-dialog"
              >
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted">
                    <Globe className="h-3.5 w-3.5" />
                    {t('toolbar.language')}
                  </span>
                  <div className="flex rounded-control bg-app p-0.5 text-[11px]">
                    {(['id', 'en'] as const).map((lng) => (
                      <button
                        key={lng}
                        type="button"
                        onClick={() => void i18n.changeLanguage(lng)}
                        className={`rounded px-2 py-0.5 font-medium ${
                          i18n.language === lng
                            ? 'bg-panel text-primary shadow-sm'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {lng.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between px-2 py-1">
                  <span className="whitespace-nowrap text-[11px] text-muted">{t('toolbar.uiScale')}</span>
                  <select
                    aria-label="UI Scale"
                    value={uiScale}
                    onChange={(e) => setUiScale(Number(e.target.value))}
                    className="h-6 rounded-control border border-border bg-app px-1.5 font-mono text-[11px]"
                  >
                    <option value={1}>100%</option>
                    <option value={1.15}>115%</option>
                    <option value={1.3}>130%</option>
                    <option value={1.5}>150%</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className={`flex h-7 w-7 items-center justify-center rounded-control transition-colors hover:bg-app ${
              rightOpen ? 'text-ink' : 'text-muted hover:text-ink'
            }`}
            title="Toggle Inspector"
            aria-label="Toggle Inspector Panel"
            aria-pressed={rightOpen}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Toolbar (40px) — Minimalist, Uniform 28px Controls */}
      <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-panel px-3">
        {/* Segmented Drawing Tools Pill */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-control bg-app p-0.5">
          <button
            type="button"
            title={t('toolbar.select')}
            onClick={() => setActiveTool('select')}
            className={`flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors ${
              activeTool === 'select'
                ? 'bg-panel text-primary shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('toolbar.connector')}
            onClick={() => setActiveTool('connector')}
            className={`flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors ${
              activeTool === 'connector'
                ? 'bg-panel text-primary shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Spline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('toolbar.line')}
            onClick={() => setActiveTool('line')}
            className={`flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors ${
              activeTool === 'line'
                ? 'bg-panel text-primary shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Minus className="h-3.5 w-3.5 -rotate-45" />
          </button>
          <button
            type="button"
            title={t('toolbar.text')}
            onClick={() => setActiveTool('text')}
            className={`flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors ${
              activeTool === 'text'
                ? 'bg-panel text-primary shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Type className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('toolbar.pan')}
            onClick={() => setActiveTool('pan')}
            className={`flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors ${
              activeTool === 'pan'
                ? 'bg-panel text-primary shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Hand className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mx-1.5 h-4 w-px shrink-0 bg-border" />

        {/* Undo / Redo with exact action label tooltips */}
        <button
          type="button"
          title={undoTooltip}
          aria-label={undoTooltip}
          onClick={undo}
          disabled={history.past.length === 0}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={redoTooltip}
          aria-label={redoTooltip}
          onClick={redo}
          disabled={history.future.length === 0}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1.5 h-4 w-px shrink-0 bg-border" />

        {/* Object Actions */}
        <button
          type="button"
          title={`${t('toolbar.duplicate')} (Ctrl+D)`}
          onClick={handleDuplicate}
          disabled={selectedIds.length === 0}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={`${t('toolbar.group')} (Ctrl+G)`}
          onClick={handleGroup}
          disabled={!canGroup}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <Group className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={`${t('toolbar.ungroup')} (Ctrl+Shift+G)`}
          onClick={handleUngroup}
          disabled={!hasGroupedSelection}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-control transition-colors hover:bg-app disabled:opacity-30 ${
            hasGroupedSelection ? 'bg-primary-soft text-primary' : 'text-ink'
          }`}
        >
          <Ungroup className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={anySelectedLocked ? t('toolbar.unlock') : t('toolbar.lock')}
          onClick={() =>
            dispatch(createSetNodesLockedCommand(selectedIds, !anySelectedLocked))
          }
          disabled={selectedIds.length === 0}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          {anySelectedLocked ? (
            <Unlock className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          title={`${t('toolbar.delete')} (Del)`}
          onClick={handleDelete}
          disabled={selectedIds.length === 0}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-danger transition-colors hover:bg-app disabled:opacity-30"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1.5 h-4 w-px shrink-0 bg-border" />

        {/* Object Alignment & Distribution (1 unit = vs Page, 2+ units = between objects/groups) */}
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Left (Terhadap Halaman)' : 'Object Align Left'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'left'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignStartVertical className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Center (Terhadap Halaman)' : 'Object Align Center'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'center'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignCenterVertical className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Right (Terhadap Halaman)' : 'Object Align Right'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'right'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignEndVertical className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Top (Terhadap Halaman)' : 'Object Align Top'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'top'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignStartHorizontal className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Middle (Terhadap Halaman)' : 'Object Align Middle'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'middle'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignCenterHorizontal className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={alignUnitCount <= 1 ? 'Object Align Bottom (Terhadap Halaman)' : 'Object Align Bottom'}
          disabled={selectedShapes.length < 1}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'bottom'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignEndHorizontal className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Distribute Horizontal"
          disabled={alignUnitCount < 3}
          onClick={() => dispatch(createDistributeNodesCommand(selectedIds, 'horizontal'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignHorizontalDistributeCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Distribute Vertical"
          disabled={alignUnitCount < 3}
          onClick={() => dispatch(createDistributeNodesCommand(selectedIds, 'vertical'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <AlignVerticalDistributeCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Same Size"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createSameSizeNodesCommand(selectedIds, 'both'))}
          className="flex h-7 shrink-0 items-center rounded-control px-1.5 font-mono text-[10px] font-medium text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          =W/H
        </button>

        <div className="mx-1.5 h-4 w-px shrink-0 bg-border" />

        {/* Z-Order */}
        <button
          type="button"
          title="Bring to Front"
          disabled={selectedIds.length === 0}
          onClick={() => dispatch(createArrangeNodesCommand(selectedIds, 'front'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <ArrowUpToLine className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Send to Back"
          disabled={selectedIds.length === 0}
          onClick={() => dispatch(createArrangeNodesCommand(selectedIds, 'back'))}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-app disabled:opacity-30"
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1.5 h-4 w-px shrink-0 bg-border" />

        {/* Auto-Layout & Tidy unified dropdown (Power Tools lives in Insert menu, Minimap in View menu) */}
        <select
          aria-label="Auto-Layout"
          value=""
          onChange={(e) => {
            const val = e.target.value;
            if (val === '__tidy__') {
              handleAutoTidy();
            } else if (val) {
              handleAutoLayout(val as AutoLayoutAlgorithm);
            }
          }}
          title="Auto-Layout & Rapikan Konektor"
          className="h-7 shrink-0 rounded-control border border-transparent bg-app px-2 text-[11px] font-medium text-ink transition-colors hover:border-border focus:border-primary focus:outline-none"
        >
          <option value="" disabled>
            Auto-Layout ▾
          </option>
          <option value="hierarchical-tb">Hierarchical (Top-Down)</option>
          <option value="hierarchical-lr">Hierarchical (Left-Right)</option>
          <option value="tree">Tree</option>
          <option value="radial">Radial</option>
          <option value="organic">Organic (Force)</option>
          <option value="grid">Grid</option>
          <option value="__tidy__">Rapikan Konektor (Tidy)</option>
        </select>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={selectedShapes.length === 0}
            onClick={handleFitSelection}
            title={t('toolbar.fitSelection')}
            className="hidden h-7 items-center whitespace-nowrap rounded-control px-2 text-[11px] font-medium text-muted transition-colors hover:bg-app hover:text-ink disabled:opacity-30 md:flex"
          >
            {t('toolbar.fitSelection')}
          </button>
        </div>
      </div>

      {/* Crash Recovery Banner (PRD 4.11) — Positioned cleanly below Toolbar */}
      {recoveryEntry && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-warning/40 bg-warning/15 px-3 py-1.5 text-xs"
        >
          <span className="min-w-0 truncate">
            Ditemukan sesi autosave tak tersimpan: <strong>{recoveryEntry.title}</strong> (
            {new Date(recoveryEntry.savedAt).toLocaleTimeString()}).
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                handleLoadDocument(parseDocumentFromJson(recoveryEntry.payloadJson));
                setRecoveryEntry(null);
              }}
              className="rounded-control bg-warning px-2.5 py-1 font-medium text-slate-950 hover:opacity-90"
            >
              Pulihkan
            </button>
            <button
              type="button"
              onClick={() => {
                void clearAutosaveSession(recoveryEntry.docId);
                setRecoveryEntry(null);
              }}
              className="rounded-control border border-border bg-panel px-2 py-1 hover:bg-app"
            >
              Abaikan
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Pane Workspace (smoothly animated collapsible & resizable sidebars) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <aside
          aria-hidden={!leftOpen}
          className={`relative z-20 flex shrink-0 flex-col overflow-hidden bg-panel max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-dialog ${
            resizingSide === 'left'
              ? ''
              : 'transition-[width,opacity] duration-200 ease-out'
          } ${
            leftOpen
              ? 'border-r border-border opacity-100'
              : 'pointer-events-none border-r-0 opacity-0'
          }`}
          style={{ width: leftOpen ? leftWidth : 0 }}
        >
          <div
            className="flex h-full min-h-0 shrink-0 flex-col p-2.5"
            style={{ width: leftWidth }}
          >
            <div className="mb-2.5 grid grid-cols-3 rounded-control bg-app p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLeftTab('library')}
                className={`rounded-[5px] py-1 font-medium ${
                  leftTab === 'library' ? 'bg-panel text-primary shadow-sm' : 'text-muted'
                }`}
              >
                {t('library.tabLibrary')}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('layers')}
                className={`rounded-[5px] py-1 font-medium ${
                  leftTab === 'layers' ? 'bg-panel text-primary shadow-sm' : 'text-muted'
                }`}
              >
                {t('library.tabLayers')}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('pages')}
                className={`rounded-[5px] py-1 font-medium ${
                  leftTab === 'pages' ? 'bg-panel text-primary shadow-sm' : 'text-muted'
                }`}
              >
                {t('library.tabPages')}
              </button>
            </div>

            {leftTab === 'library' ? (
              <ShapeLibraryPanel
                diagramMode={doc.diagramMode}
                onInsertAtCenter={handleInsertShapeAtCenter}
                onInsertContainerAtCenter={handleInsertContainerAtCenter}
                onInsertLineAtCenter={handleInsertLineAtCenter}
                onOpenCustomShapeEditor={() => {
                  setEditingCustomShape(null);
                  setCustomShapeOpen(true);
                }}
                onEditCustomShape={(record, scope) => {
                  setEditingCustomShape({ record, scope });
                  setCustomShapeOpen(true);
                }}
                onDeleteCustomShape={handleDeleteCustomShape}
                refreshKey={libraryVersion}
              />
            ) : leftTab === 'layers' ? (
              <LayersManagerPanel activePage={activePage} />
            ) : (
              <PagesManagerPanel doc={doc} />
            )}
          </div>

          {/* Minimalist Left Sidebar Resize Handle */}
          {leftOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Library Sidebar"
              title="Drag untuk ubah lebar · Double-click untuk reset (240px)"
              onPointerDown={(e) => startSidebarResize('left', e)}
              onDoubleClick={() => resetSidebarWidth('left')}
              className={`group absolute inset-y-0 right-0 z-30 w-1.5 cursor-col-resize select-none ${
                resizingSide === 'left' ? 'bg-primary/25' : ''
              }`}
            >
              <div
                className={`ml-auto h-full w-0.5 transition-colors ${
                  resizingSide === 'left'
                    ? 'bg-primary'
                    : 'bg-transparent group-hover:bg-primary/70'
                }`}
              />
            </div>
          )}
        </aside>

        {/* Center Multi-Layer Canvas */}
        <main className="min-w-0 flex-1">
          <CanvasWorkspace
            isDark={isDark}
            onTelemetry={setTelemetry}
            onViewportContainerSize={handleViewportContainerSize}
            onCopy={handleCopy}
            onPaste={handlePaste}
            onDuplicate={handleDuplicate}
            onDropImageFile={(file, pt) => void importAssetFile(file, pt)}
            onDropDocumentFile={(file) => void processOpenedFile(file, false)}
          />
        </main>

        {/* Right Panel (Smoothly Collapsible & Resizable): Property Inspector + Telemetry */}
        <aside
          aria-hidden={!rightOpen}
          className={`relative z-20 flex shrink-0 flex-col overflow-hidden bg-panel max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-dialog ${
            resizingSide === 'right'
              ? ''
              : 'transition-[width,opacity] duration-200 ease-out'
          } ${
            rightOpen
              ? 'border-l border-border opacity-100'
              : 'pointer-events-none border-l-0 opacity-0'
          }`}
          style={{ width: rightOpen ? rightWidth : 0 }}
        >
          {/* Minimalist Right Inspector Resize Handle */}
          {rightOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Inspector Sidebar"
              title="Drag untuk ubah lebar · Double-click untuk reset (280px)"
              onPointerDown={(e) => startSidebarResize('right', e)}
              onDoubleClick={() => resetSidebarWidth('right')}
              className={`group absolute inset-y-0 left-0 z-30 w-1.5 cursor-col-resize select-none ${
                resizingSide === 'right' ? 'bg-primary/25' : ''
              }`}
            >
              <div
                className={`mr-auto h-full w-0.5 transition-colors ${
                  resizingSide === 'right'
                    ? 'bg-primary'
                    : 'bg-transparent group-hover:bg-primary/70'
                }`}
              />
            </div>
          )}

          <div
            className="flex h-full min-h-0 shrink-0 flex-col overflow-y-auto p-3"
            style={{ width: rightWidth }}
          >
            <PropertyInspector
              doc={doc}
              activePage={activePage}
              shapeMap={scene.shapeMap}
              selectedIds={selectedIds}
              selectedShapes={selectedShapes}
              selectedConnector={selectedConnector}
              selectedConnectors={selectedConnectors}
              selectedContainer={selectedContainer}
              alignUnitCount={alignUnitCount}
            />

            <div className="my-4 h-px bg-border" />

            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              <Activity className="h-3.5 w-3.5 text-primary" />
              {t('panels.telemetry')}
            </div>
            <dl className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
              <div className="rounded-control border border-border p-1.5">
                <dt className="font-sans text-[10px] text-muted">{t('metrics.frameTime')}</dt>
                <dd className="font-semibold text-success">
                  {telemetry.frameTimeMs.toFixed(2)} ms
                </dd>
              </div>
              <div className="rounded-control border border-border p-1.5">
                <dt className="font-sans text-[10px] text-muted">{t('metrics.workerRoute')}</dt>
                <dd className="font-semibold">
                  {telemetry.workerRouteMs === null
                    ? '—'
                    : `${telemetry.workerRouteMs.toFixed(1)} ms`}
                </dd>
              </div>
              <div className="rounded-control border border-border p-1.5">
                <dt className="font-sans text-[10px] text-muted">{t('metrics.visibleNodes')}</dt>
                <dd className="font-semibold">
                  {telemetry.visibleShapes}s/{telemetry.visibleConnectors}c
                </dd>
              </div>
              <div className="rounded-control border border-border p-1.5">
                <dt className="font-sans text-[10px] text-muted">{t('metrics.historyDepth')}</dt>
                <dd className="font-semibold">
                  {history.past.length}/{history.maxSteps}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>

      {/* Status Bar (32px) with Inline-Rename Page Tabs, Contextual Hint & Ergonomic Zoom */}
      <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-border bg-panel px-2.5 text-xs text-muted">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {doc.pages.map((pg) => {
            const isActive = pg.id === (doc.activePageId ?? doc.pages[0]?.id);
            const isRenaming = editingPageId === pg.id;
            if (isRenaming) {
              return (
                <input
                  key={pg.id}
                  autoFocus
                  type="text"
                  aria-label="Rename Page"
                  value={pageNameDraft}
                  onChange={(e) => setPageNameDraft(e.target.value)}
                  onBlur={(e) => commitPageRename(pg.id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitPageRename(pg.id, e.currentTarget.value);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingPageId(null);
                    }
                  }}
                  className="h-6 w-28 shrink-0 rounded-control border border-primary bg-app px-2 text-xs font-medium text-ink focus:outline-none"
                />
              );
            }
            return (
              <div
                key={pg.id}
                className={`group flex h-6 shrink-0 items-center gap-0.5 rounded-control px-2 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-primary-soft text-primary'
                    : 'hover:bg-app hover:text-ink'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!isActive) {
                      dispatch(createSwitchPageCommand(pg.id));
                      clearSelection();
                    }
                  }}
                  onDoubleClick={() => {
                    setPageNameDraft(pg.name);
                    setEditingPageId(pg.id);
                  }}
                  title={t('status.renamePageHint')}
                  className="max-w-[120px] truncate"
                >
                  {pg.name}
                </button>
                {doc.pages.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      dispatch(createDeletePageCommand(pg.id));
                      clearSelection();
                    }}
                    title={t('status.deletePage')}
                    aria-label={`${t('status.deletePage')} ${pg.name}`}
                    className="ml-0.5 flex h-4 w-4 items-center justify-center rounded opacity-0 transition-opacity hover:bg-danger/15 hover:text-danger group-hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleAddPage}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control hover:bg-app hover:text-primary"
            title="Tambah halaman baru (Ctrl+N)"
            aria-label="Add Page"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {selectedIds.length > 0 && (
            <span className="ml-1.5 shrink-0 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
              {t('status.selectedCount', { count: selectedIds.length })}
            </span>
          )}
        </div>

        {/* Contextual 1-line workflow hint */}
        <div
          className="hidden min-w-0 flex-1 truncate text-center text-[11px] text-muted xl:block"
          title={contextualHint}
        >
          {contextualHint}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !autoSaveEnabled;
              setAutoSaveEnabled(next);
              showToast(next ? 'Auto-Save diaktifkan' : 'Auto-Save dinonaktifkan');
            }}
            title={
              autoSaveEnabled
                ? `Auto-Save aktif${lastAutosaveAt ? ` · Terakhir ${new Date(lastAutosaveAt).toLocaleTimeString()}` : ''} (Klik untuk nonaktifkan)`
                : 'Auto-Save nonaktif (Klik untuk aktifkan)'
            }
            className={`hidden h-6 items-center gap-1 whitespace-nowrap rounded-control px-1.5 text-[11px] transition-colors md:flex ${
              autoSaveEnabled ? 'text-success hover:bg-app' : 'text-muted hover:bg-app hover:text-ink'
            }`}
          >
            <Clock className="h-3 w-3" />
            <span className="hidden xl:inline">
              {autoSaveEnabled ? 'Auto-Save' : 'Auto Off'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSmartGuidesEnabled(!smartGuidesEnabled)}
            title={t('status.guides')}
            className={`hidden h-6 items-center gap-1 rounded-control px-1.5 text-[11px] transition-colors sm:flex ${
              smartGuidesEnabled ? 'bg-primary-soft text-primary' : 'hover:bg-app hover:text-ink'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span className="hidden lg:inline">{t('status.guides')}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              activePage &&
              dispatch(createUpdateGridCommand({ visible: !activePage.grid.visible }))
            }
            title={t('status.grid')}
            className={`flex h-6 items-center gap-1 rounded-control px-1.5 text-[11px] transition-colors ${
              activePage?.grid.visible ? 'bg-primary-soft text-primary' : 'hover:bg-app hover:text-ink'
            }`}
          >
            <Grid className="h-3 w-3" />
            <span className="hidden md:inline">{t('status.grid')}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              activePage &&
              dispatch(createUpdateGridCommand({ snap: !activePage.grid.snap }))
            }
            title={t('status.snap')}
            className={`flex h-6 items-center gap-1 rounded-control px-1.5 text-[11px] transition-colors ${
              activePage?.grid.snap ? 'bg-primary-soft text-primary' : 'hover:bg-app hover:text-ink'
            }`}
          >
            <Magnet className="h-3 w-3" />
            <span className="hidden md:inline">{t('status.snap')}</span>
          </button>

          <div className="mx-0.5 h-3.5 w-px bg-border" />

          {/* Ergonomic Zoom Controls (- / slider / + / 100% / Fit) */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleZoomBy(0.87)}
              title={t('status.zoomOut')}
              aria-label={t('status.zoomOut')}
              className="flex h-6 w-6 items-center justify-center rounded-control hover:bg-app hover:text-ink"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              type="range"
              aria-label="Zoom Slider"
              min={MIN_ZOOM * 100}
              max={MAX_ZOOM * 100}
              value={Math.round(viewport.zoom * 100)}
              onChange={(e) => {
                const nextZoom = clamp(Number(e.target.value) / 100, MIN_ZOOM, MAX_ZOOM);
                setViewport((prev) => ({ ...prev, zoom: nextZoom }));
              }}
              className="hidden w-16 accent-primary sm:block"
            />
            <button
              type="button"
              onClick={() => handleZoomBy(1.15)}
              title={t('status.zoomIn')}
              aria-label={t('status.zoomIn')}
              className="flex h-6 w-6 items-center justify-center rounded-control hover:bg-app hover:text-ink"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setViewport((prev) => ({ ...prev, zoom: 1 }))}
              title={t('status.zoomReset')}
              className="h-6 rounded-control px-1.5 font-mono text-[11px] hover:bg-app hover:text-ink"
            >
              {Math.round(viewport.zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={handleFitPage}
              title={`${t('toolbar.fitPage')} (Ctrl+0)`}
              className="flex h-6 items-center gap-1 rounded-control px-1.5 text-[11px] font-medium hover:bg-app hover:text-ink"
            >
              <Maximize2 className="h-3 w-3" />
              <span className="hidden sm:inline">{t('status.zoomFit')}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Window-level .ffd / .json Drop Overlay */}
      {fileDropActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-primary/10 backdrop-blur-[1px]">
          <div className="flex items-center gap-2.5 rounded-dialog border-2 border-dashed border-primary bg-panel px-6 py-4 text-sm font-medium text-ink shadow-dialog">
            <FolderOpen className="h-5 w-5 text-primary" />
            <span>{t('status.dropOpenOverlay')}</span>
          </div>
        </div>
      )}

      {/* Hidden File Inputs for .ffd Open & SVG/Image Import */}
      <input
        ref={openFileInputRef}
        type="file"
        accept=".ffd,.json,application/zip,application/json"
        onChange={(e) => void handleOpenFileChange(e)}
        className="hidden"
      />
      <input
        ref={importAssetInputRef}
        type="file"
        accept=".svg,.png,.jpg,.jpeg,.webp,.gif,image/svg+xml,image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => void handleImportAssetChange(e)}
        className="hidden"
      />

      {/* Global Overlays: Lazy-loaded Dialogs, Command Palette, Find & Replace, Toast */}
      <Suspense fallback={null}>
        {welcomeOpen && (
          <WelcomeScreen
            open={welcomeOpen}
            onClose={() => setWelcomeOpen(false)}
            onLoadDocument={handleLoadDocument}
            onTriggerOpenFile={() => void handleTriggerOpenFile()}
          />
        )}
        {exportOpen && (
          <ExportDialog
            open={exportOpen}
            doc={doc}
            activePage={activePage}
            selectedIds={selectedIds}
            onClose={() => setExportOpen(false)}
          />
        )}
        {historyOpen && (
          <VersionHistoryModal
            open={historyOpen}
            doc={doc}
            onRestore={(restored) => handleLoadDocument(restored)}
            onClose={() => setHistoryOpen(false)}
          />
        )}
        {helpOpen && (
          <ShortcutsHelpModal
            open={helpOpen}
            onClose={() => setHelpOpen(false)}
          />
        )}
        {powerToolsOpen && (
          <PowerToolsModal
            open={powerToolsOpen}
            doc={doc}
            onClose={() => setPowerToolsOpen(false)}
          />
        )}
        {customShapeOpen && (
          <CustomShapeEditorModal
            open={customShapeOpen}
            editingRecord={editingCustomShape?.record ?? null}
            editingScope={editingCustomShape?.scope ?? 'project'}
            existingShapeIds={[
              ...(doc.customShapes ?? []).map((s) => s.id),
              ...globalCustomShapes.map((s) => s.id),
            ]}
            existingShapeNames={[
              ...(doc.customShapes ?? []).map((s) => s.name),
              ...globalCustomShapes.map((s) => s.name),
            ]}
            onClose={() => {
              setCustomShapeOpen(false);
              setEditingCustomShape(null);
            }}
            onSaveCustomShape={handleSaveCustomShape}
            onDeleteCustomShape={handleDeleteCustomShape}
          />
        )}
      </Suspense>
      <CommandPalette
        open={paletteOpen}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
      />
      <FindReplaceModal
        open={findOpen}
        doc={doc}
        onClose={() => setFindOpen(false)}
      />
      {lastAutosaveAt && (
        <span className="sr-only">Autosaved at {lastAutosaveAt}</span>
      )}
      {saveAsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Simpan Dokumen (Save As)"
          onClick={() => {
            postFallbackSaveActionRef.current = null;
            setSaveAsModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
          >
            <div className="border-b border-border px-4 py-3 text-sm font-semibold">
              Simpan Dokumen (.ffd)
            </div>
            <div className="space-y-3 p-4">
              <p className="text-[11px] leading-relaxed text-muted">
                {saveAsIsTauriPath
                  ? 'Tentukan lokasi path dan nama file proyek. Penyimpanan berikutnya (Ctrl+S) akan menimpa file ini secara langsung tanpa dialog.'
                  : 'Tentukan nama file untuk menyimpan proyek Anda. Penyimpanan berikutnya (Ctrl+S) akan langsung memakai nama file ini.'}
              </p>
              <label className="block space-y-1">
                <span className="font-medium text-muted">
                  {saveAsIsTauriPath ? 'Lokasi & Nama File (.ffd)' : 'Nama File'}
                </span>
                <input
                  autoFocus
                  type="text"
                  value={saveAsFilenameDraft}
                  onChange={(e) => setSaveAsFilenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleConfirmFallbackSaveAs();
                    } else if (e.key === 'Escape') {
                      postFallbackSaveActionRef.current = null;
                      setSaveAsModalOpen(false);
                    }
                  }}
                  placeholder="diagram-saya.ffd"
                  className="h-8 w-full rounded-control border border-border bg-app px-2.5 font-mono text-xs focus:border-primary focus:outline-none"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-border bg-app/50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => {
                  postFallbackSaveActionRef.current = null;
                  setSaveAsModalOpen(false);
                }}
                className="h-8 rounded-control px-3 text-xs text-muted hover:bg-primary-soft hover:text-ink"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmFallbackSaveAs()}
                className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Save className="h-3.5 w-3.5" />
                Simpan File
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingCloseAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Perubahan Belum Disimpan"
          onClick={() => setPendingCloseAction(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
          >
            <div className="flex items-center gap-2.5 border-b border-border px-4 py-3 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              <span>Simpan perubahan pada &ldquo;{doc.title}&rdquo;?</span>
            </div>
            <div className="p-4 text-[12px] leading-relaxed text-muted">
              Dokumen ini memiliki perubahan yang belum disimpan. Jika Anda melanjutkan tanpa menyimpan, perubahan terakhir Anda akan hilang.
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-app/50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPendingCloseAction(null)}
                className="h-8 rounded-control px-3 text-xs text-muted hover:bg-panel hover:text-ink"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDiscardAndContinue()}
                className="h-8 rounded-control border border-danger/35 bg-danger/10 px-3 text-xs font-medium text-danger hover:bg-danger/20"
              >
                Abaikan Perubahan
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSaveAndContinue()}
                className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Save className="h-3.5 w-3.5" />
                Simpan &amp; Lanjutkan
              </button>
            </div>
          </div>
        </div>
      )}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-11 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-dialog dark:bg-slate-100 dark:text-slate-900"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};
