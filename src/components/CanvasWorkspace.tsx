import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildFlattenedScene,
  expandSelectionWithGroups,
  findEnclosingContainer,
} from '@/core/model/sceneHelpers';
import type {
  ConnectorEndpoint,
  ConnectorNode,
  GroupNode,
  Point,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import {
  createMoveNodesCommand,
  createRotateNodesCommand,
  createScaleNodesCommand,
  createUpdateShapeGeometryCommand,
  type GroupConnectorSnapshot,
  type GroupRotateShapeSnapshot,
  type GroupShapeSnapshot,
} from '@/core/commands/nodeCommands';
import {
  createAddConnectorCommand,
  createAddPageGuideCommand,
  createQuickCreateConnectedShapeCommand,
  createSwapConnectorArrowsCommand,
  createUpdateConnectorCommand,
  getConnectorCenterLabel,
  upsertConnectorCenterLabel,
} from '@/core/commands/connectorCommands';
import {
  createAddContainerCommand,
  createMoveContainerWithChildrenCommand,
  createReparentNodesCommand,
  createUpdateContainerCommand,
} from '@/core/commands/domainCommands';
import {
  createSwitchPageCommand,
  createUpdateNodesStyleCommand,
  createUpdateShapeTextCommand,
} from '@/core/commands/pageLayerCommands';
import {
  createArrangeNodesCommand,
  createDeleteNodesCommand,
  createGroupNodesCommand,
  createPasteStyleCommand,
  createSetNodesLockedCommand,
  createUngroupNodesCommand,
} from '@/core/commands/nodeCommands';
import { createAddNodesCommand, useDocumentStore } from '@/core/store/useDocumentStore';
import {
  ArrowLeftRight,
  Bold,
  Copy,
  CornerDownRight,
  ExternalLink,
  Lock,
  Minus,
  Spline,
  Trash2,
  Type,
} from 'lucide-react';
import { MinimapOverlay } from '@/components/MinimapOverlay';
import { useEditorStore, type StandaloneLinePreset } from '@/core/store/useEditorStore';
import {
  clamp,
  computeOrientedBounds,
  computeResizedRect,
  getRectResizeHandles,
  getRectRotateHandle,
  getShapeAABB,
  getShapeCenter,
  getShapeTransformHandles,
  hitTestOuterCornerRotateZone,
  hitTestShape,
  hitTestTransformHandles,
  mergeRects,
  normalizeAngle,
  radToDeg,
  rectContainsPoint,
  rotatePointAround,
  screenToWorld,
  snapValue,
  zoomViewportAtPoint,
  type OuterCornerId,
  type ResizeHandleId,
  type TransformHandleId,
} from '@/engine/geometry/geometry';
import {
  canConnectToPort,
  getPortWorldPosition,
  hitTestQuickCreateHandle,
  hitTestShapePort,
} from '@/engine/connectors/portGeometry';
import {
  createStandaloneLineNode,
  getClosestRatioOnPolyline,
  getConnectorSegmentMidpoints,
  getPointAtRatio,
  hitTestPolyline,
  resolveConnectorGeometry,
  snapLineEndPoint,
} from '@/engine/connectors/connectorGeometry';
import { computeSmartGuides } from '@/engine/guides/smartGuides';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  getDiagramModeConfig,
} from '@/engine/shapes/shapeRegistry';
import { isSequenceLifeline } from '@/engine/domains/umlSequence';
import {
  createDeleteSwimlaneLaneCommand,
  createInsertSwimlaneLaneCommand,
  createReorderSwimlaneLanesCommand,
  getSwimlaneData,
  hitTestSwimlaneLane,
} from '@/engine/domains/swimlane';
import { useRoutingWorker } from '@/engine/router/useRoutingWorker';
import {
  renderContentLayer,
  renderGridLayer,
  renderOverlayLayer,
  renderRulers,
  type ContentRenderTelemetry,
} from '@/engine/renderer/multiLayerRenderer';
import { subscribeAssetLoaded } from '@/engine/io/assetCache';

export interface CanvasWorkspaceProps {
  isDark: boolean;
  onTelemetry?: (telemetry: ContentRenderTelemetry & { workerRouteMs: number | null }) => void;
  onViewportContainerSize?: (size: { width: number; height: number }) => void;
  onCopy?: () => void;
  onPaste?: (inPlace?: boolean) => void;
  onDuplicate?: () => void;
  onDropImageFile?: (file: File, worldPt: Point) => void;
  onDropDocumentFile?: (file: File) => void;
}

type DragSession =
  | { kind: 'pan'; lastScreen: Point }
  | {
      kind: 'move';
      coalesceKey: string;
      startWorld: Point;
      initialBounds: Rect;
      lastAppliedDelta: Point;
      nodeIds: string[];
    }
  | {
      kind: 'resize';
      coalesceKey: string;
      shapeId: string;
      handle: ResizeHandleId;
      initialRect: Rect;
      initialRotation: number;
      aspectLocked: boolean;
      startWorld: Point;
    }
  | {
      kind: 'resize-group';
      coalesceKey: string;
      handle: ResizeHandleId;
      initialBounds: Rect;
      shapeSnapshots: GroupShapeSnapshot[];
      connectorSnapshots: GroupConnectorSnapshot[];
      startWorld: Point;
    }
  | {
      kind: 'rotate';
      coalesceKey: string;
      shapeId: string;
      center: Point;
      startAngleRad: number;
      initialRotation: number;
    }
  | {
      kind: 'rotate-group';
      coalesceKey: string;
      center: Point;
      initialBounds: Rect;
      initialGroupRotation: number;
      startAngleRad: number;
      shapeSnapshots: GroupRotateShapeSnapshot[];
      connectorSnapshots: GroupConnectorSnapshot[];
      groupSnapshots: Array<{ id: string; rotation: number }>;
    }
  | {
      kind: 'radius';
      coalesceKey: string;
      shapeId: string;
      initialShape: ShapeNode;
    }
  | {
      kind: 'marquee';
      startWorld: Point;
      additive: boolean;
      baseSelection: string[];
    }
  | {
      kind: 'connect';
      from: ConnectorEndpoint;
      startPoint: Point;
    }
  | {
      kind: 'reconnect';
      connectorId: string;
      end: 'from' | 'to';
      coalesceKey: string;
    }
  | {
      kind: 'waypoint';
      connectorId: string;
      waypointIndex: number;
      coalesceKey: string;
    }
  | {
      kind: 'pending-midpoint';
      connectorId: string;
      segmentIndex: number;
      startScreen: Point;
      baseWaypoints: Point[];
    }
  | {
      kind: 'drag-label';
      connectorId: string;
      startScreen: Point;
      started: boolean;
      coalesceKey: string;
    }
  | {
      kind: 'move-container';
      containerId: string;
      startWorld: Point;
      lastAppliedDelta: Point;
      coalesceKey: string;
    }
  | {
      kind: 'resize-container';
      containerId: string;
      handle: ResizeHandleId;
      initialRect: Rect;
      startWorld: Point;
      coalesceKey: string;
    }
  | {
      kind: 'draw-line';
      startWorld: Point;
      currentWorld: Point;
    }
  | {
      kind: 'move-connector';
      connectorId: string;
      startWorld: Point;
      initialFrom: Point;
      initialTo: Point;
      initialWaypoints: Point[];
      coalesceKey: string;
    }
  | {
      kind: 'pending-quick-arrow';
      shape: ShapeNode;
      direction: 'N' | 'E' | 'S' | 'W';
      startScreen: Point;
      portEndpoint: ConnectorEndpoint;
      portPos: Point;
    };

