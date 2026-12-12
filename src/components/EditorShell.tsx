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
  Command,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Grid,
  Group,
  Hand,
  HelpCircle,
  History,
  Home,
  ImagePlus,
  Lock,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Monitor,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Route,
  Save,
  Search,
  Sparkles,
  Spline,
  Sun,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlock,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  createAddNodesCommand,
  useDocumentStore,
} from '@/core/store/useDocumentStore';
import { useEditorStore, type UiThemeMode } from '@/core/store/useEditorStore';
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
import { createQuickCreateConnectedShapeCommand } from '@/core/commands/connectorCommands';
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
  createSwitchPageCommand,
} from '@/core/commands/pageLayerCommands';
import {
  buildFlattenedScene,
  getActivePage,
} from '@/core/model/sceneHelpers';
import type {
  ConnectorNode,
  ContainerNode,
  DiagramMode,
  ShapeNode,
} from '@/core/model/types';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  DIAGRAM_MODE_CONFIGS,
  SHAPE_DEFINITIONS,
} from '@/engine/shapes/shapeRegistry';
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
  clearAutosaveSession,
  downloadBytes,
  loadAutosaveSession,
  parseDocumentFromJson,
  saveAutosaveSession,
  upsertRecentFile,
  type AutosaveEntry,
} from '@/engine/io/persistenceService';
import type { FlowForgeDocument } from '@/core/model/types';