const RULER_SIZE = 22;
let workspaceIdSeq = 1;
function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${workspaceIdSeq++}`;
}

const rotateCursorCache = new Map<number, string>();

/**
 * Generates a crisp Figma/Visio-style curved double-arrow SVG rotate cursor
 * oriented cleanly for each outer corner (or top handle) + current shape rotation.
 */
function getRotateCursor(
  corner: OuterCornerId | 'top' = 'top',
  shapeRotationDeg = 0
): string {
  const baseDeg =
    corner === 'nw'
      ? -45
      : corner === 'ne'
        ? 45
        : corner === 'se'
          ? 135
          : corner === 'sw'
            ? -135
            : 0;
  const totalDeg = Math.round((baseDeg + shapeRotationDeg) / 15) * 15;
  const key = ((totalDeg % 360) + 360) % 360;
  const cached = rotateCursorCache.get(key);
  if (cached) return cached;

  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><g transform='rotate(${key} 12 12)'><path d='M 6.2 14.2 A 6.5 6.5 0 0 1 17.8 14.2' fill='none' stroke='#FFFFFF' stroke-width='4' stroke-linecap='round'/><path d='M 6.2 14.2 A 6.5 6.5 0 0 1 17.8 14.2' fill='none' stroke='#1E293B' stroke-width='1.8' stroke-linecap='round'/><path d='M 4.2 11.4 L 6.3 15.6 L 9.5 12.6 Z' fill='#1E293B' stroke='#FFFFFF' stroke-width='1' stroke-linejoin='round'/><path d='M 19.8 11.4 L 17.7 15.6 L 14.5 12.6 Z' fill='#1E293B' stroke='#FFFFFF' stroke-width='1' stroke-linejoin='round'/></g></svg>`;
  const cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`;
  rotateCursorCache.set(key, cursor);
  return cursor;
}

function cursorForHandle(handle: TransformHandleId | null, shapeRotationDeg = 0): string {
  if (!handle) return 'default';
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'rotate':
      return getRotateCursor('top', shapeRotationDeg);
    case 'radius':
      return 'ew-resize';
  }
}

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = ({
  isDark,
  onTelemetry,
  onViewportContainerSize,
  onCopy,
  onPaste,
  onDuplicate,
  onDropImageFile,
  onDropDocumentFile,
}) => {
  const { t } = useTranslation();
  const doc = useDocumentStore((s) => s.document);
  const dispatch = useDocumentStore((s) => s.dispatch);

  const selectedIds = useEditorStore((s) => s.selectedIds);
  const hoveredId = useEditorStore((s) => s.hoveredId);
  const activeTool = useEditorStore((s) => s.activeTool);
  const placingShapeType = useEditorStore((s) => s.placingShapeType);
  const placingContainerType = useEditorStore((s) => s.placingContainerType);
  const placingLinePreset = useEditorStore((s) => s.placingLinePreset);
  const libraryDrag = useEditorStore((s) => s.libraryDrag);
  const setLibraryDrag = useEditorStore((s) => s.setLibraryDrag);
  const smartGuidesEnabled = useEditorStore((s) => s.smartGuidesEnabled);
  const validateDangling = useEditorStore((s) => s.validateDangling);
  const viewport = useEditorStore((s) => s.viewport);
  const marquee = useEditorStore((s) => s.marquee);
  const draftConnector = useEditorStore((s) => s.draftConnector);
  const activeGuides = useEditorStore((s) => s.activeGuides);
  const activeSpacings = useEditorStore((s) => s.activeSpacings);
  const dropTargetContainerId = useEditorStore((s) => s.dropTargetContainerId);
  const editingNodeId = useEditorStore((s) => s.editingNodeId);
  const formatPainterStyle = useEditorStore((s) => s.formatPainterStyle);
  const showMinimap = useEditorStore((s) => s.showMinimap);
  const contextMenu = useEditorStore((s) => s.contextMenu);

  const setSelection = useEditorStore((s) => s.setSelection);
  const selectOnly = useEditorStore((s) => s.selectOnly);
  const toggleSelect = useEditorStore((s) => s.toggleSelect);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const setHoveredId = useEditorStore((s) => s.setHoveredId);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setViewport = useEditorStore((s) => s.setViewport);
  const setMarquee = useEditorStore((s) => s.setMarquee);
  const setDraftConnector = useEditorStore((s) => s.setDraftConnector);
  const setSmartGuidesVisual = useEditorStore((s) => s.setSmartGuidesVisual);
  const setDropTargetContainerId = useEditorStore((s) => s.setDropTargetContainerId);
  const setEditingNodeId = useEditorStore((s) => s.setEditingNodeId);
  const setFormatPainterStyle = useEditorStore((s) => s.setFormatPainterStyle);
  const showToast = useEditorStore((s) => s.showToast);
  const setContextMenu = useEditorStore((s) => s.setContextMenu);

  const [inlineDraftText, setInlineDraftText] = useState('');
  const inlineClosedRef = useRef(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const contentCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hRulerRef = useRef<HTMLCanvasElement | null>(null);
  const vRulerRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [cursorStyle, setCursorStyle] = useState('default');
  const [rotateHud, setRotateHud] = useState<{ deg: number; x: number; y: number } | null>(null);
  const [groupRotationPreview, setGroupRotationPreview] = useState<{
    bounds: Rect;
    rotationDeg: number;
  } | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [assetTick, setAssetTick] = useState(0);
  const cursorWorldRef = useRef<Point | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  useEffect(() => subscribeAssetLoaded(() => setAssetTick((t) => t + 1)), []);

  const scene = useMemo(() => buildFlattenedScene(doc), [doc]);
  const { routedWaypoints, lastRouteMs } = useRoutingWorker(scene, true);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const applySize = () => {
      rafId = null;
      const rect = el.getBoundingClientRect();
      const next = {
        width: Math.max(1, Math.floor(rect.width)),
        height: Math.max(1, Math.floor(rect.height)),
      };
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next
      );
      onViewportContainerSize?.(next);
    };
    const schedule = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applySize);
      }
    };
    applySize();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [onViewportContainerSize]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const syncCanvasDpr = useCallback(
    (canvas: HTMLCanvasElement | null, w: number, h: number) => {
      if (!canvas) return null;
      const dpr = window.devicePixelRatio || 1;
      const tw = Math.max(1, Math.floor(w * dpr));
      const th = Math.max(1, Math.floor(h * dpr));
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
      return { ctx: canvas.getContext('2d'), dpr };
    },
    []
  );

  // Layer 1: Grid & Guides
  useEffect(() => {
    const res = syncCanvasDpr(gridCanvasRef.current, size.width, size.height);
    if (!res?.ctx) return;
    renderGridLayer(res.ctx, size.width, size.height, res.dpr, doc, viewport, isDark);
  }, [doc, viewport, isDark, size, syncCanvasDpr]);

  // Layer 2: Content
  useEffect(() => {
    const res = syncCanvasDpr(contentCanvasRef.current, size.width, size.height);
    if (!res?.ctx) return;
    const stats = renderContentLayer(
      res.ctx,
      size.width,
      size.height,
      res.dpr,
      scene,
      viewport,
      routedWaypoints,
      validateDangling,
      editingNodeId,
      Boolean(doc.theme.sketchMode)
    );
    onTelemetry?.({ ...stats, workerRouteMs: lastRouteMs });
  }, [
    scene,
    viewport,
    routedWaypoints,
    validateDangling,
    editingNodeId,
    doc.theme.sketchMode,
    assetTick,
    size,
    syncCanvasDpr,
    onTelemetry,
    lastRouteMs,
  ]);

  // Layer 3: Overlay
  useEffect(() => {
    const res = syncCanvasDpr(overlayCanvasRef.current, size.width, size.height);
    if (!res?.ctx) return;
    renderOverlayLayer(
      res.ctx,
      size.width,
      size.height,
      res.dpr,
      scene,
      viewport,
      {
        selectedIds,
        hoveredId,
        hoveredGroupId,
        activeTool,
        marquee,
        draftConnector,
        activeGuides,
        activeSpacings,
        dropTargetContainerId,
        editingNodeId,
        routedWaypoints,
        validateDangling,
        groupRotationPreview,
      },
      isDark
    );
  }, [
    scene,
    viewport,
    selectedIds,
    hoveredId,
    hoveredGroupId,
    activeTool,
    marquee,
    draftConnector,
    activeGuides,
    activeSpacings,
    dropTargetContainerId,
    editingNodeId,
    routedWaypoints,
    validateDangling,
    groupRotationPreview,
    isDark,
    size,
    syncCanvasDpr,
  ]);

  const redrawRulers = useCallback(() => {
    const hRes = syncCanvasDpr(hRulerRef.current, size.width, RULER_SIZE);
    const vRes = syncCanvasDpr(vRulerRef.current, RULER_SIZE, size.height);
    const dpr = window.devicePixelRatio || 1;
    renderRulers(
      hRes?.ctx ?? null,
      vRes?.ctx ?? null,
      size.width,
      size.height,
      dpr,
      viewport,
      cursorWorldRef.current,
      isDark
    );
  }, [size, viewport, isDark, syncCanvasDpr]);

  useEffect(() => {
    redrawRulers();
  }, [redrawRulers]);

  const hitTestTopShape = useCallback(
    (worldPt: Point, extraTolPx = 2): ShapeNode | null => {
      const tolWorld = extraTolPx / Math.max(viewport.zoom, 0.25);
      const candidates = scene.spatialIndex.queryRect({
        x: worldPt.x - tolWorld - 10,
        y: worldPt.y - tolWorld - 10,
        w: (tolWorld + 10) * 2,
        h: (tolWorld + 10) * 2,
      });
      if (candidates.length === 0) return null;
      const candidateSet = new Set(candidates.map((c) => c.id));
      for (let i = scene.shapes.length - 1; i >= 0; i--) {
        const s = scene.shapes[i];
        if (!candidateSet.has(s.id)) continue;
        if (hitTestShape(worldPt, s, tolWorld)) {
          return s;
        }
      }
      return null;
    },
    [scene, viewport.zoom]
  );

  const hitTestTopConnector = useCallback(
    (worldPt: Point, tolPx = 7): ConnectorNode | null => {
      const tol = tolPx / Math.max(viewport.zoom, 0.25);
      for (let i = scene.connectors.length - 1; i >= 0; i--) {
        const c = scene.connectors[i];
        const res = resolveConnectorGeometry(c, scene.shapeMap, routedWaypoints);
        if (!res) continue;
        if (hitTestPolyline(worldPt, res.points, tol)) {
          return c;
        }
        // Also allow clicking/double-clicking directly on a connector's label pill (single or multi-line)
        if (c.labels && c.labels.length > 0) {
          for (const lbl of c.labels) {
            if (!lbl.text) continue;
            const pos = getPointAtRatio(res.points, lbl.t);
            const lines = lbl.text.split('\n');
            const longest = Math.max(...lines.map((l) => l.length));
            const halfW = Math.max(24, Math.min(110, longest * 3.8 + 10));
            const halfH = Math.max(12, lines.length * 9 + 6);
            if (
              Math.abs(worldPt.x - pos.x) <= halfW &&
              Math.abs(worldPt.y - pos.y) <= halfH
            ) {
              return c;
            }
          }
        }
      }
      return null;
    },
    [scene.connectors, scene.shapeMap, routedWaypoints, viewport.zoom]
  );

  const hitTestGroupArea = useCallback(
    (worldPt: Point): GroupNode | null => {
      let best: GroupNode | null = null;
      let bestArea = Infinity;
      for (const group of scene.groups) {
        if (group.childIds.length === 0) continue;
        const shapes = group.childIds
          .map((cid) => scene.shapeMap.get(cid))
          .filter((s): s is ShapeNode => Boolean(s));
        if (shapes.length === 0) continue;
        const rot = group.rotation ?? 0;
        const bounds = computeOrientedBounds(shapes, rot);
        if (!bounds) continue;
        const center: Point = {
          x: bounds.x + bounds.w / 2,
          y: bounds.y + bounds.h / 2,
        };
        const localPt = rot ? rotatePointAround(worldPt, center, -rot) : worldPt;
        if (rectContainsPoint(bounds, localPt)) {
          const area = bounds.w * bounds.h;
          if (area < bestArea) {
            bestArea = area;
            best = group;
          }
        }
      }
      return best;
    },
    [scene.groups, scene.shapeMap]
  );

  const resolveDropTarget = useCallback(
    (worldPt: Point, ignoreConnId?: string): { endpoint: ConnectorEndpoint; snapPoint: Point; shapeId?: string; portId?: string } => {
      const shape = hitTestTopShape(worldPt, 10);
      if (shape && !shape.locked) {
        const port = hitTestShapePort(worldPt, shape, viewport.zoom, 14);
        if (port && canConnectToPort(scene.connectors, shape, port.id, ignoreConnId)) {
          return {
            endpoint: { kind: 'port', shapeId: shape.id, portId: port.id },
            snapPoint: getPortWorldPosition(shape, port),
            shapeId: shape.id,
            portId: port.id,
          };
        }
        return {
          endpoint: { kind: 'floating', shapeId: shape.id },
          snapPoint: getShapeCenter(shape),
          shapeId: shape.id,
        };
      }
      return {
        endpoint: { kind: 'free', point: worldPt },
        snapPoint: worldPt,
      };
    },
    [hitTestTopShape, viewport.zoom, scene.connectors]
  );

  const getPointerCoords = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const screen: Point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const world = screenToWorld(screen, viewport);
      return { screen, world };
    },
    [viewport]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const screenPoint: Point = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setViewport((prev) => zoomViewportAtPoint(prev, screenPoint, prev.zoom * factor));
    },
    [setViewport]
  );

  const dropLibraryItemAtWorld = useCallback(
    (
      kind: 'shape' | 'container' | 'line',
      itemType: string,
      world: Point
    ) => {
      const gridSize = scene.page?.grid.size ?? 20;
      const snap = Boolean(scene.page?.grid.snap);
      const wx = snapValue(world.x, gridSize, snap);
      const wy = snapValue(world.y, gridSize, snap);

      if (kind === 'container') {
        const id = genId('cont');
        const cont = createContainerNodeFromDefinition(itemType, id, wx, wy);
        dispatch(createAddContainerCommand(cont));
        selectOnly(id);
        return;
      }

      if (kind === 'line') {
        const id = genId('line');
        const halfLen = 80;
        const lineNode = createStandaloneLineNode(
          id,
          { x: wx - halfLen, y: wy },
          { x: wx + halfLen, y: wy },
          (itemType as StandaloneLinePreset) || 'solid'
        );
        dispatch(createAddConnectorCommand(lineNode));
        selectOnly(id);
        return;
      }

      if (itemType === 'textbox') {
        const hitConn = hitTestTopConnector(world, 18);
        if (hitConn && !hitConn.locked) {
          selectOnly(hitConn.id);
          setEditingNodeId(hitConn.id);
          return;
        }
      }

      const id = genId('shape');
      const node = createShapeNodeFromDefinition(itemType, id, wx, wy);
      const enclosing = findEnclosingContainer(scene.containers, { x: wx, y: wy });
      if (enclosing) node.parentId = enclosing.id;
      dispatch(createAddNodesCommand([node], `Drop ${itemType}`));
      selectOnly(id);
    },
    [scene.page, scene.containers, dispatch, selectOnly, hitTestTopConnector, setEditingNodeId]
  );

  // Cross-OS Pointer-Based Library Drop listener (Windows WebView2 / Linux / macOS)
  useEffect(() => {
    if (!libraryDrag) return;
    const onPointerUp = (e: PointerEvent) => {
      const stageEl = stageRef.current;
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect();
        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          const world = screenToWorld(
            { x: e.clientX - rect.left, y: e.clientY - rect.top },
            viewport
          );
          dropLibraryItemAtWorld(libraryDrag.kind, libraryDrag.itemType, world);
        }
      }
      setLibraryDrag(null);
    };
    const onCancel = () => setLibraryDrag(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLibraryDrag(null);
    };
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [libraryDrag, viewport, dropLibraryItemAtWorld, setLibraryDrag]);

  // Drag-and-drop from Left Library Panel OR desktop image files onto Canvas
  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (
      e.dataTransfer.types.includes('application/x-flowforge-shape') ||
      e.dataTransfer.types.includes('application/x-flowforge-container') ||
      e.dataTransfer.types.includes('Files')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const world = screenToWorld(
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
        viewport
      );

      // Handle desktop .ffd / .json document or image / SVG file drop directly onto canvas
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files);
        if (onDropDocumentFile) {
          const docFile = files.find((f) => /\.(ffd|json)$/i.test(f.name));
          if (docFile) {
            e.preventDefault();
            onDropDocumentFile(docFile);
            return;
          }
        }
        if (onDropImageFile) {
          const imgFile = files.find(
            (f) =>
              f.type.startsWith('image/') ||
              /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name)
          );
          if (imgFile) {
            e.preventDefault();
            onDropImageFile(imgFile, world);
            return;
          }
        }
      }

      const containerType = e.dataTransfer.getData('application/x-flowforge-container');
      const shapeType = e.dataTransfer.getData('application/x-flowforge-shape');
      if (!shapeType && !containerType) return;

      e.preventDefault();
      const gridSize = scene.page?.grid.size ?? 20;
      const snap = Boolean(scene.page?.grid.snap);
      const wx = snapValue(world.x, gridSize, snap);
      const wy = snapValue(world.y, gridSize, snap);

      if (containerType) {
        const id = genId('cont');
        const cont = createContainerNodeFromDefinition(containerType, id, wx, wy);
        dispatch(createAddContainerCommand(cont));
        selectOnly(id);
        return;
      }

      // If user drags a Text (`textbox`) shape directly onto a connector, attach it as that connector's label!
      if (shapeType === 'textbox') {
        const hitConn = hitTestTopConnector(world, 18);
        if (hitConn && !hitConn.locked) {
          selectOnly(hitConn.id);
          setEditingNodeId(hitConn.id);
          return;
        }
      }

      const id = genId('shape');
      const node = createShapeNodeFromDefinition(shapeType, id, wx, wy);
      const enclosing = findEnclosingContainer(scene.containers, { x: wx, y: wy });
      if (enclosing) node.parentId = enclosing.id;
      dispatch(createAddNodesCommand([node], `Drop ${shapeType}`));
      selectOnly(id);
    },
    [
      viewport,
      scene.page,
      scene.containers,
      dispatch,
      selectOnly,
      hitTestTopConnector,
      setEditingNodeId,
      onDropImageFile,
      onDropDocumentFile,
    ]
  );

  // Drag from Horizontal or Vertical Ruler to add persistent PageGuide
  const handleRulerClick = useCallback(
    (axis: 'x' | 'y', e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const screenPos = axis === 'x' ? e.clientX - rect.left : e.clientY - rect.top;
      const worldPos =
        axis === 'x'
          ? (screenPos - viewport.offsetX) / viewport.zoom
          : (screenPos - viewport.offsetY) / viewport.zoom;
      dispatch(
        createAddPageGuideCommand({
          id: genId('guide'),
          axis,
          position: Math.round(worldPos),
        })
      );
    },
    [viewport, dispatch]
  );

  // Sync inline draft whenever editingNodeId opens (whether via double-click, context menu, or Enter/F2)
  useEffect(() => {
    if (!editingNodeId) return;
    inlineClosedRef.current = false;
    const shape = scene.shapeMap.get(editingNodeId);
    if (shape) {
      setInlineDraftText(shape.text?.content ?? '');
      return;
    }
    const conn = scene.connectors.find((c) => c.id === editingNodeId);
    if (conn) {
      const centerLbl = getConnectorCenterLabel(conn.labels);
      setInlineDraftText(centerLbl?.text ?? '');
      return;
    }
    const cont = scene.containerMap.get(editingNodeId);
    if (cont) {
      setInlineDraftText(cont.title ?? '');
    }
  }, [editingNodeId]);

  const cancelInlineText = useCallback(() => {
    inlineClosedRef.current = true;
    setEditingNodeId(null);
  }, [setEditingNodeId]);

  const commitInlineText = useCallback(
    (overrideText?: string) => {
      if (!editingNodeId || inlineClosedRef.current) return;
      inlineClosedRef.current = true;
      const finalValue = overrideText !== undefined ? overrideText : inlineDraftText;

      const shape = scene.shapeMap.get(editingNodeId);
      if (shape) {
        dispatch(
          createUpdateShapeTextCommand(shape.id, { content: finalValue }, true)
        );
      } else {
        const conn = scene.connectors.find((c) => c.id === editingNodeId);
        if (conn) {
          const nextLabels = upsertConnectorCenterLabel(conn.labels, finalValue);
          dispatch(
            createUpdateConnectorCommand(conn.id, {
              labels: nextLabels,
            })
          );
        } else {
          const cont = scene.containerMap.get(editingNodeId);
          if (cont) {
            const trimmedTitle = finalValue.trim();
            if (trimmedTitle && trimmedTitle !== cont.title) {
              dispatch(createUpdateContainerCommand(cont.id, { title: trimmedTitle }));
            }
          }
        }
      }
      setEditingNodeId(null);
    },
    [
      editingNodeId,
      inlineDraftText,
      scene.shapeMap,
      scene.connectors,
      scene.containerMap,
      dispatch,
      setEditingNodeId,
    ]
  );

  const openInlineEditor = useCallback(
    (nodeId: string) => {
      const shape = scene.shapeMap.get(nodeId);
      if (shape && !shape.locked) {
        inlineClosedRef.current = false;
        setInlineDraftText(shape.text?.content ?? '');
        setEditingNodeId(shape.id);
        return;
      }
      const conn = scene.connectors.find((c) => c.id === nodeId);
      if (conn && !conn.locked) {
        inlineClosedRef.current = false;
        const centerLbl = getConnectorCenterLabel(conn.labels);
        setInlineDraftText(centerLbl?.text ?? '');
        setEditingNodeId(conn.id);
        return;
      }
      const cont = scene.containerMap.get(nodeId);
      if (cont && !cont.locked) {
        inlineClosedRef.current = false;
        setInlineDraftText(cont.title ?? '');
        setEditingNodeId(cont.id);
      }
    },
    [scene.shapeMap, scene.connectors, scene.containerMap, setEditingNodeId]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const world = screenToWorld(
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
        viewport
      );
      // 1. Double-click an existing connector waypoint to delete it (PRD 4.4 #5)
      if (selectedIds.length === 1) {
        const conn = scene.connectors.find((c) => c.id === selectedIds[0]);
        if (conn && conn.waypoints.length > 0) {
          const hitR = 9 / Math.max(viewport.zoom, 0.25);
          const idx = conn.waypoints.findIndex(
            (wp) => Math.hypot(wp.x - world.x, wp.y - world.y) <= hitR
          );
          if (idx >= 0) {
            const nextWps = conn.waypoints.filter((_, i) => i !== idx);
            dispatch(createUpdateConnectorCommand(conn.id, { waypoints: nextWps }));
            return;
          }
        }
      }

      // 2. Double-click shape -> inline text editor
      const hitShape = hitTestTopShape(world);
      if (hitShape && !hitShape.locked) {
        selectOnly(hitShape.id);
        openInlineEditor(hitShape.id);
        return;
      }

      // 3. Double-click connector -> inline label editor
      const hitConn = hitTestTopConnector(world);
      if (hitConn && !hitConn.locked) {
        selectOnly(hitConn.id);
        openInlineEditor(hitConn.id);
        return;
      }

      // 4. Double-click container / swimlane header -> inline title rename
      const hitCont = findEnclosingContainer(scene.containers, world);
      if (hitCont && !hitCont.locked && world.y <= hitCont.y + 34) {
        selectOnly(hitCont.id);
        openInlineEditor(hitCont.id);
      }
    },
    [
      viewport,
      selectedIds,
      scene.connectors,
      scene.containers,
      dispatch,
      hitTestTopShape,
      hitTestTopConnector,
      selectOnly,
      openInlineEditor,
    ]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const world = screenToWorld({ x: screenX, y: screenY }, viewport);
      const hitShape = hitTestTopShape(world);
      if (hitShape && !selectedIds.includes(hitShape.id)) {
        selectOnly(hitShape.id);
      } else if (!hitShape) {
        const hitConn = hitTestTopConnector(world);
        if (hitConn && !selectedIds.includes(hitConn.id)) {
          selectOnly(hitConn.id);
        } else if (!hitConn) {
          const hitCont = findEnclosingContainer(scene.containers, world);
          if (hitCont && hitCont.containerType === 'swimlane' && !selectedIds.includes(hitCont.id)) {
            selectOnly(hitCont.id);
          }
        }
      }
      setContextMenu({ screenX, screenY, world });
    },
    [
      viewport,
      hitTestTopShape,
      hitTestTopConnector,
      scene.containers,
      selectedIds,
      selectOnly,
      setContextMenu,
    ]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const { screen, world } = getPointerCoords(e);
      if (contextMenu) setContextMenu(null);
      if (editingNodeId) commitInlineText();
      e.currentTarget.setPointerCapture(e.pointerId);

      // Pan mode
      if (e.button === 1 || spacePressed || activeTool === 'pan') {
        dragRef.current = { kind: 'pan', lastScreen: screen };
        setCursorStyle('grabbing');
        return;
      }
      if (e.button !== 0) return;

      // Format Painter mode: click a target shape to apply copied style
      if (formatPainterStyle) {
        const targetShape = hitTestTopShape(world);
        if (targetShape && !targetShape.locked) {
          dispatch(createPasteStyleCommand([targetShape.id], formatPainterStyle));
          selectOnly(targetShape.id);
          showToast('Gaya berhasil diterapkan');
        }
        setFormatPainterStyle(null);
        return;
      }

      // Free Text tool (T): if clicked on/near a connector or shape, edit its label directly;
      // otherwise create a new textbox on empty canvas.
      if (activeTool === 'text') {
        const hitConn = hitTestTopConnector(world, 18);
        if (hitConn && !hitConn.locked) {
          selectOnly(hitConn.id);
          setActiveTool('select');
          openInlineEditor(hitConn.id);
          return;
        }
        const hitShape = hitTestTopShape(world);
        if (hitShape && !hitShape.locked) {
          selectOnly(hitShape.id);
          setActiveTool('select');
          openInlineEditor(hitShape.id);
          return;
        }
        const id = genId('txt');
        const txtNode = createShapeNodeFromDefinition('textbox', id, world.x, world.y);
        txtNode.text = { ...txtNode.text, content: 'Teks baru' };
        dispatch(createAddNodesCommand([txtNode], 'Add text box'));
        selectOnly(id);
        setActiveTool('select');
        setInlineDraftText('Teks baru');
        setEditingNodeId(id);
        return;
      }

      // Click-to-place Container tool from Library (Phase 15)
      if (activeTool === 'place' && placingContainerType) {
        const gridSize = scene.page?.grid.size ?? 20;
        const snap = Boolean(scene.page?.grid.snap);
        const id = genId('cont');
        const cont = createContainerNodeFromDefinition(
          placingContainerType,
          id,
          snapValue(world.x, gridSize, snap),
          snapValue(world.y, gridSize, snap)
        );
        dispatch(createAddContainerCommand(cont));
        selectOnly(id);
        setActiveTool('select');
        return;
      }

      // Click-to-place tool from Library
      if (activeTool === 'place' && placingShapeType) {
        if (placingShapeType === 'textbox') {
          const hitConn = hitTestTopConnector(world, 18);
          if (hitConn && !hitConn.locked) {
            selectOnly(hitConn.id);
            setActiveTool('select');
            openInlineEditor(hitConn.id);
            return;
          }
        }
        const gridSize = scene.page?.grid.size ?? 20;
        const snap = Boolean(scene.page?.grid.snap);
        const id = genId('shape');
        const node = createShapeNodeFromDefinition(
          placingShapeType,
          id,
          snapValue(world.x, gridSize, snap),
          snapValue(world.y, gridSize, snap)
        );
        dispatch(createAddNodesCommand([node], `Place ${placingShapeType}`));
        selectOnly(id);
        setActiveTool('select');
        return;
      }

      // Click-to-place Standalone Line from Library (Phase 17)
      if (activeTool === 'place' && placingLinePreset) {
        dropLibraryItemAtWorld('line', placingLinePreset, world);
        setActiveTool('select');
        return;
      }

      // Standalone Line tool (L): click-and-drag to draw a free line (Shift snaps 15°)
      if (activeTool === 'line') {
        const gridSize = scene.page?.grid.size ?? 20;
        const snap = Boolean(scene.page?.grid.snap) && !e.altKey;
        const startPt = {
          x: snapValue(world.x, gridSize, snap),
          y: snapValue(world.y, gridSize, snap),
        };
        dragRef.current = {
          kind: 'draw-line',
          startWorld: startPt,
          currentWorld: startPt,
        };
        setDraftConnector({
          from: { kind: 'free', point: startPt },
          startPoint: startPt,
          currentPoint: startPt,
        });
        return;
      }

      // Connector tool: start drag-connect from shape port or floating center
      if (activeTool === 'connector') {
        const target = resolveDropTarget(world);
        dragRef.current = {
          kind: 'connect',
          from: target.endpoint,
          startPoint: target.snapPoint,
        };
        setDraftConnector({
          from: target.endpoint,
          startPoint: target.snapPoint,
          currentPoint: world,
        });
        return;
      }

      // 1. Check selected connector handles (reconnect endpoints, drag waypoints, or drag midpoint to insert)
      if (selectedIds.length === 1) {
        const selConn = scene.connectors.find((c) => c.id === selectedIds[0]);
        if (selConn && !selConn.locked) {
          const res = resolveConnectorGeometry(selConn, scene.shapeMap, routedWaypoints);
          if (res && res.points.length >= 2) {
            const r = 9 / Math.max(viewport.zoom, 0.25);
            const pStart = res.points[0];
            const pEnd = res.points[res.points.length - 1];
            if (Math.hypot(world.x - pStart.x, world.y - pStart.y) <= r) {
              dragRef.current = {
                kind: 'reconnect',
                connectorId: selConn.id,
                end: 'from',
                coalesceKey: `reconnect-${Date.now()}`,
              };
              return;
            }
            if (Math.hypot(world.x - pEnd.x, world.y - pEnd.y) <= r) {
              dragRef.current = {
                kind: 'reconnect',
                connectorId: selConn.id,
                end: 'to',
                coalesceKey: `reconnect-${Date.now()}`,
              };
              return;
            }

            // Existing waypoint drag
            const wpIdx = selConn.waypoints.findIndex(
              (wp) => Math.hypot(world.x - wp.x, world.y - wp.y) <= r
            );
            if (wpIdx >= 0) {
              dragRef.current = {
                kind: 'waypoint',
                connectorId: selConn.id,
                waypointIndex: wpIdx,
                coalesceKey: `wp-${Date.now()}`,
              };
              return;
            }

            // Dragging the connector's existing center label pill slides its t ratio along the line
            const centerLbl = getConnectorCenterLabel(selConn.labels);
            if (centerLbl && centerLbl.text) {
              const lblPos = getPointAtRatio(res.points, centerLbl.t);
              const lines = centerLbl.text.split('\n');
              const longest = Math.max(...lines.map((l) => l.length));
              const halfW = Math.max(24, Math.min(110, longest * 3.8 + 10));
              const halfH = Math.max(12, lines.length * 9 + 6);
              if (
                Math.abs(world.x - lblPos.x) <= halfW &&
                Math.abs(world.y - lblPos.y) <= halfH
              ) {
                dragRef.current = {
                  kind: 'drag-label',
                  connectorId: selConn.id,
                  startScreen: screen,
                  started: false,
                  coalesceKey: `lbl-pos-${Date.now()}`,
                };
                return;
              }
            }

            // Midpoint handle -> defer waypoint insertion until pointer drags >= 4px
            // so double-clicking the center of a connector cleanly opens the label editor!
            const mids = getConnectorSegmentMidpoints(res.points);
            const hitMid = mids.find(
              (m) => Math.hypot(world.x - m.point.x, world.y - m.point.y) <= r
            );
            if (hitMid) {
              // Never copy 19 sampled Bezier curve vertices into manual waypoints!
              const baseWps =
                selConn.waypoints.length > 0
                  ? [...selConn.waypoints]
                  : res.isCurved || selConn.routing === 'straight'
                    ? []
                    : res.points.slice(1, -1);
              dragRef.current = {
                kind: 'pending-midpoint',
                connectorId: selConn.id,
                segmentIndex: res.isCurved ? 0 : hitMid.segmentIndex,
                startScreen: screen,
                baseWaypoints: baseWps,
              };
              return;
            }
          }
        }
      }

      // 2. PRIORITIZE Transform / Resize Handles + Outer-Corner Rotate on selected shape(s) BEFORE Ports/Quick-Create
      if (selectedIds.length === 1) {
        const single = scene.shapeMap.get(selectedIds[0]);
        if (single && !single.locked) {
          const handles = getShapeTransformHandles(single, viewport.zoom, true);
          const hitHandle = hitTestTransformHandles(world, handles, viewport.zoom, 9);
          if (hitHandle) {
            const coalesceKey = `transform-${hitHandle}-${Date.now()}`;
            if (hitHandle === 'rotate') {
              const center = getShapeCenter(single);
              dragRef.current = {
                kind: 'rotate',
                coalesceKey,
                shapeId: single.id,
                center,
                startAngleRad: Math.atan2(world.y - center.y, world.x - center.x),
                initialRotation: single.rotation,
              };
              setCursorStyle(getRotateCursor('top', single.rotation));
            } else if (hitHandle === 'radius') {
              dragRef.current = {
                kind: 'radius',
                coalesceKey,
                shapeId: single.id,
                initialShape: structuredClone(single),
              };
            } else {
              dragRef.current = {
                kind: 'resize',
                coalesceKey,
                shapeId: single.id,
                handle: hitHandle,
                initialRect: { x: single.x, y: single.y, w: single.w, h: single.h },
                initialRotation: single.rotation,
                aspectLocked: Boolean(single.aspectLocked),
                startWorld: world,
              };
            }
            return;
          }

          // Figma-style outer corner rotate zone (outside the 4 corners, never steals inner resize!)
          const outerCorner = hitTestOuterCornerRotateZone(
            world,
            { x: single.x, y: single.y, w: single.w, h: single.h },
            viewport.zoom,
            single.rotation
          );
          if (outerCorner) {
            const center = getShapeCenter(single);
            dragRef.current = {
              kind: 'rotate',
              coalesceKey: `transform-rotate-${Date.now()}`,
              shapeId: single.id,
              center,
              startAngleRad: Math.atan2(world.y - center.y, world.x - center.x),
              initialRotation: single.rotation,
            };
            setCursorStyle(getRotateCursor(outerCorner, single.rotation));
            return;
          }
        }
      }

      // 2b. Check Group / Multi-Selection 8 resize handles + top & outer-corner rotate handles (OBB-aligned!)
      if (selectedIds.length > 1) {
        const unlockedShapes = selectedIds
          .map((id) => scene.shapeMap.get(id))
          .filter((s): s is ShapeNode => Boolean(s && !s.locked));
        if (unlockedShapes.length >= 2) {
          const selSet = new Set(selectedIds);
          const matchingGroup = scene.groups.find(
            (g) =>
              g.childIds.length > 0 &&
              g.childIds.every((cid) => selSet.has(cid)) &&
              unlockedShapes.every((s) => g.childIds.includes(s.id))
          );
          const groupRot = matchingGroup?.rotation ?? 0;
          const merged = computeOrientedBounds(unlockedShapes, groupRot);
          if (merged) {
            const collectGroupConnSnapshots = (): GroupConnectorSnapshot[] => {
              const shapeIdSet = new Set(unlockedShapes.map((s) => s.id));
              const out: GroupConnectorSnapshot[] = [];
              for (const c of scene.connectors) {
                if (c.locked) continue;
                const explicit = selSet.has(c.id);
                const fromIn = c.from.kind === 'free' ? explicit : shapeIdSet.has(c.from.shapeId);
                const toIn = c.to.kind === 'free' ? explicit : shapeIdSet.has(c.to.shapeId);
                if (
                  fromIn &&
                  toIn &&
                  (c.waypoints.length > 0 || c.from.kind === 'free' || c.to.kind === 'free')
                ) {
                  out.push({
                    id: c.id,
                    fromFree: c.from.kind === 'free' ? { ...c.from.point } : undefined,
                    toFree: c.to.kind === 'free' ? { ...c.to.point } : undefined,
                    waypoints: c.waypoints.map((wp) => ({ ...wp })),
                  });
                }
              }
              return out;
            };

            const handles = getRectResizeHandles(merged, groupRot);
            const hitHandle = hitTestTransformHandles(world, handles, viewport.zoom, 9);
            if (hitHandle && hitHandle !== 'rotate' && hitHandle !== 'radius') {
              const axisBounds = mergeRects(unlockedShapes.map((s) => getShapeAABB(s))) ?? merged;
              const shapeSnapshots: GroupShapeSnapshot[] = unlockedShapes.map((s) => ({
                id: s.id,
                x: s.x,
                y: s.y,
                w: s.w,
                h: s.h,
              }));
              dragRef.current = {
                kind: 'resize-group',
                coalesceKey: `group-resize-${hitHandle}-${Date.now()}`,
                handle: hitHandle,
                initialBounds: axisBounds,
                shapeSnapshots,
                connectorSnapshots: collectGroupConnSnapshots(),
                startWorld: world,
              };
              return;
            }

            // Check top group rotate dot OR Figma-style 4 outer corners (oriented to groupRot!)
            const topRotPt = getRectRotateHandle(merged, viewport.zoom, groupRot);
            const hitTopRot =
              Math.hypot(world.x - topRotPt.x, world.y - topRotPt.y) <=
              10 / Math.max(viewport.zoom, 0.15);
            const outerCorner = hitTopRot
              ? null
              : hitTestOuterCornerRotateZone(world, merged, viewport.zoom, groupRot);
            if (hitTopRot || outerCorner) {
              const center: Point = {
                x: merged.x + merged.w / 2,
                y: merged.y + merged.h / 2,
              };
              const groupSnapshots = scene.groups
                .filter((g) => g.childIds.some((cid) => selSet.has(cid)))
                .map((g) => ({ id: g.id, rotation: g.rotation ?? 0 }));
              dragRef.current = {
                kind: 'rotate-group',
                coalesceKey: `group-rotate-${Date.now()}`,
                center,
                initialBounds: merged,
                initialGroupRotation: groupRot,
                startAngleRad: Math.atan2(world.y - center.y, world.x - center.x),
                shapeSnapshots: unlockedShapes.map((s) => ({
                  id: s.id,
                  x: s.x,
                  y: s.y,
                  w: s.w,
                  h: s.h,
                  rotation: s.rotation,
                })),
                connectorSnapshots: collectGroupConnSnapshots(),
                groupSnapshots,
              };
              setGroupRotationPreview({ bounds: merged, rotationDeg: groupRot });
              setCursorStyle(getRotateCursor(outerCorner ?? 'top', groupRot));
              return;
            }
          }
        }
      }

      // 3. Check outer Quick-Create / Quick-Link arrows (click = quick-create, drag >= 5px = connect!)
      const quickCandidate =
        (hoveredId ? scene.shapeMap.get(hoveredId) : undefined) ??
        (selectedIds.length === 1 ? scene.shapeMap.get(selectedIds[0]) : undefined);
      if (quickCandidate && !quickCandidate.locked) {
        const qDir = hitTestQuickCreateHandle(world, quickCandidate, viewport.zoom, 10);
        if (qDir) {
          const matchingPort =
            quickCandidate.ports.find((p) => p.direction === qDir) ??
            quickCandidate.ports[0];
          const portEndpoint: ConnectorEndpoint = matchingPort
            ? { kind: 'port', shapeId: quickCandidate.id, portId: matchingPort.id }
            : { kind: 'floating', shapeId: quickCandidate.id };
          const portPos = matchingPort
            ? getPortWorldPosition(quickCandidate, matchingPort)
            : getShapeCenter(quickCandidate);
          dragRef.current = {
            kind: 'pending-quick-arrow',
            shape: quickCandidate,
            direction: qDir,
            startScreen: screen,
            portEndpoint,
            portPos,
          };
          return;
        }
      }

      // 4. Check UNSELECTED hovered shape's Ports -> Hover-Link mode (never steals resize on selected shapes!)
      if (hoveredId && !selectedIds.includes(hoveredId)) {
        const hovShape = scene.shapeMap.get(hoveredId);
        if (hovShape && !hovShape.locked) {
          const hitPort = hitTestShapePort(world, hovShape, viewport.zoom, 10);
          if (hitPort && canConnectToPort(scene.connectors, hovShape, hitPort.id)) {
            const portPos = getPortWorldPosition(hovShape, hitPort);
            const fromEp: ConnectorEndpoint = {
              kind: 'port',
              shapeId: hovShape.id,
              portId: hitPort.id,
            };
            dragRef.current = {
              kind: 'connect',
              from: fromEp,
              startPoint: portPos,
            };
            setDraftConnector({
              from: fromEp,
              startPoint: portPos,
              currentPoint: world,
            });
            return;
          }
        }
      }

      // 5. Check shape hit
      const hitShape = hitTestTopShape(world);
      if (hitShape) {
        // Click link badge (top-right corner) -> jump to linked page!
        if (hitShape.pageLinkId) {
          const badgeX = hitShape.x + hitShape.w - 8;
          const badgeY = hitShape.y + 8;
          if (Math.hypot(world.x - badgeX, world.y - badgeY) <= 10 / Math.max(viewport.zoom, 0.3)) {
            dispatch(createSwitchPageCommand(hitShape.pageLinkId));
            clearSelection();
            showToast('Berpindah ke halaman tertaut');
            return;
          }
        }
        const layer = scene.nodeLayerMap.get(hitShape.id);
        if (layer?.locked) return;

        let nextSelection: string[];
        if (e.shiftKey) {
          toggleSelect(hitShape.id);
          return;
        } else if (selectedIds.includes(hitShape.id)) {
          nextSelection = expandSelectionWithGroups(doc, selectedIds);
        } else {
          nextSelection = expandSelectionWithGroups(doc, [hitShape.id]);
          if (nextSelection.length === 1) selectOnly(nextSelection[0]);
          else setSelection(nextSelection);
        }

        const movableShapes = nextSelection
          .map((id) => scene.shapeMap.get(id))
          .filter((s): s is ShapeNode => Boolean(s && !s.locked));
        const merged = mergeRects(movableShapes.map((s) => getShapeAABB(s)));

        if (merged) {
          dragRef.current = {
            kind: 'move',
            coalesceKey: `move-${Date.now()}`,
            startWorld: world,
            initialBounds: merged,
            lastAppliedDelta: { x: 0, y: 0 },
            nodeIds: nextSelection,
          };
          setCursorStyle('move');
        }
        return;
      }

      // 6. Check connector hit (expands to group if connector is grouped)
      const hitConn = hitTestTopConnector(world);
      if (hitConn) {
        if (e.shiftKey) {
          toggleSelect(hitConn.id);
        } else {
          const expanded = expandSelectionWithGroups(doc, [hitConn.id]);
          if (expanded.length > 1) {
            setSelection(expanded);
            const movableShapes = expanded
              .map((id) => scene.shapeMap.get(id))
              .filter((s): s is ShapeNode => Boolean(s && !s.locked));
            const merged = mergeRects(movableShapes.map((s) => getShapeAABB(s)));
            if (merged) {
              dragRef.current = {
                kind: 'move',
                coalesceKey: `move-${Date.now()}`,
                startWorld: world,
                initialBounds: merged,
                lastAppliedDelta: { x: 0, y: 0 },
                nodeIds: expanded,
              };
              setCursorStyle('move');
            }
          } else {
            selectOnly(hitConn.id);
            // Allow dragging the entire body of a standalone/free line cleanly!
            if (
              !hitConn.locked &&
              hitConn.from.kind === 'free' &&
              hitConn.to.kind === 'free'
            ) {
              dragRef.current = {
                kind: 'move-connector',
                connectorId: hitConn.id,
                startWorld: world,
                initialFrom: { ...hitConn.from.point },
                initialTo: { ...hitConn.to.point },
                initialWaypoints: hitConn.waypoints.map((wp) => ({ ...wp })),
                coalesceKey: `move-line-${Date.now()}`,
              };
              setCursorStyle('move');
            }
          }
        }
        return;
      }

      // 6a. Check Group Area click/drag (clicking empty space inside a Group's bounding box selects & moves the entire Group)
      const hitGroup = hitTestGroupArea(world);
      if (hitGroup) {
        const groupMembers = expandSelectionWithGroups(doc, hitGroup.childIds);
        let nextSelection: string[];
        if (e.shiftKey) {
          const allSelected = groupMembers.every((id) => selectedIds.includes(id));
          nextSelection = allSelected
            ? selectedIds.filter((id) => !groupMembers.includes(id))
            : Array.from(new Set([...selectedIds, ...groupMembers]));
          setSelection(nextSelection);
          return;
        } else if (groupMembers.every((id) => selectedIds.includes(id))) {
          nextSelection = expandSelectionWithGroups(doc, selectedIds);
        } else {
          nextSelection = groupMembers;
          setSelection(nextSelection);
        }

        const movableShapes = nextSelection
          .map((id) => scene.shapeMap.get(id))
          .filter((s): s is ShapeNode => Boolean(s && !s.locked));
        const merged = mergeRects(movableShapes.map((s) => getShapeAABB(s)));
        if (merged) {
          dragRef.current = {
            kind: 'move',
            coalesceKey: `move-${Date.now()}`,
            startWorld: world,
            initialBounds: merged,
            lastAppliedDelta: { x: 0, y: 0 },
            nodeIds: nextSelection,
          };
          setCursorStyle('move');
        }
        return;
      }

      // 6b. Check selected container corner resize handles
      if (selectedIds.length === 1) {
        const selCont = scene.containerMap.get(selectedIds[0]);
        if (selCont && !selCont.locked) {
          const r = 9 / Math.max(viewport.zoom, 0.25);
          const corners: Array<{ id: ResizeHandleId; pt: Point }> = [
            { id: 'nw', pt: { x: selCont.x, y: selCont.y } },
            { id: 'ne', pt: { x: selCont.x + selCont.w, y: selCont.y } },
            { id: 'se', pt: { x: selCont.x + selCont.w, y: selCont.y + selCont.h } },
            { id: 'sw', pt: { x: selCont.x, y: selCont.y + selCont.h } },
          ];
          const hitCorner = corners.find(
            (c) => Math.hypot(world.x - c.pt.x, world.y - c.pt.y) <= r
          );
          if (hitCorner) {
            dragRef.current = {
              kind: 'resize-container',
              containerId: selCont.id,
              handle: hitCorner.id,
              initialRect: { x: selCont.x, y: selCont.y, w: selCont.w, h: selCont.h },
              startWorld: world,
              coalesceKey: `cont-resize-${Date.now()}`,
            };
            return;
          }
        }
      }

      // 6c. Check container hit (header, swimlane lane-header column, or border click selects & moves container with children)
      const hitContainer = findEnclosingContainer(scene.containers, world);
      if (hitContainer) {
        const nearTopHeader = world.y <= hitContainer.y + 34;
        const nearSwimlaneLeftHeader =
          hitContainer.containerType === 'swimlane' && world.x <= hitContainer.x + 36;
        const nearBorder =
          Math.abs(world.x - hitContainer.x) <= 10 ||
          Math.abs(world.x - (hitContainer.x + hitContainer.w)) <= 10 ||
          Math.abs(world.y - hitContainer.y) <= 10 ||
          Math.abs(world.y - (hitContainer.y + hitContainer.h)) <= 10;

        if (nearTopHeader || nearSwimlaneLeftHeader || nearBorder) {
          selectOnly(hitContainer.id);
          if (!hitContainer.locked) {
            dragRef.current = {
              kind: 'move-container',
              containerId: hitContainer.id,
              startWorld: world,
              lastAppliedDelta: { x: 0, y: 0 },
              coalesceKey: `cont-move-${Date.now()}`,
            };
            setCursorStyle('move');
          }
          return;
        }
      }

      // 7. Start marquee selection
      if (!e.shiftKey) clearSelection();
      dragRef.current = {
        kind: 'marquee',
        startWorld: world,
        additive: e.shiftKey,
        baseSelection: e.shiftKey ? [...selectedIds] : [],
      };
      setMarquee({ x: world.x, y: world.y, w: 0, h: 0 });
    },
    [
      getPointerCoords,
      spacePressed,
      activeTool,
      placingShapeType,
      placingContainerType,
      placingLinePreset,
      dropLibraryItemAtWorld,
      scene,
      dispatch,
      selectOnly,
      setActiveTool,
      resolveDropTarget,
      setDraftConnector,
      selectedIds,
      routedWaypoints,
      viewport.zoom,
      hoveredId,
      hitTestTopShape,
      toggleSelect,
      doc,
      setSelection,
      hitTestTopConnector,
      hitTestGroupArea,
      openInlineEditor,
      clearSelection,
      setMarquee,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const { screen, world } = getPointerCoords(e);
      cursorWorldRef.current = world;
      redrawRulers();

      const drag = dragRef.current;
      const gridSize = scene.page?.grid.size ?? 20;
      const snapEnabled = Boolean(scene.page?.grid.snap) && !e.altKey;

      if (!drag) {
        if (spacePressed || activeTool === 'pan') {
          setCursorStyle('grab');
          return;
        }
        if (activeTool === 'connector' || activeTool === 'place' || activeTool === 'line') {
          setCursorStyle('crosshair');
          const hit = activeTool === 'connector' ? hitTestTopShape(world, 6) : null;
          setHoveredId(hit?.id ?? null);
          return;
        }

        // Hover transform handles + outer-corner curved rotate cursor (single shape OR group/multi-selection)
        if (selectedIds.length === 1) {
          const single = scene.shapeMap.get(selectedIds[0]);
          if (single && !single.locked) {
            const handles = getShapeTransformHandles(single, viewport.zoom, true);
            const hitHandle = hitTestTransformHandles(world, handles, viewport.zoom, 9);
            if (hitHandle) {
              setCursorStyle(cursorForHandle(hitHandle, single.rotation));
              return;
            }
            const outerCorner = hitTestOuterCornerRotateZone(
              world,
              { x: single.x, y: single.y, w: single.w, h: single.h },
              viewport.zoom,
              single.rotation
            );
            if (outerCorner) {
              setCursorStyle(getRotateCursor(outerCorner, single.rotation));
              return;
            }
          }
        } else if (selectedIds.length > 1) {
          const unlockedShapes = selectedIds
            .map((id) => scene.shapeMap.get(id))
            .filter((s): s is ShapeNode => Boolean(s && !s.locked));
          if (unlockedShapes.length >= 2) {
            const selSet = new Set(selectedIds);
            const matchingGroup = scene.groups.find(
              (g) =>
                g.childIds.length > 0 &&
                g.childIds.every((cid) => selSet.has(cid)) &&
                unlockedShapes.every((s) => g.childIds.includes(s.id))
            );
            const groupRot = matchingGroup?.rotation ?? 0;
            const merged = computeOrientedBounds(unlockedShapes, groupRot);
            if (merged) {
              const hitHandle = hitTestTransformHandles(
                world,
                getRectResizeHandles(merged, groupRot),
                viewport.zoom,
                9
              );
              if (hitHandle) {
                setCursorStyle(cursorForHandle(hitHandle, groupRot));
                return;
              }
              const topRotPt = getRectRotateHandle(merged, viewport.zoom, groupRot);
              if (
                Math.hypot(world.x - topRotPt.x, world.y - topRotPt.y) <=
                10 / Math.max(viewport.zoom, 0.15)
              ) {
                setCursorStyle(getRotateCursor('top', groupRot));
                return;
              }
              const outerCorner = hitTestOuterCornerRotateZone(
                world,
                merged,
                viewport.zoom,
                groupRot
              );
              if (outerCorner) {
                setCursorStyle(getRotateCursor(outerCorner, groupRot));
                return;
              }
            }
          }
        }

        const hitShape = hitTestTopShape(world, 8);
        if (hitShape) {
          setHoveredGroupId(null);
          setHoveredId(hitShape.id);
          const isSelected = selectedIds.includes(hitShape.id);
          const hitPort = !isSelected && hitTestShapePort(world, hitShape, viewport.zoom, 10);
          const hitQuick = hitTestQuickCreateHandle(world, hitShape, viewport.zoom, 10);
          setCursorStyle(hitPort || hitQuick ? 'crosshair' : 'move');
          return;
        }

        // Keep hovered shape active if cursor is over its quick-create arrow
        if (hoveredId) {
          const prevShape = scene.shapeMap.get(hoveredId);
          if (prevShape && hitTestQuickCreateHandle(world, prevShape, viewport.zoom, 12)) {
            setHoveredGroupId(null);
            setCursorStyle('crosshair');
            return;
          }
        }

        const hitConn = hitTestTopConnector(world);
        if (hitConn) {
          setHoveredGroupId(null);
          setHoveredId(hitConn.id);
          setCursorStyle('pointer');
          return;
        }

        const hitGroup = hitTestGroupArea(world);
        setHoveredId(null);
        setHoveredGroupId(hitGroup?.id ?? null);
        setCursorStyle(hitGroup ? 'move' : 'default');
        return;
      }

      if (drag.kind === 'pan') {
        const dx = screen.x - drag.lastScreen.x;
        const dy = screen.y - drag.lastScreen.y;
        drag.lastScreen = screen;
        setViewport((prev) => ({
          ...prev,
          offsetX: prev.offsetX + dx,
          offsetY: prev.offsetY + dy,
        }));
        return;
      }

      if (drag.kind === 'draw-line') {
        const rawEnd = {
          x: snapValue(world.x, gridSize, snapEnabled),
          y: snapValue(world.y, gridSize, snapEnabled),
        };
        const endPt = e.shiftKey ? snapLineEndPoint(drag.startWorld, rawEnd, 15) : rawEnd;
        drag.currentWorld = endPt;
        setDraftConnector({
          from: { kind: 'free', point: drag.startWorld },
          startPoint: drag.startWorld,
          currentPoint: endPt,
        });
        return;
      }

      if (drag.kind === 'pending-quick-arrow') {
        if (Math.hypot(screen.x - drag.startScreen.x, screen.y - drag.startScreen.y) < 5) {
          return;
        }
        // Promote dragging an outer quick-arrow into a live connector drag!
        dragRef.current = {
          kind: 'connect',
          from: drag.portEndpoint,
          startPoint: drag.portPos,
        };
        setDraftConnector({
          from: drag.portEndpoint,
          startPoint: drag.portPos,
          currentPoint: world,
        });
        return;
      }

      if (drag.kind === 'move-connector') {
        const rawDx = world.x - drag.startWorld.x;
        const rawDy = world.y - drag.startWorld.y;
        const dx = snapEnabled ? Math.round(rawDx / gridSize) * gridSize : Math.round(rawDx);
        const dy = snapEnabled ? Math.round(rawDy / gridSize) * gridSize : Math.round(rawDy);
        dispatch(
          createUpdateConnectorCommand(
            drag.connectorId,
            {
              from: {
                kind: 'free',
                point: { x: drag.initialFrom.x + dx, y: drag.initialFrom.y + dy },
              },
              to: {
                kind: 'free',
                point: { x: drag.initialTo.x + dx, y: drag.initialTo.y + dy },
              },
              waypoints: drag.initialWaypoints.map((wp) => ({ x: wp.x + dx, y: wp.y + dy })),
            },
            drag.coalesceKey
          )
        );
        return;
      }

      if (drag.kind === 'connect') {
        const target = resolveDropTarget(world);
        setHoveredId(target.shapeId ?? null);
        setDraftConnector({
          from: drag.from,
          startPoint: drag.startPoint,
          currentPoint: world,
          hoverTarget: target.shapeId
            ? { shapeId: target.shapeId, portId: target.portId, point: target.snapPoint }
            : undefined,
        });
        return;
      }

      if (drag.kind === 'reconnect') {
        const target = resolveDropTarget(world, drag.connectorId);
        setHoveredId(target.shapeId ?? null);
        dispatch(
          createUpdateConnectorCommand(
            drag.connectorId,
            drag.end === 'from' ? { from: target.endpoint } : { to: target.endpoint },
            drag.coalesceKey
          )
        );
        return;
      }

      if (drag.kind === 'pending-midpoint') {
        if (Math.hypot(screen.x - drag.startScreen.x, screen.y - drag.startScreen.y) < 4) {
          return;
        }
        const nextWps = [...drag.baseWaypoints];
        const insertIdx = Math.min(drag.segmentIndex, nextWps.length);
        nextWps.splice(insertIdx, 0, {
          x: snapValue(world.x, gridSize, snapEnabled),
          y: snapValue(world.y, gridSize, snapEnabled),
        });
        const key = `wp-add-${Date.now()}`;
        dispatch(createUpdateConnectorCommand(drag.connectorId, { waypoints: nextWps }, key));
        dragRef.current = {
          kind: 'waypoint',
          connectorId: drag.connectorId,
          waypointIndex: insertIdx,
          coalesceKey: key,
        };
        return;
      }

      if (drag.kind === 'drag-label') {
        if (!drag.started) {
          if (Math.hypot(screen.x - drag.startScreen.x, screen.y - drag.startScreen.y) < 3) {
            return;
          }
          drag.started = true;
        }
        const conn = scene.connectors.find((c) => c.id === drag.connectorId);
        if (!conn) return;
        const res = resolveConnectorGeometry(conn, scene.shapeMap, routedWaypoints);
        const centerLbl = getConnectorCenterLabel(conn.labels);
        if (!res || !centerLbl) return;
        const nextT = getClosestRatioOnPolyline(world, res.points);
        const nextLabels = upsertConnectorCenterLabel(conn.labels, centerLbl.text, nextT);
        dispatch(
          createUpdateConnectorCommand(conn.id, { labels: nextLabels }, drag.coalesceKey)
        );
        return;
      }

      if (drag.kind === 'waypoint') {
        const conn = scene.connectors.find((c) => c.id === drag.connectorId);
        if (!conn) return;
        const nextWps = [...conn.waypoints];
        if (drag.waypointIndex < nextWps.length) {
          nextWps[drag.waypointIndex] = {
            x: snapValue(world.x, gridSize, snapEnabled),
            y: snapValue(world.y, gridSize, snapEnabled),
          };
          dispatch(
            createUpdateConnectorCommand(
              conn.id,
              { waypoints: nextWps },
              drag.coalesceKey
            )
          );
        }
        return;
      }

      if (drag.kind === 'move') {
        const rawDx = world.x - drag.startWorld.x;
        const rawDy = world.y - drag.startWorld.y;

        let targetDx = rawDx;
        let targetDy = rawDy;

        if (smartGuidesEnabled && !e.altKey) {
          const movingSet = new Set(drag.nodeIds);
          const candidateRect: Rect = {
            x: drag.initialBounds.x + rawDx,
            y: drag.initialBounds.y + rawDy,
            w: drag.initialBounds.w,
            h: drag.initialBounds.h,
          };
          const queryArea: Rect = {
            x: candidateRect.x - 420,
            y: candidateRect.y - 420,
            w: candidateRect.w + 840,
            h: candidateRect.h + 840,
          };
          const nearby = scene.spatialIndex
            .queryRect(queryArea)
            .filter((it) => !movingSet.has(it.id))
            .map((it) => ({ id: it.id, rect: it.bounds }));

          const snapRes = computeSmartGuides(
            candidateRect,
            nearby,
            scene.page?.guides ?? [],
            6 / Math.max(viewport.zoom, 0.25)
          );

          targetDx = snapRes.dx !== 0 ? rawDx + snapRes.dx : snapValue(rawDx, gridSize, snapEnabled);
          targetDy = snapRes.dy !== 0 ? rawDy + snapRes.dy : snapValue(rawDy, gridSize, snapEnabled);
          setSmartGuidesVisual(snapRes.guides, snapRes.spacings);
        } else {
          targetDx = snapValue(rawDx, gridSize, snapEnabled);
          targetDy = snapValue(rawDy, gridSize, snapEnabled);
          setSmartGuidesVisual([], []);
        }

        const stepDx = targetDx - drag.lastAppliedDelta.x;
        const stepDy = targetDy - drag.lastAppliedDelta.y;
        if (stepDx !== 0 || stepDy !== 0) {
          drag.lastAppliedDelta = { x: targetDx, y: targetDy };
          dispatch(createMoveNodesCommand(drag.nodeIds, stepDx, stepDy, drag.coalesceKey));
        }

        // Highlight enclosing container drop target during shape drag
        const movedCenter: Point = {
          x: drag.initialBounds.x + targetDx + drag.initialBounds.w / 2,
          y: drag.initialBounds.y + targetDy + drag.initialBounds.h / 2,
        };
        const targetCont = findEnclosingContainer(scene.containers, movedCenter);
        setDropTargetContainerId(targetCont?.id ?? null);
        return;
      }

      if (drag.kind === 'move-container') {
        const targetDx = snapValue(world.x - drag.startWorld.x, gridSize, snapEnabled);
        const targetDy = snapValue(world.y - drag.startWorld.y, gridSize, snapEnabled);
        const stepDx = targetDx - drag.lastAppliedDelta.x;
        const stepDy = targetDy - drag.lastAppliedDelta.y;
        if (stepDx !== 0 || stepDy !== 0) {
          drag.lastAppliedDelta = { x: targetDx, y: targetDy };
          dispatch(
            createMoveContainerWithChildrenCommand(
              drag.containerId,
              stepDx,
              stepDy,
              drag.coalesceKey
            )
          );
        }
        return;
      }

      if (drag.kind === 'resize-container') {
        const dx = snapValue(world.x - drag.startWorld.x, gridSize, snapEnabled);
        const dy = snapValue(world.y - drag.startWorld.y, gridSize, snapEnabled);
        const nextRect = computeResizedRect(
          drag.initialRect,
          drag.handle,
          { x: dx, y: dy },
          false
        );
        dispatch(
          createUpdateContainerCommand(drag.containerId, nextRect, drag.coalesceKey)
        );
        return;
      }

      if (drag.kind === 'resize-group') {
        const dx = snapValue(world.x - drag.startWorld.x, gridSize, snapEnabled);
        const dy = snapValue(world.y - drag.startWorld.y, gridSize, snapEnabled);
        const nextBounds = computeResizedRect(
          drag.initialBounds,
          drag.handle,
          { x: dx, y: dy },
          e.shiftKey
        );
        dispatch(
          createScaleNodesCommand(
            drag.shapeSnapshots,
            drag.connectorSnapshots,
            drag.initialBounds,
            nextBounds,
            drag.coalesceKey
          )
        );
        return;
      }

      if (drag.kind === 'resize') {
        const worldDelta = {
          x: world.x - drag.startWorld.x,
          y: world.y - drag.startWorld.y,
        };
        const localDelta = rotatePointAround(
          worldDelta,
          { x: 0, y: 0 },
          -drag.initialRotation
        );
        const snappedLocalDelta = {
          x: snapValue(localDelta.x, gridSize, snapEnabled),
          y: snapValue(localDelta.y, gridSize, snapEnabled),
        };
        const nextRect = computeResizedRect(
          drag.initialRect,
          drag.handle,
          snappedLocalDelta,
          drag.aspectLocked || e.shiftKey
        );
        dispatch(
          createUpdateShapeGeometryCommand(drag.shapeId, nextRect, drag.coalesceKey)
        );
        return;
      }

      if (drag.kind === 'rotate') {
        const currAngleRad = Math.atan2(world.y - drag.center.y, world.x - drag.center.x);
        const rawDeg = drag.initialRotation + radToDeg(currAngleRad - drag.startAngleRad);
        const deg = normalizeAngle(
          e.shiftKey ? Math.round(rawDeg / 15) * 15 : Math.round(rawDeg)
        );
        setRotateHud({ deg, x: screen.x + 14, y: screen.y - 22 });
        dispatch(
          createUpdateShapeGeometryCommand(drag.shapeId, { rotation: deg }, drag.coalesceKey)
        );
        return;
      }

      if (drag.kind === 'rotate-group') {
        const currAngleRad = Math.atan2(world.y - drag.center.y, world.x - drag.center.x);
        const rawDelta = radToDeg(currAngleRad - drag.startAngleRad);
        const deltaDeg = e.shiftKey
          ? Math.round(rawDelta / 15) * 15
          : Math.round(rawDelta);
        const nextFrameRot = normalizeAngle(drag.initialGroupRotation + deltaDeg);
        setGroupRotationPreview({
          bounds: drag.initialBounds,
          rotationDeg: nextFrameRot,
        });
        setRotateHud({ deg: nextFrameRot, x: screen.x + 14, y: screen.y - 22 });
        dispatch(
          createRotateNodesCommand(
            drag.shapeSnapshots,
            drag.connectorSnapshots,
            drag.center,
            deltaDeg,
            drag.coalesceKey,
            drag.groupSnapshots
          )
        );
        return;
      }

      if (drag.kind === 'radius') {
        const s = drag.initialShape;
        const center = getShapeCenter(s);
        const localPt = rotatePointAround(world, center, -s.rotation);
        const maxR = Math.floor(Math.min(s.w, s.h) / 2);
        const nextRadius = Math.round(
          clamp(Math.min(localPt.x - s.x, localPt.y - s.y), 0, maxR)
        );
        dispatch(
          createUpdateShapeGeometryCommand(
            drag.shapeId,
            { cornerRadius: nextRadius },
            drag.coalesceKey
          )
        );
        return;
      }

      if (drag.kind === 'marquee') {
        const rect: Rect = {
          x: Math.min(drag.startWorld.x, world.x),
          y: Math.min(drag.startWorld.y, world.y),
          w: Math.abs(world.x - drag.startWorld.x),
          h: Math.abs(world.y - drag.startWorld.y),
        };
        setMarquee(rect);
        const hits = scene.spatialIndex
          .queryRect(rect)
          .map((item) => item.id)
          .filter((id) => !scene.nodeLayerMap.get(id)?.locked);
        const merged = drag.additive
          ? Array.from(new Set([...drag.baseSelection, ...hits]))
          : hits;
        setSelection(expandSelectionWithGroups(doc, merged));
      }
    },
    [
      getPointerCoords,
      redrawRulers,
      scene,
      spacePressed,
      activeTool,
      selectedIds,
      viewport.zoom,
      hitTestTopShape,
      hoveredId,
      hitTestTopConnector,
      hitTestGroupArea,
      setHoveredId,
      setViewport,
      resolveDropTarget,
      setDraftConnector,
      dispatch,
      smartGuidesEnabled,
      setSmartGuidesVisual,
      setDropTargetContainerId,
      setMarquee,
      setSelection,
      doc,
    ]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (drag?.kind === 'marquee') {
        setMarquee(null);
      } else if (drag?.kind === 'move') {
        setSmartGuidesVisual([], []);
        setDropTargetContainerId(null);
        // Auto-reparent moved shapes into/out of enclosing container
        const movedCenter: Point = {
          x: drag.initialBounds.x + drag.lastAppliedDelta.x + drag.initialBounds.w / 2,
          y: drag.initialBounds.y + drag.lastAppliedDelta.y + drag.initialBounds.h / 2,
        };
        const targetCont = findEnclosingContainer(scene.containers, movedCenter);
        const targetParentId = targetCont?.id ?? null;
        const needsReparent = drag.nodeIds.some((id) => {
          const s = scene.shapeMap.get(id);
          return s && (s.parentId ?? null) !== targetParentId;
        });
        if (needsReparent) {
          dispatch(createReparentNodesCommand(drag.nodeIds, targetParentId));
        }
      } else if (drag?.kind === 'draw-line') {
        const len = Math.hypot(
          drag.currentWorld.x - drag.startWorld.x,
          drag.currentWorld.y - drag.startWorld.y
        );
        const p1 = drag.startWorld;
        const p2 =
          len >= 8 ? drag.currentWorld : { x: drag.startWorld.x + 160, y: drag.startWorld.y };
        const newId = genId('line');
        dispatch(createAddConnectorCommand(createStandaloneLineNode(newId, p1, p2, 'solid')));
        selectOnly(newId);
        setDraftConnector(null);
        setActiveTool('select');
      } else if (drag?.kind === 'pending-quick-arrow') {
        const newShapeId = genId('shape');
        const newConnId = genId('conn');
        dispatch(
          createQuickCreateConnectedShapeCommand(
            drag.shape,
            drag.direction,
            newShapeId,
            newConnId
          )
        );
        selectOnly(newShapeId);
      } else if (drag?.kind === 'connect') {
        const { world } = getPointerCoords(e);
        const target = resolveDropTarget(world);
        const dist = Math.hypot(
          target.snapPoint.x - drag.startPoint.x,
          target.snapPoint.y - drag.startPoint.y
        );
        if (dist > 10) {
          const newId = genId('conn');
          const modeCfg = getDiagramModeConfig(doc.diagramMode);
          const fromShape =
            drag.from.kind !== 'free' ? scene.shapeMap.get(drag.from.shapeId) : undefined;
          const toShape =
            target.endpoint.kind !== 'free'
              ? scene.shapeMap.get(target.endpoint.shapeId)
              : undefined;
          const isSeqPair =
            Boolean(fromShape && isSequenceLifeline(fromShape)) &&
            Boolean(toShape && isSequenceLifeline(toShape));

          const conn: ConnectorNode = {
            id: newId,
            kind: 'connector',
            parentId: null,
            from: drag.from,
            to: target.endpoint,
            routing: isSeqPair ? 'straight' : modeCfg.defaultConnector.routing,
            waypoints: [],
            jumpStyle: 'arc',
            style: {
              stroke: '#64748B',
              strokeWidth: 1.5,
              strokeDash: modeCfg.defaultConnector.strokeDash,
              opacity: 1,
            },
            arrowStart: modeCfg.defaultConnector.arrowStart,
            arrowEnd: isSeqPair ? 'arrow' : modeCfg.defaultConnector.arrowEnd,
            labels: modeCfg.defaultConnector.defaultLabel
              ? [
                  {
                    id: 'lbl-1',
                    text: modeCfg.defaultConnector.defaultLabel,
                    t: 0.5,
                    background: true,
                  },
                ]
              : [],
            data: isSeqPair
              ? {
                  domain: 'uml-sequence',
                  messageKind:
                    fromShape!.id === toShape!.id ? 'self' : 'sync',
                  orderY: Math.round(Math.max(drag.startPoint.y, world.y)),
                }
              : undefined,
          };
          dispatch(createAddConnectorCommand(conn));
          selectOnly(newId);
        }
        setDraftConnector(null);
        if (activeTool === 'connector') setActiveTool('select');
      }

      dragRef.current = null;
      setRotateHud(null);
      setGroupRotationPreview(null);
      setCursorStyle(spacePressed || activeTool === 'pan' ? 'grab' : 'default');
    },
    [
      setMarquee,
      setSmartGuidesVisual,
      setDropTargetContainerId,
      scene.containers,
      scene.shapeMap,
      doc.diagramMode,
      getPointerCoords,
      resolveDropTarget,
      dispatch,
      selectOnly,
      setDraftConnector,
      activeTool,
      setActiveTool,
      spacePressed,
    ]
  );

  const handlePointerLeave = useCallback(() => {
    cursorWorldRef.current = null;
    if (!dragRef.current) setHoveredId(null);
    redrawRulers();
  }, [setHoveredId, redrawRulers]);

  return (
    <div
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className="relative flex h-full w-full flex-col overflow-hidden bg-canvas select-none"
    >
      {/* Top Row: Corner + Horizontal Ruler (click to add X guide) */}
      <div className="flex shrink-0" style={{ height: RULER_SIZE }}>
        <div
          className="shrink-0 border-b border-r border-border bg-panel"
          style={{ width: RULER_SIZE, height: RULER_SIZE }}
        />
        <canvas
          ref={hRulerRef}
          onClick={(e) => handleRulerClick('x', e)}
          title="Klik ruler untuk menambah guide vertikal"
          className="block flex-1 cursor-col-resize"
          style={{ height: RULER_SIZE }}
        />
      </div>

      {/* Bottom Row: Vertical Ruler + 3-Layer Canvas Stack */}
      <div className="flex min-h-0 flex-1">
        <canvas
          ref={vRulerRef}
          onClick={(e) => handleRulerClick('y', e)}
          title="Klik ruler untuk menambah guide horizontal"
          className="block shrink-0 cursor-row-resize"
          style={{ width: RULER_SIZE }}
        />
        <div ref={stageRef} className="relative min-w-0 flex-1 overflow-hidden">
          <canvas
            ref={gridCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <canvas
            ref={contentCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <canvas
            ref={overlayCanvasRef}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerLeave}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleContextMenu}
            style={{ cursor: formatPainterStyle ? 'copy' : cursorStyle }}
            className="absolute inset-0 h-full w-full"
          />

          {/* Live Rotation Angle HUD Pill */}
          {rotateHud && (
            <div
              style={{ left: rotateHud.x, top: rotateHud.y }}
              className="pointer-events-none absolute z-30 rounded bg-slate-900/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white shadow-sm"
            >
              {rotateHud.deg}°
            </div>
          )}

          {/* Synchronized Inline Text Editor Overlay (PRD 4.6) */}
          {editingNodeId &&
            (() => {
              const editShape = scene.shapeMap.get(editingNodeId);
              if (editShape) {
                const left = editShape.x * viewport.zoom + viewport.offsetX;
                const top = editShape.y * viewport.zoom + viewport.offsetY;
                const width = editShape.w * viewport.zoom;
                const height = editShape.h * viewport.zoom;
                const fontSize = (editShape.text?.fontSize ?? 13) * viewport.zoom;
                return (
                  <textarea
                    autoFocus
                    aria-label="Edit shape text"
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                    onBlur={(e) => commitInlineText(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelInlineText();
                      } else if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        e.stopPropagation();
                        commitInlineText(e.currentTarget.value);
                      }
                    }}
                    style={{
                      left,
                      top,
                      width,
                      height,
                      fontSize,
                      fontFamily: editShape.text?.fontFamily ?? 'Inter, sans-serif',
                      fontWeight: editShape.text?.fontWeight === 'bold' ? 700 : 400,
                      fontStyle: editShape.text?.fontStyle ?? 'normal',
                      color: editShape.text?.color ?? '#1B1F27',
                      textAlign: editShape.text?.alignH ?? 'center',
                      transform:
                        editShape.rotation && editShape.text?.rotateWithShape !== false
                          ? `rotate(${editShape.rotation}deg)`
                          : undefined,
                    }}
                    className="select-text absolute z-20 resize-none overflow-hidden rounded border-2 border-primary bg-white/95 p-1.5 leading-snug outline-none shadow-floating"
                  />
                );
              }
              const editConn = scene.connectors.find((c) => c.id === editingNodeId);
              if (editConn) {
                const res = resolveConnectorGeometry(
                  editConn,
                  scene.shapeMap,
                  routedWaypoints
                );
                if (!res) return null;
                const labelRatio = getConnectorCenterLabel(editConn.labels)?.t ?? 0.5;
                const mid = getPointAtRatio(res.points, labelRatio);
                const sx = mid.x * viewport.zoom + viewport.offsetX;
                const sy = mid.y * viewport.zoom + viewport.offsetY;
                const lineCount = Math.max(1, Math.min(5, inlineDraftText.split('\n').length));
                const boxH = Math.max(30, lineCount * 18 + 12);
                return (
                  <div
                    style={{ left: sx - 90, top: sy - boxH / 2, width: 180 }}
                    className="absolute z-20 flex flex-col items-center"
                  >
                    <textarea
                      autoFocus
                      rows={lineCount}
                      aria-label="Edit connector label"
                      placeholder="Label..."
                      value={inlineDraftText}
                      onChange={(e) => setInlineDraftText(e.target.value)}
                      onBlur={(e) => commitInlineText(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          cancelInlineText();
                        } else if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          e.stopPropagation();
                          commitInlineText(e.currentTarget.value);
                        }
                      }}
                      style={{ height: boxH }}
                      className="select-text w-full resize-none overflow-hidden rounded-control border-2 border-primary bg-white px-2 py-1 text-center text-xs leading-snug text-slate-900 shadow-floating outline-none"
                    />
                    <span className="mt-0.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] text-white shadow-sm">
                      Enter simpan · Shift+Enter baris baru
                    </span>
                  </div>
                );
              }
              const editCont = scene.containerMap.get(editingNodeId);
              if (editCont) {
                const left = editCont.x * viewport.zoom + viewport.offsetX;
                const top = editCont.y * viewport.zoom + viewport.offsetY;
                const width = Math.max(120, editCont.w * viewport.zoom);
                const height = Math.max(26, 28 * viewport.zoom);
                return (
                  <input
                    autoFocus
                    type="text"
                    aria-label="Edit container title"
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                    onBlur={(e) => commitInlineText(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelInlineText();
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        commitInlineText(e.currentTarget.value);
                      }
                    }}
                    style={{ left, top, width, height }}
                    className="select-text absolute z-20 rounded-t border-2 border-primary bg-panel px-2.5 text-xs font-semibold text-ink shadow-floating outline-none"
                  />
                );
              }
              return null;
            })()}

          {/* Floating Mini-Toolbar above single selected unlocked shape (PRD 5.3) */}
          {!editingNodeId &&
            !contextMenu &&
            selectedIds.length === 1 &&
            (() => {
              const s = scene.shapeMap.get(selectedIds[0]);
              if (!s) return null;
              const topScreen = s.y * viewport.zoom + viewport.offsetY;
              const centerScreenX = (s.x + s.w / 2) * viewport.zoom + viewport.offsetX;
              if (topScreen < 48 || topScreen > size.height - 20) return null;
              return (
                <div
                  style={{
                    left: clamp(centerScreenX - 115, 8, Math.max(8, size.width - 240)),
                    top: Math.max(8, topScreen - 46),
                  }}
                  className="pointer-events-auto absolute z-10 flex h-8 items-center gap-1 rounded-card border border-border bg-panel px-1.5 shadow-floating"
                >
                  {['#EEF0FF', '#E0F2FE', '#DCFCE7', '#FEF3C7', '#FFE4E6'].map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateNodesStyleCommand([s.id], {
                            fill: swatch,
                            fillType: 'solid',
                          })
                        )
                      }
                      style={{ backgroundColor: swatch }}
                      className="h-4 w-4 rounded-full border border-border hover:scale-110"
                      title="Fill color"
                    />
                  ))}
                  <div className="mx-0.5 h-4 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(
                        createUpdateShapeTextCommand(s.id, {
                          fontWeight: s.text?.fontWeight === 'bold' ? 'normal' : 'bold',
                        })
                      )
                    }
                    className={`flex h-6 w-6 items-center justify-center rounded ${
                      s.text?.fontWeight === 'bold'
                        ? 'bg-primary-soft text-primary'
                        : 'hover:bg-primary-soft'
                    }`}
                    title="Bold"
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool('connector')}
                    className="flex h-6 w-6 items-center justify-center rounded hover:bg-primary-soft"
                    title="Add connector (C)"
                  >
                    <Spline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate?.()}
                    className="flex h-6 w-6 items-center justify-center rounded hover:bg-primary-soft"
                    title="Duplicate (Ctrl+D)"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(createSetNodesLockedCommand([s.id], !s.locked))
                    }
                    className="flex h-6 w-6 items-center justify-center rounded hover:bg-primary-soft"
                    title="Lock/Unlock"
                  >
                    <Lock className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(createDeleteNodesCommand([s.id]));
                      clearSelection();
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded text-danger hover:bg-primary-soft"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })()}

          {/* Floating Mini-Toolbar for single selected unlocked connector (Phase 11) */}
          {!editingNodeId &&
            !contextMenu &&
            selectedIds.length === 1 &&
            (() => {
              const c = scene.connectors.find((item) => item.id === selectedIds[0]);
              if (!c || c.locked) return null;
              const res = resolveConnectorGeometry(c, scene.shapeMap, routedWaypoints);
              if (!res || res.points.length < 2) return null;
              const mid = getPointAtRatio(res.points, 0.5);
              const sx = mid.x * viewport.zoom + viewport.offsetX;
              const sy = mid.y * viewport.zoom + viewport.offsetY;
              if (sy < 24 || sy > size.height + 20) return null;
              const isDashed = c.style.strokeDash === 'dashed';
              return (
                <div
                  role="toolbar"
                  aria-label="Connector quick actions"
                  style={{
                    left: clamp(sx - 122, 8, Math.max(8, size.width - 252)),
                    top: clamp(sy - 52, 8, Math.max(8, size.height - 44)),
                  }}
                  className="pointer-events-auto absolute z-10 flex h-8 items-center gap-0.5 rounded-card border border-border bg-panel px-1.5 text-ink shadow-floating"
                >
                  <button
                    type="button"
                    onClick={() => openInlineEditor(c.id)}
                    className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium hover:bg-primary-soft hover:text-primary"
                    title={`${t('connector.editLabel')} (Enter / F2)`}
                    aria-label={t('connector.editLabel')}
                  >
                    <Type className="h-3.5 w-3.5" />
                    <span>Label</span>
                  </button>
                  <div className="mx-0.5 h-4 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(createUpdateConnectorCommand(c.id, { routing: 'straight' }))
                    }
                    className={`flex h-6 w-6 items-center justify-center rounded ${
                      c.routing === 'straight'
                        ? 'bg-primary-soft text-primary'
                        : 'text-muted hover:bg-primary-soft hover:text-ink'
                    }`}
                    title={t('connector.routingStraight')}
                    aria-label={t('connector.routingStraight')}
                  >
                    <Minus className="h-3.5 w-3.5 -rotate-45" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(createUpdateConnectorCommand(c.id, { routing: 'orthogonal' }))
                    }
                    className={`flex h-6 w-6 items-center justify-center rounded ${
                      c.routing === 'orthogonal'
                        ? 'bg-primary-soft text-primary'
                        : 'text-muted hover:bg-primary-soft hover:text-ink'
                    }`}
                    title={t('connector.routingOrthogonal')}
                    aria-label={t('connector.routingOrthogonal')}
                  >
                    <CornerDownRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(createUpdateConnectorCommand(c.id, { routing: 'curved' }))
                    }
                    className={`flex h-6 w-6 items-center justify-center rounded ${
                      c.routing === 'curved'
                        ? 'bg-primary-soft text-primary'
                        : 'text-muted hover:bg-primary-soft hover:text-ink'
                    }`}
                    title={t('connector.routingCurved')}
                    aria-label={t('connector.routingCurved')}
                  >
                    <Spline className="h-3.5 w-3.5" />
                  </button>
                  <div className="mx-0.5 h-4 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(
                        createUpdateConnectorCommand(c.id, {
                          style: { strokeDash: isDashed ? 'solid' : 'dashed' },
                        })
                      )
                    }
                    className={`flex h-6 w-6 items-center justify-center rounded ${
                      isDashed
                        ? 'bg-primary-soft text-primary'
                        : 'text-muted hover:bg-primary-soft hover:text-ink'
                    }`}
                    title={t('connector.toggleDashed')}
                    aria-label={t('connector.toggleDashed')}
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                      <line
                        x1="2"
                        y1="8"
                        x2="14"
                        y2="8"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeDasharray="3 2.5"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch(createSwapConnectorArrowsCommand(c.id))}
                    className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-primary-soft hover:text-ink"
                    title={t('connector.swapArrows')}
                    aria-label={t('connector.swapArrows')}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(createDeleteNodesCommand([c.id]));
                      clearSelection();
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded text-danger hover:bg-primary-soft"
                    title={t('toolbar.delete')}
                    aria-label={t('toolbar.delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })()}

          {/* Context Menu on right-click (PRD 5.3 + Swimlane Lane Quick Actions) */}
          {contextMenu &&
            (() => {
              const ctxCont = findEnclosingContainer(scene.containers, contextMenu.world);
              const swimCont =
                ctxCont && ctxCont.containerType === 'swimlane' && !ctxCont.locked
                  ? ctxCont
                  : null;
              const swimData = swimCont ? getSwimlaneData(swimCont) : null;
              const hitLane =
                swimCont && swimData
                  ? hitTestSwimlaneLane(swimCont, contextMenu.world)
                  : null;
              const isHoriz = hitLane?.orientation === 'horizontal';

              return (
                <div
                  style={{
                    left: clamp(contextMenu.screenX, 8, Math.max(8, size.width - 236)),
                    top: clamp(
                      contextMenu.screenY,
                      8,
                      Math.max(8, size.height - (hitLane ? 380 : 260))
                    ),
                  }}
                  className="pointer-events-auto absolute z-30 w-max min-w-[208px] rounded-card border border-border bg-panel p-1 text-xs shadow-dialog"
                >
                  {swimCont && swimData && hitLane && (
                    <>
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-primary">
                        Lane: {hitLane.lane.title}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          dispatch(
                            createInsertSwimlaneLaneCommand(
                              swimCont.id,
                              hitLane.laneIndex,
                              'before'
                            )
                          );
                          showToast(
                            isHoriz
                              ? 'Lane ditambahkan di atas'
                              : 'Lane ditambahkan di kiri'
                          );
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-primary-soft"
                      >
                        <span>
                          {isHoriz
                            ? 'Tambah Lane Sebelumnya (Atas)'
                            : 'Tambah Lane Sebelumnya (Kiri)'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          dispatch(
                            createInsertSwimlaneLaneCommand(
                              swimCont.id,
                              hitLane.laneIndex,
                              'after'
                            )
                          );
                          showToast(
                            isHoriz
                              ? 'Lane ditambahkan di bawah'
                              : 'Lane ditambahkan di kanan'
                          );
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-primary-soft"
                      >
                        <span>
                          {isHoriz
                            ? 'Tambah Lane Sesudahnya (Bawah)'
                            : 'Tambah Lane Sesudahnya (Kanan)'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={hitLane.laneIndex === 0}
                        onClick={() => {
                          dispatch(
                            createReorderSwimlaneLanesCommand(
                              swimCont.id,
                              hitLane.laneIndex,
                              hitLane.laneIndex - 1
                            )
                          );
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
                      >
                        <span>
                          {isHoriz ? 'Geser Lane ke Atas' : 'Geser Lane ke Kiri'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={hitLane.laneIndex >= swimData.lanes.length - 1}
                        onClick={() => {
                          dispatch(
                            createReorderSwimlaneLanesCommand(
                              swimCont.id,
                              hitLane.laneIndex,
                              hitLane.laneIndex + 1
                            )
                          );
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
                      >
                        <span>
                          {isHoriz ? 'Geser Lane ke Bawah' : 'Geser Lane ke Kanan'}
                        </span>
                      </button>
                      {swimData.lanes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            dispatch(
                              createDeleteSwimlaneLaneCommand(
                                swimCont.id,
                                hitLane.laneIndex
                              )
                            );
                            showToast(`Lane "${hitLane.lane.title}" dihapus`);
                            setContextMenu(null);
                          }}
                          className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left text-danger hover:bg-danger/10"
                        >
                          <span>Hapus Lane Ini</span>
                        </button>
                      )}
                      <div className="my-1 h-px bg-border" />
                    </>
                  )}
                  {selectedIds.length === 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        openInlineEditor(selectedIds[0]);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between gap-4 whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-primary-soft"
                    >
                      <span>Edit Text</span>
                      <span className="font-mono text-[10px] text-muted">DblClick</span>
                    </button>
                  )}
              {selectedIds.length === 1 &&
                scene.shapeMap.get(selectedIds[0])?.pageLinkId && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = scene.shapeMap.get(selectedIds[0])?.pageLinkId;
                      if (targetId) dispatch(createSwitchPageCommand(targetId));
                      clearSelection();
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-accent hover:bg-primary-soft"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Buka Halaman Tertaut</span>
                  </button>
                )}
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  onCopy?.();
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Copy</span>
                <span className="font-mono text-[10px] text-muted">Ctrl+C</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onPaste?.(false);
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft"
              >
                <span>Paste</span>
                <span className="font-mono text-[10px] text-muted">Ctrl+V</span>
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  onDuplicate?.();
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Duplicate</span>
                <span className="font-mono text-[10px] text-muted">Ctrl+D</span>
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                disabled={selectedIds.length < 2}
                onClick={() => {
                  dispatch(createGroupNodesCommand(selectedIds, genId('grp')));
                  showToast('Objek digrup (Ctrl+Shift+G untuk pisah)');
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Group</span>
                <span className="font-mono text-[10px] text-muted">Ctrl+G</span>
              </button>
              <button
                type="button"
                disabled={
                  !scene.groups.some((g) =>
                    g.childIds.some((cid) => selectedIds.includes(cid))
                  )
                }
                onClick={() => {
                  dispatch(createUngroupNodesCommand(selectedIds));
                  showToast('Grup dipisahkan');
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Ungroup</span>
                <span className="font-mono text-[10px] text-muted">⇧Ctrl+G</span>
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  dispatch(createArrangeNodesCommand(selectedIds, 'front'));
                  setContextMenu(null);
                }}
                className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                Bring to Front
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  dispatch(createArrangeNodesCommand(selectedIds, 'back'));
                  setContextMenu(null);
                }}
                className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                Send to Back
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  dispatch(createDeleteNodesCommand(selectedIds));
                  clearSelection();
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-danger hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Delete</span>
                <span className="font-mono text-[10px]">Del</span>
              </button>
            </div>
              );
            })()}

          {/* Minimap (PRD 4.2) */}
          {showMinimap && (
            <MinimapOverlay
              scene={scene}
              viewport={viewport}
              stageSize={size}
              isDark={isDark}
              onPanToWorld={(wx, wy) =>
                setViewport((prev) => ({
                  ...prev,
                  offsetX: size.width / 2 - wx * prev.zoom,
                  offsetY: size.height / 2 - wy * prev.zoom,
                }))
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};