let idCounter = 1;
function nextNodeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${idCounter++}`;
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

  const selectedIds = useEditorStore((s) => s.selectedIds);
  const activeTool = useEditorStore((s) => s.activeTool);
  const viewport = useEditorStore((s) => s.viewport);
  const clipboard = useEditorStore((s) => s.clipboard);
  const smartGuidesEnabled = useEditorStore((s) => s.smartGuidesEnabled);
  const uiThemeMode = useEditorStore((s) => s.uiThemeMode);
  const uiScale = useEditorStore((s) => s.uiScale);
  const showMinimap = useEditorStore((s) => s.showMinimap);
  const toastMessage = useEditorStore((s) => s.toastMessage);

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
  const showToast = useEditorStore((s) => s.showToast);

  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );
  const [leftTab, setLeftTab] = useState<'library' | 'layers' | 'pages'>('library');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [powerToolsOpen, setPowerToolsOpen] = useState(false);
  const [customShapeOpen, setCustomShapeOpen] = useState(false);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [recoveryEntry, setRecoveryEntry] = useState<AutosaveEntry | null>(null);
  const [lastAutosaveAt, setLastAutosaveAt] = useState<string | null>(null);

  const openFileInputRef = useRef<HTMLInputElement | null>(null);
  const importAssetInputRef = useRef<HTMLInputElement | null>(null);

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

  const selectedContainer = useMemo<ContainerNode | null>(() => {
    if (selectedIds.length !== 1) return null;
    return scene.containerMap.get(selectedIds[0]) ?? null;
  }, [selectedIds, scene.containerMap]);

  const singleShape =
    selectedShapes.length === 1 && !selectedConnector && !selectedContainer
      ? selectedShapes[0]
      : null;
  const anySelectedLocked = selectedShapes.some((s) => s.locked);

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

  // Seed initial starter flowchart on empty first page
  useEffect(() => {
    const nodes = doc.pages[0]?.layers[0]?.nodes ?? [];
    if (nodes.length > 0 || doc.pages.length > 1) return;

    const s1 = createShapeNodeFromDefinition('terminator', 'start-1', 160, 160);
    s1.text = { ...s1.text, content: 'Start' };
    const s2 = createShapeNodeFromDefinition('decision', 'decision-1', 390, 160);
    s2.text = { ...s2.text, content: 'Valid?' };
    const s3 = createShapeNodeFromDefinition('process', 'process-1', 630, 160);
    s3.text = { ...s3.text, content: 'Process' };
    const s4 = createShapeNodeFromDefinition('database', 'db-1', 390, 340);
    s4.text = { ...s4.text, content: 'Log DB' };

    dispatch(
      createAddNodesCommand(
        [
          s1,
          s2,
          s3,
          s4,
          {
            id: 'conn-1',
            kind: 'connector',
            from: { kind: 'port', shapeId: 'start-1', portId: 'e' },
            to: { kind: 'port', shapeId: 'decision-1', portId: 'w' },
            routing: 'orthogonal',
            waypoints: [],
            jumpStyle: 'arc',
            style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
            arrowStart: 'none',
            arrowEnd: 'arrow',
            labels: [],
          },
          {
            id: 'conn-2',
            kind: 'connector',
            from: { kind: 'port', shapeId: 'decision-1', portId: 'e' },
            to: { kind: 'port', shapeId: 'process-1', portId: 'w' },
            routing: 'orthogonal',
            waypoints: [],
            jumpStyle: 'arc',
            style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
            arrowStart: 'none',
            arrowEnd: 'arrow',
            labels: [{ id: 'l-ya', text: 'Ya', t: 0.5, background: true }],
          },
          {
            id: 'conn-3',
            kind: 'connector',
            from: { kind: 'port', shapeId: 'decision-1', portId: 's' },
            to: { kind: 'port', shapeId: 'db-1', portId: 'n' },
            routing: 'orthogonal',
            waypoints: [],
            jumpStyle: 'arc',
            style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'dashed' },
            arrowStart: 'none',
            arrowEnd: 'arrow',
            labels: [{ id: 'l-tidak', text: 'Tidak', t: 0.5, background: true }],
          },
        ],
        'Seed starter flowchart'
      )
    );
  }, [doc.pages, dispatch]);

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
    (containerType: ContainerNode['containerType']) => {
      const cx = (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
      const cy = (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
      const id = nextNodeId('cont');
      const cont = createContainerNodeFromDefinition(containerType, id, cx, cy);
      dispatch(createAddContainerCommand(cont));
      setSelection([id]);
    },
    [viewport, dispatch, setSelection]
  );

  const handleCopy = useCallback(() => {
    if (selectedIds.length === 0) return;
    const nodes = selectedIds
      .map((id) => scene.nodeMap.get(id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    setClipboard(nodes);
    showToast(`${nodes.length} objek disalin`);
  }, [selectedIds, scene.nodeMap, setClipboard, showToast]);

  const handlePaste = useCallback(
    (inPlace = false) => {
      if (clipboard.length === 0) return;
      const step = inPlace ? 0 : incrementPasteCount() * 20;
      const { cloned } = cloneNodesWithNewIds(clipboard, step, step, (old) =>
        nextNodeId(old.split('-')[0] || 'node')
      );
      dispatch(createAddNodesCommand(cloned, inPlace ? 'Paste in place' : 'Paste'));
      setSelection(cloned.filter((n) => n.kind === 'shape').map((n) => n.id));
    },
    [clipboard, incrementPasteCount, dispatch, setSelection]
  );

  const handleDuplicate = useCallback(() => {
    if (selectedIds.length === 0) return;
    const nodes = selectedIds
      .map((id) => scene.nodeMap.get(id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    const { cloned } = cloneNodesWithNewIds(nodes, 24, 24, (old) =>
      nextNodeId(old.split('-')[0] || 'node')
    );
    dispatch(createAddNodesCommand(cloned, 'Duplicate'));
    setSelection(cloned.filter((n) => n.kind === 'shape').map((n) => n.id));
  }, [selectedIds, scene.nodeMap, dispatch, setSelection]);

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

  // 30-second background autosave loop when document has unsaved edits (PRD 4.11)
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setInterval(() => {
      void saveAutosaveSession(doc).then((saved) => {
        setLastAutosaveAt(saved.savedAt);
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [doc, dirty]);

  const handleLoadDocument = useCallback(
    (nextDoc: FlowForgeDocument, filePath?: string) => {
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

  const handleSaveFfd = useCallback(async () => {
    const zipBytes = packFfdArchive(doc);
    const filename = `${(doc.title || 'flowforge-diagram')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')}.ffd`;
    downloadBytes(zipBytes, filename, 'application/zip');
    await upsertRecentFile(filename, doc.title, JSON.stringify(doc));
    await clearAutosaveSession(doc.id);
    setRecoveryEntry(null);
    showToast(`Tersimpan sebagai ${filename}`);
  }, [doc, showToast]);

  const handleOpenFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const text = await file.text();
          const parsed = migrateDocumentSchema(JSON.parse(text));
          handleLoadDocument(parsed, file.name);
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const { document: unpacked } = unpackFfdArchive(bytes);
          handleLoadDocument(unpacked, file.name);
        }
      } catch (err) {
        showToast(
          `Gagal membuka file: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
    [handleLoadDocument, showToast]
  );

  const handleImportAssetChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const hash = computeContentHash(bytes);
        const cx = (stageSizeRef.current.width / 2 - viewport.offsetX) / viewport.zoom;
        const cy = (stageSizeRef.current.height / 2 - viewport.offsetY) / viewport.zoom;
        const id = nextNodeId('imp');

        if (file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml') {
          const rawSvg = await file.text();
          const parsed = parseCustomSvgShape(rawSvg);
          const node = createShapeNodeFromDefinition('rounded', id, cx, cy);
          node.w = parsed.width;
          node.h = parsed.height;
          node.text = { ...node.text, content: file.name.replace(/\.svg$/i, '') };
          node.data = {
            importedSvgHash: hash,
            customPaths: parsed.pathStrings,
          };
          dispatch(createAddNodesCommand([node], 'Import SVG shape'));
          setSelection([id]);
          showToast(`SVG "${file.name}" diimpor (ter-sanitasi)`);
        } else {
          const node = createShapeNodeFromDefinition('rect', id, cx, cy);
          node.w = 180;
          node.h = 120;
          node.text = { ...node.text, content: file.name };
          node.data = { imageAssetHash: hash, mimeType: file.type };
          dispatch(createAddNodesCommand([node], 'Import image'));
          setSelection([id]);
          showToast(`Gambar "${file.name}" diimpor`);
        }
      } catch (err) {
        showToast(`Impor gagal: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [viewport, dispatch, setSelection, showToast]
  );

  // Command Palette items (Actions + 41 Shapes + All Pages)
  const paletteItems = useMemo<PaletteItem[]>(() => {
    const lang = i18n.language === 'en' ? 'en' : 'id';
    const actions: PaletteItem[] = [
      { id: 'act-save', group: 'action', label: 'Save .ffd Archive', shortcut: 'Ctrl+S', onSelect: () => void handleSaveFfd() },
      { id: 'act-open', group: 'action', label: 'Open .ffd / .json File', shortcut: 'Ctrl+O', onSelect: () => openFileInputRef.current?.click() },
      { id: 'act-export', group: 'action', label: 'Export SVG / PNG / PDF', shortcut: 'Ctrl+E', onSelect: () => setExportOpen(true) },
      { id: 'act-welcome', group: 'action', label: 'Open Welcome & Templates', onSelect: () => setWelcomeOpen(true) },
      { id: 'act-history', group: 'action', label: 'Open Version Snapshots', onSelect: () => setHistoryOpen(true) },
      { id: 'act-undo', group: 'action', label: 'Undo', shortcut: 'Ctrl+Z', onSelect: undo },
      { id: 'act-redo', group: 'action', label: 'Redo', shortcut: 'Ctrl+Y', onSelect: redo },
      { id: 'act-fit', group: 'action', label: 'Fit to Page', shortcut: 'Ctrl+0', onSelect: handleFitPage },
      { id: 'act-find', group: 'action', label: 'Find & Replace Text', shortcut: 'Ctrl+F', onSelect: () => setFindOpen(true) },
      {
        id: 'act-addpage',
        group: 'action',
        label: 'Add New Page',
        onSelect: () => {
          dispatch(createAddPageCommand(nextNodeId('page')));
          clearSelection();
        },
      },
      { id: 'act-theme', group: 'action', label: 'Cycle UI Theme (Light/Dark/System)', onSelect: cycleTheme },
      { id: 'act-minimap', group: 'action', label: 'Toggle Minimap', onSelect: () => setShowMinimap(!showMinimap) },
      { id: 'act-powertools', group: 'action', label: 'Power Tools (Mermaid / PlantUML / .drawio / SQL / CSV)', onSelect: () => setPowerToolsOpen(true) },
      { id: 'act-custom-shape', group: 'action', label: 'Custom Shape & Port Editor', onSelect: () => setCustomShapeOpen(true) },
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

      if (mod && key === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        void handleSaveFfd();
        return;
      }
      if (mod && key === 'o') {
        e.preventDefault();
        openFileInputRef.current?.click();
        return;
      }
      if (mod && key === 'e') {
        e.preventDefault();
        setExportOpen(true);
        return;
      }
      if (mod && key === 'p') {
        e.preventDefault();
        window.print();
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
      if (mod && key === 'g') {
        e.preventDefault();
        if (e.shiftKey) dispatch(createUngroupNodesCommand(selectedIds));
        else if (selectedIds.length >= 2)
          dispatch(createGroupNodesCommand(selectedIds, nextNodeId('grp')));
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
    scene,
    setSelection,
    handleCopy,
    handleDelete,
    handlePaste,
    handleDuplicate,
    dispatch,
    selectedIds,
    handleZoomBy,
    handleFitPage,
    singleShape,
    setActiveTool,
    clearSelection,
  ]);

  return (
    <div className="flex h-screen w-screen flex-col bg-app text-ink">
      {/* Title Bar (40px) */}
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-panel px-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className="flex h-7 w-7 items-center justify-center rounded-control hover:bg-primary-soft"
            title="Toggle Library (Ctrl+\)"
            aria-label="Toggle Library Panel"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-bold text-white">
            FF
          </div>
          <span className="text-sm font-semibold">{t('app.name')}</span>
          <span className="hidden truncate text-xs text-muted sm:inline">
            {doc.title} {dirty ? '●' : ''}
          </span>
          <select
            aria-label="Diagram Mode"
            value={doc.diagramMode ?? 'general'}
            onChange={(e) =>
              dispatch(createSetDiagramModeCommand(e.target.value as DiagramMode))
            }
            className="h-7 rounded-control border border-border bg-app px-2 text-xs font-medium"
          >
            {DIAGRAM_MODE_CONFIGS.map((cfg) => (
              <option key={cfg.mode} value={cfg.mode}>
                {i18n.language === 'en' ? cfg.labelEn : cfg.labelId}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWelcomeOpen(true)}
            title={t('toolbar.welcome')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openFileInputRef.current?.click()}
            title={t('toolbar.open')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleSaveFfd()}
            title={t('toolbar.save')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => importAssetInputRef.current?.click()}
            title={t('toolbar.importAsset')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            title={t('toolbar.history')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <History className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            title={t('toolbar.export')}
            className="flex h-7 items-center gap-1 rounded-control bg-primary px-2 text-xs font-medium text-white hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ekspor</span>
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title={t('toolbar.commandPalette')}
            className="flex h-7 items-center gap-1.5 rounded-control border border-border bg-app px-2 text-xs text-muted hover:border-primary hover:text-ink"
          >
            <Command className="h-3 w-3" />
            <span className="hidden md:inline">Cari...</span>
            <span className="font-mono text-[10px]">Ctrl+K</span>
          </button>
          <button
            type="button"
            onClick={() => setFindOpen((v) => !v)}
            title={t('toolbar.findReplace')}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleLoadBenchmark}
            className="hidden h-7 items-center gap-1 rounded-control bg-primary px-2 text-xs font-medium text-white hover:opacity-90 xl:flex"
          >
            <Zap className="h-3.5 w-3.5" />
            {t('toolbar.runBenchmark')}
          </button>
          <select
            aria-label="UI Scale"
            value={uiScale}
            onChange={(e) => setUiScale(Number(e.target.value))}
            className="hidden h-7 rounded-control border border-border bg-app px-1.5 font-mono text-[11px] sm:block"
            title="UI Accessibility Scale (100%–150%)"
          >
            <option value={1}>100%</option>
            <option value={1.15}>115%</option>
            <option value={1.3}>130%</option>
            <option value={1.5}>150%</option>
          </select>
          <button
            type="button"
            onClick={() => void i18n.changeLanguage(i18n.language === 'id' ? 'en' : 'id')}
            className="flex h-7 items-center gap-1 rounded-control border border-border px-2 text-xs hover:bg-primary-soft"
            aria-label="Switch Language"
          >
            <Globe className="h-3.5 w-3.5" />
            {i18n.language.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="flex h-7 items-center gap-1 rounded-control border border-border px-2 text-xs hover:bg-primary-soft"
            title={`UI Theme: ${uiThemeMode}`}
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
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            title="Pintasan & Panduan (? / F1)"
            aria-label="Shortcuts & Help"
            className="flex h-7 w-7 items-center justify-center rounded-control border border-border hover:bg-primary-soft"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="flex h-7 w-7 items-center justify-center rounded-control hover:bg-primary-soft"
            title="Toggle Inspector"
            aria-label="Toggle Inspector Panel"
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Toolbar (44px) */}
      <div className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-panel px-2.5">
        <button
          type="button"
          title={t('toolbar.select')}
          onClick={() => setActiveTool('select')}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
            activeTool === 'select' ? 'bg-primary-soft text-primary' : 'hover:bg-primary-soft'
          }`}
        >
          <MousePointer2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.connector')}
          onClick={() => setActiveTool('connector')}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
            activeTool === 'connector'
              ? 'bg-primary-soft text-primary'
              : 'hover:bg-primary-soft'
          }`}
        >
          <Spline className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.text')}
          onClick={() => setActiveTool('text')}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
            activeTool === 'text' ? 'bg-primary-soft text-primary' : 'hover:bg-primary-soft'
          }`}
        >
          <Type className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.pan')}
          onClick={() => setActiveTool('pan')}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
            activeTool === 'pan' ? 'bg-primary-soft text-primary' : 'hover:bg-primary-soft'
          }`}
        >
          <Hand className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px shrink-0 bg-border" />

        <button
          type="button"
          title={t('toolbar.undo')}
          onClick={undo}
          disabled={history.past.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.redo')}
          onClick={redo}
          disabled={history.future.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px shrink-0 bg-border" />

        <button
          type="button"
          title={t('toolbar.duplicate')}
          onClick={handleDuplicate}
          disabled={selectedIds.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <Copy className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.group')}
          onClick={() => dispatch(createGroupNodesCommand(selectedIds, nextNodeId('grp')))}
          disabled={selectedShapes.length < 2}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <Group className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={t('toolbar.ungroup')}
          onClick={() => dispatch(createUngroupNodesCommand(selectedIds))}
          disabled={selectedIds.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <Ungroup className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={anySelectedLocked ? t('toolbar.unlock') : t('toolbar.lock')}
          onClick={() =>
            dispatch(createSetNodesLockedCommand(selectedIds, !anySelectedLocked))
          }
          disabled={selectedIds.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          {anySelectedLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
        </button>
        <button
          type="button"
          title={t('toolbar.delete')}
          onClick={handleDelete}
          disabled={selectedIds.length === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-danger hover:bg-primary-soft disabled:opacity-35"
        >
          <Trash2 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px shrink-0 bg-border" />

        <button
          type="button"
          title="Align Left"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'left'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignStartVertical className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Align Center"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'center'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignCenterVertical className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Align Right"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'right'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignEndVertical className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Align Top"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'top'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignStartHorizontal className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Align Middle"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'middle'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignCenterHorizontal className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Align Bottom"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createAlignNodesCommand(selectedIds, 'bottom'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignEndHorizontal className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Distribute Horizontal"
          disabled={selectedShapes.length < 3}
          onClick={() => dispatch(createDistributeNodesCommand(selectedIds, 'horizontal'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignHorizontalDistributeCenter className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Distribute Vertical"
          disabled={selectedShapes.length < 3}
          onClick={() => dispatch(createDistributeNodesCommand(selectedIds, 'vertical'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <AlignVerticalDistributeCenter className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Same Size"
          disabled={selectedShapes.length < 2}
          onClick={() => dispatch(createSameSizeNodesCommand(selectedIds, 'both'))}
          className="flex h-7 shrink-0 items-center rounded-control border border-border px-1.5 text-[11px] hover:bg-primary-soft disabled:opacity-35"
        >
          =W/H
        </button>

        <div className="mx-1 h-5 w-px shrink-0 bg-border" />

        <button
          type="button"
          title="Bring to Front"
          disabled={selectedIds.length === 0}
          onClick={() => dispatch(createArrangeNodesCommand(selectedIds, 'front'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <ArrowUpToLine className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Send to Back"
          disabled={selectedIds.length === 0}
          onClick={() => dispatch(createArrangeNodesCommand(selectedIds, 'back'))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft disabled:opacity-35"
        >
          <ArrowDownToLine className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px shrink-0 bg-border" />

        <select
          aria-label="Auto-Layout"
          value=""
          onChange={(e) => {
            const alg = e.target.value as AutoLayoutAlgorithm | '';
            if (alg) handleAutoLayout(alg);
          }}
          title="Auto-Layout (Hierarchical / Tree / Radial / Organic / Grid)"
          className="h-7 shrink-0 rounded-control border border-border bg-app px-1.5 text-[11px] font-medium hover:border-primary"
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
        </select>
        <button
          type="button"
          title="Auto-Tidy Connectors"
          onClick={handleAutoTidy}
          className="flex h-7 shrink-0 items-center gap-1 rounded-control border border-border px-2 text-[11px] font-medium hover:bg-primary-soft"
        >
          <Route className="h-3.5 w-3.5 text-primary" />
          <span className="hidden lg:inline">Tidy</span>
        </button>
        <button
          type="button"
          title="Power Tools: Mermaid / PlantUML / .drawio / SQL / CSV"
          onClick={() => setPowerToolsOpen(true)}
          className="flex h-7 shrink-0 items-center gap-1 rounded-control border border-border px-2 text-[11px] font-medium hover:bg-primary-soft"
        >
          <Wand2 className="h-3.5 w-3.5 text-primary" />
          <span className="hidden xl:inline">Power Tools</span>
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowMinimap(!showMinimap)}
            title="Toggle Minimap"
            className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
              showMinimap ? 'bg-primary-soft text-primary' : 'hover:bg-primary-soft'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitPage}
            className="flex h-7 items-center gap-1 rounded-control border border-border px-2 text-xs hover:bg-primary-soft"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">{t('toolbar.fitPage')}</span>
          </button>
          <button
            type="button"
            disabled={selectedShapes.length === 0}
            onClick={handleFitSelection}
            className="hidden h-7 items-center rounded-control border border-border px-2 text-xs hover:bg-primary-soft disabled:opacity-35 md:flex"
          >
            {t('toolbar.fitSelection')}
          </button>
          <button
            type="button"
            onClick={() => setViewport((prev) => ({ ...prev, zoom: 1 }))}
            className="flex h-7 items-center rounded-control border border-border px-2 font-mono text-xs hover:bg-primary-soft"
          >
            100%
          </button>
        </div>
      </div>

      {/* Main 3-Pane Workspace (responsive drawers on narrow viewports) */}
      <div className="relative flex min-h-0 flex-1">
        {leftOpen && (
          <aside className="z-20 flex w-60 shrink-0 flex-col border-r border-border bg-panel p-2.5 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-dialog">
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
                onOpenCustomShapeEditor={() => setCustomShapeOpen(true)}
                refreshKey={libraryVersion}
              />
            ) : leftTab === 'layers' ? (
              <LayersManagerPanel activePage={activePage} />
            ) : (
              <PagesManagerPanel doc={doc} />
            )}
          </aside>
        )}

        {/* Center Multi-Layer Canvas */}
        <main className="min-w-0 flex-1">
          <CanvasWorkspace
            isDark={isDark}
            onTelemetry={setTelemetry}
            onViewportContainerSize={(sz) => {
              stageSizeRef.current = sz;
            }}
            onCopy={handleCopy}
            onPaste={handlePaste}
            onDuplicate={handleDuplicate}
          />
        </main>

        {/* Right Panel (280px): 4-Tab Property Inspector + Telemetry */}
        {rightOpen && (
          <aside
            className="z-20 flex shrink-0 flex-col overflow-y-auto border-l border-border bg-panel p-3 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-dialog"
            style={{ width: 280 }}
          >
            <PropertyInspector
              doc={doc}
              activePage={activePage}
              shapeMap={scene.shapeMap}
              selectedIds={selectedIds}
              selectedShapes={selectedShapes}
              selectedConnector={selectedConnector}
              selectedContainer={selectedContainer}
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
          </aside>
        )}
      </div>

      {/* Status Bar (32px) with Multi-Page Tabs */}
      <footer className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-border bg-panel px-2 text-xs text-muted">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {doc.pages.map((pg) => {
            const isActive = pg.id === (doc.activePageId ?? doc.pages[0]?.id);
            return (
              <button
                key={pg.id}
                type="button"
                onClick={() => {
                  if (!isActive) {
                    dispatch(createSwitchPageCommand(pg.id));
                    clearSelection();
                  }
                }}
                className={`flex h-6 shrink-0 items-center rounded-control px-2.5 text-xs font-medium ${
                  isActive
                    ? 'bg-primary-soft text-primary'
                    : 'hover:bg-app hover:text-ink'
                }`}
              >
                {pg.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              dispatch(createAddPageCommand(nextNodeId('page')));
              clearSelection();
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control hover:bg-primary-soft hover:text-primary"
            title="Tambah halaman baru"
            aria-label="Add Page"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {selectedIds.length > 0 && (
            <span className="ml-2 shrink-0 font-medium text-primary">
              {t('status.selectedCount', { count: selectedIds.length })}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSmartGuidesEnabled(!smartGuidesEnabled)}
            className={`hidden items-center gap-1 rounded px-1.5 py-0.5 sm:flex ${
              smartGuidesEnabled ? 'bg-primary-soft text-primary' : ''
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t('status.guides')}
          </button>
          <button
            type="button"
            onClick={() =>
              activePage &&
              dispatch(createUpdateGridCommand({ visible: !activePage.grid.visible }))
            }
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
              activePage?.grid.visible ? 'bg-primary-soft text-primary' : ''
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('status.grid')}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              activePage &&
              dispatch(createUpdateGridCommand({ snap: !activePage.grid.snap }))
            }
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
              activePage?.grid.snap ? 'bg-primary-soft text-primary' : ''
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('status.snap')}</span>
          </button>
          <div className="flex items-center gap-1.5">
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
              className="w-16 accent-primary sm:w-20"
            />
            <span className="w-10 text-right font-mono">
              {Math.round(viewport.zoom * 100)}%
            </span>
          </div>
        </div>
      </footer>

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
        accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg"
        onChange={(e) => void handleImportAssetChange(e)}
        className="hidden"
      />

      {/* Crash Recovery Banner (PRD 4.11) */}
      {recoveryEntry && (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-warning/40 bg-warning/15 px-4 py-1.5 text-xs"
        >
          <span>
            Ditemukan sesi autosave tak tersimpan: <strong>{recoveryEntry.title}</strong> (
            {new Date(recoveryEntry.savedAt).toLocaleTimeString()}).
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                handleLoadDocument(parseDocumentFromJson(recoveryEntry.payloadJson));
                setRecoveryEntry(null);
              }}
              className="rounded-control bg-warning px-2.5 py-1 font-medium text-slate-950"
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

      {/* Global Overlays: Lazy-loaded Dialogs, Command Palette, Find & Replace, Toast */}
      <Suspense fallback={null}>
        {welcomeOpen && (
          <WelcomeScreen
            open={welcomeOpen}
            onClose={() => setWelcomeOpen(false)}
            onLoadDocument={handleLoadDocument}
            onTriggerOpenFile={() => openFileInputRef.current?.click()}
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
            onClose={() => setCustomShapeOpen(false)}
            onShapeRegistered={(slug) => {
              setLibraryVersion((v) => v + 1);
              handleInsertShapeAtCenter(slug);
            }}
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
