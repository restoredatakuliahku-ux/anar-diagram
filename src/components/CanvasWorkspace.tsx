import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFlattenedScene,
  expandSelectionWithGroups,
  findEnclosingContainer,
} from '@/core/model/sceneHelpers';
import type {
  ConnectorEndpoint,
  ConnectorNode,
  ContainerNode,
  Point,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import {
  createMoveNodesCommand,
  createUpdateShapeGeometryCommand,
} from '@/core/commands/nodeCommands';
import {
  createAddConnectorCommand,
  createAddPageGuideCommand,
  createQuickCreateConnectedShapeCommand,
  createUpdateConnectorCommand,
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
  Bold,
  Copy,
  ExternalLink,
  Lock,
  Spline,
  Trash2,
} from 'lucide-react';
import { MinimapOverlay } from '@/components/MinimapOverlay';
import { useEditorStore } from '@/core/store/useEditorStore';
import {
  clamp,
  computeResizedRect,
  getShapeAABB,
  getShapeCenter,
  getShapeTransformHandles,
  hitTestShape,
  hitTestTransformHandles,
  mergeRects,
  normalizeAngle,
  radToDeg,
  rotatePointAround,
  screenToWorld,
  snapValue,
  zoomViewportAtPoint,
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
  getConnectorSegmentMidpoints,
  getPointAtRatio,
  hitTestPolyline,
  resolveConnectorGeometry,
} from '@/engine/connectors/connectorGeometry';
import { computeSmartGuides } from '@/engine/guides/smartGuides';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  getDiagramModeConfig,
} from '@/engine/shapes/shapeRegistry';
import { isSequenceLifeline } from '@/engine/domains/umlSequence';
import { useRoutingWorker } from '@/engine/router/useRoutingWorker';
import {
  renderContentLayer,
  renderGridLayer,
  renderOverlayLayer,
  renderRulers,
  type ContentRenderTelemetry,
} from '@/engine/renderer/multiLayerRenderer';

export interface CanvasWorkspaceProps {
  isDark: boolean;
  onTelemetry?: (telemetry: ContentRenderTelemetry & { workerRouteMs: number | null }) => void;
  onViewportContainerSize?: (size: { width: number; height: number }) => void;
  onCopy?: () => void;
  onPaste?: (inPlace?: boolean) => void;
  onDuplicate?: () => void;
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
      kind: 'rotate';
      coalesceKey: string;
      shapeId: string;
      center: Point;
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
    };

const RULER_SIZE = 22;
let workspaceIdSeq = 1;
function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${workspaceIdSeq++}`;
}

function cursorForHandle(handle: TransformHandleId | null): string {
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
      return 'grab';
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
}) => {
  const doc = useDocumentStore((s) => s.document);
  const dispatch = useDocumentStore((s) => s.dispatch);

  const selectedIds = useEditorStore((s) => s.selectedIds);
  const hoveredId = useEditorStore((s) => s.hoveredId);
  const activeTool = useEditorStore((s) => s.activeTool);
  const placingShapeType = useEditorStore((s) => s.placingShapeType);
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

  const stageRef = useRef<HTMLDivElement | null>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const contentCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hRulerRef = useRef<HTMLCanvasElement | null>(null);
  const vRulerRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [cursorStyle, setCursorStyle] = useState('default');
  const cursorWorldRef = useRef<Point | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  const scene = useMemo(() => buildFlattenedScene(doc), [doc]);
  const { routedWaypoints, lastRouteMs } = useRoutingWorker(scene, true);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const next = {
        width: Math.max(1, Math.floor(rect.width)),
        height: Math.max(1, Math.floor(rect.height)),
      };
      setSize(next);
      onViewportContainerSize?.(next);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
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
        activeTool,
        marquee,
        draftConnector,
        activeGuides,
        activeSpacings,
        dropTargetContainerId,
        routedWaypoints,
        validateDangling,
      },
      isDark
    );
  }, [
    scene,
    viewport,
    selectedIds,
    hoveredId,
    activeTool,
    marquee,
    draftConnector,
    activeGuides,
    activeSpacings,
    dropTargetContainerId,
    routedWaypoints,
    validateDangling,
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
    (worldPt: Point): ConnectorNode | null => {
      const tol = 7 / Math.max(viewport.zoom, 0.25);
      for (let i = scene.connectors.length - 1; i >= 0; i--) {
        const c = scene.connectors[i];
        const res = resolveConnectorGeometry(c, scene.shapeMap, routedWaypoints);
        if (res && hitTestPolyline(worldPt, res.points, tol)) {
          return c;
        }
      }
      return null;
    },
    [scene.connectors, scene.shapeMap, routedWaypoints, viewport.zoom]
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

  // Drag-and-drop from Left Library Panel onto Canvas (shapes & containers)
  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (
      e.dataTransfer.types.includes('application/x-flowforge-shape') ||
      e.dataTransfer.types.includes('application/x-flowforge-container')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!stageRef.current) return;
      const containerType = e.dataTransfer.getData('application/x-flowforge-container');
      const shapeType = e.dataTransfer.getData('application/x-flowforge-shape');
      if (!shapeType && !containerType) return;

      e.preventDefault();
      const rect = stageRef.current.getBoundingClientRect();
      const world = screenToWorld(
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
        viewport
      );
      const gridSize = scene.page?.grid.size ?? 20;
      const snap = Boolean(scene.page?.grid.snap);
      const wx = snapValue(world.x, gridSize, snap);
      const wy = snapValue(world.y, gridSize, snap);

      if (containerType) {
        const id = genId('cont');
        const cont = createContainerNodeFromDefinition(
          containerType as ContainerNode['containerType'],
          id,
          wx,
          wy
        );
        dispatch(createAddContainerCommand(cont));
        selectOnly(id);
        return;
      }

      const id = genId('shape');
      const node = createShapeNodeFromDefinition(shapeType, id, wx, wy);
      const enclosing = findEnclosingContainer(scene.containers, { x: wx, y: wy });
      if (enclosing) node.parentId = enclosing.id;
      dispatch(createAddNodesCommand([node], `Drop ${shapeType}`));
      selectOnly(id);
    },
    [viewport, scene.page, scene.containers, dispatch, selectOnly]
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

  const commitInlineText = useCallback(() => {
    if (!editingNodeId) return;
    const shape = scene.shapeMap.get(editingNodeId);
    if (shape) {
      dispatch(
        createUpdateShapeTextCommand(shape.id, { content: inlineDraftText }, true)
      );
    } else {
      const conn = scene.connectors.find((c) => c.id === editingNodeId);
      if (conn) {
        const trimmed = inlineDraftText.trim();
        dispatch(
          createUpdateConnectorCommand(conn.id, {
            labels: trimmed
              ? [{ id: conn.labels?.[0]?.id ?? 'lbl-1', text: trimmed, t: 0.5, background: true }]
              : [],
          })
        );
      }
    }
    setEditingNodeId(null);
  }, [editingNodeId, inlineDraftText, scene.shapeMap, scene.connectors, dispatch, setEditingNodeId]);

  const openInlineEditor = useCallback(
    (nodeId: string) => {
      const shape = scene.shapeMap.get(nodeId);
      if (shape && !shape.locked) {
        setInlineDraftText(shape.text?.content ?? '');
        setEditingNodeId(shape.id);
        return;
      }
      const conn = scene.connectors.find((c) => c.id === nodeId);
      if (conn && !conn.locked) {
        setInlineDraftText(conn.labels?.[0]?.text ?? '');
        setEditingNodeId(conn.id);
      }
    },
    [scene.shapeMap, scene.connectors, setEditingNodeId]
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
      }
    },
    [
      viewport,
      selectedIds,
      scene.connectors,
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
        }
      }
      setContextMenu({ screenX, screenY, world });
    },
    [viewport, hitTestTopShape, hitTestTopConnector, selectedIds, selectOnly, setContextMenu]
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

      // Free Text tool (T): click canvas to create textbox & edit immediately
      if (activeTool === 'text') {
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

      // Click-to-place tool from Library
      if (activeTool === 'place' && placingShapeType) {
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

            // Midpoint handle drag -> insert new waypoint
            const mids = getConnectorSegmentMidpoints(res.points);
            const hitMid = mids.find(
              (m) => Math.hypot(world.x - m.point.x, world.y - m.point.y) <= r
            );
            if (hitMid) {
              const baseWps =
                selConn.waypoints.length > 0
                  ? [...selConn.waypoints]
                  : res.points.slice(1, -1);
              const insertIdx = Math.min(hitMid.segmentIndex, baseWps.length);
              baseWps.splice(insertIdx, 0, {
                x: Math.round(hitMid.point.x),
                y: Math.round(hitMid.point.y),
              });
              const key = `wp-add-${Date.now()}`;
              dispatch(
                createUpdateConnectorCommand(selConn.id, { waypoints: baseWps }, key)
              );
              dragRef.current = {
                kind: 'waypoint',
                connectorId: selConn.id,
                waypointIndex: insertIdx,
                coalesceKey: key,
              };
              return;
            }
          }
        }
      }

      // 2. Check Quick-Create arrows on hovered or single-selected shape
      const quickCandidate =
        (hoveredId ? scene.shapeMap.get(hoveredId) : undefined) ??
        (selectedIds.length === 1 ? scene.shapeMap.get(selectedIds[0]) : undefined);
      if (quickCandidate && !quickCandidate.locked) {
        const qDir = hitTestQuickCreateHandle(world, quickCandidate, viewport.zoom, 10);
        if (qDir) {
          const newShapeId = genId('shape');
          const newConnId = genId('conn');
          dispatch(
            createQuickCreateConnectedShapeCommand(
              quickCandidate,
              qDir,
              newShapeId,
              newConnId
            )
          );
          selectOnly(newShapeId);
          return;
        }
      }

      // 3. Check hovered shape's Ports -> drag directly from port to connect!
      if (hoveredId) {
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

      // 4. Check transform handles if 1 unlocked shape is selected
      if (selectedIds.length === 1) {
        const single = scene.shapeMap.get(selectedIds[0]);
        if (single && !single.locked) {
          const handles = getShapeTransformHandles(single, viewport.zoom, true);
          const hitHandle = hitTestTransformHandles(world, handles, viewport.zoom, 8);
          if (hitHandle) {
            const coalesceKey = `transform-${hitHandle}-${Date.now()}`;
            if (hitHandle === 'rotate') {
              dragRef.current = {
                kind: 'rotate',
                coalesceKey,
                shapeId: single.id,
                center: getShapeCenter(single),
              };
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

      // 6. Check connector hit
      const hitConn = hitTestTopConnector(world);
      if (hitConn) {
        if (e.shiftKey) toggleSelect(hitConn.id);
        else selectOnly(hitConn.id);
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

      // 6c. Check container hit (header or border click selects & moves container with children)
      const hitContainer = findEnclosingContainer(scene.containers, world);
      if (hitContainer) {
        const nearTopHeader = world.y <= hitContainer.y + 30;
        const nearBorder =
          Math.abs(world.x - hitContainer.x) <= 10 ||
          Math.abs(world.x - (hitContainer.x + hitContainer.w)) <= 10 ||
          Math.abs(world.y - hitContainer.y) <= 10 ||
          Math.abs(world.y - (hitContainer.y + hitContainer.h)) <= 10;

        if (nearTopHeader || nearBorder) {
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
        if (activeTool === 'connector' || activeTool === 'place') {
          setCursorStyle('crosshair');
          const hit = hitTestTopShape(world, 6);
          setHoveredId(hit?.id ?? null);
          return;
        }

        // Hover transform handles
        if (selectedIds.length === 1) {
          const single = scene.shapeMap.get(selectedIds[0]);
          if (single && !single.locked) {
            const handles = getShapeTransformHandles(single, viewport.zoom, true);
            const hitHandle = hitTestTransformHandles(world, handles, viewport.zoom, 8);
            if (hitHandle) {
              setCursorStyle(cursorForHandle(hitHandle));
              return;
            }
          }
        }

        const hitShape = hitTestTopShape(world, 8);
        if (hitShape) {
          setHoveredId(hitShape.id);
          const hitPort = hitTestShapePort(world, hitShape, viewport.zoom, 10);
          const hitQuick = hitTestQuickCreateHandle(world, hitShape, viewport.zoom, 10);
          setCursorStyle(hitPort || hitQuick ? 'crosshair' : 'move');
          return;
        }

        // Keep hovered shape active if cursor is over its quick-create arrow
        if (hoveredId) {
          const prevShape = scene.shapeMap.get(hoveredId);
          if (prevShape && hitTestQuickCreateHandle(world, prevShape, viewport.zoom, 12)) {
            setCursorStyle('crosshair');
            return;
          }
        }

        const hitConn = hitTestTopConnector(world);
        setHoveredId(hitConn?.id ?? null);
        setCursorStyle(hitConn ? 'pointer' : 'default');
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
        const angleRad = Math.atan2(world.y - drag.center.y, world.x - drag.center.x);
        let deg = normalizeAngle(radToDeg(angleRad) + 90);
        deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
        dispatch(
          createUpdateShapeGeometryCommand(drag.shapeId, { rotation: deg }, drag.coalesceKey)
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
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                    onBlur={commitInlineText}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setEditingNodeId(null);
                      } else if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        commitInlineText();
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
                    className="absolute z-20 resize-none overflow-hidden rounded border-2 border-primary bg-white/95 p-1.5 leading-snug outline-none shadow-floating"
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
                const mid = getPointAtRatio(res.points, 0.5);
                const sx = mid.x * viewport.zoom + viewport.offsetX;
                const sy = mid.y * viewport.zoom + viewport.offsetY;
                return (
                  <input
                    autoFocus
                    type="text"
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                    onBlur={commitInlineText}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditingNodeId(null);
                      else if (e.key === 'Enter') commitInlineText();
                    }}
                    style={{ left: sx - 70, top: sy - 14, width: 140 }}
                    className="absolute z-20 h-7 rounded-control border-2 border-primary bg-white px-2 text-center text-xs text-slate-900 shadow-floating outline-none"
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

          {/* Context Menu on right-click (PRD 5.3) */}
          {contextMenu && (
            <div
              style={{
                left: clamp(contextMenu.screenX, 8, Math.max(8, size.width - 190)),
                top: clamp(contextMenu.screenY, 8, Math.max(8, size.height - 260)),
              }}
              className="pointer-events-auto absolute z-30 w-44 rounded-card border border-border bg-panel p-1 text-xs shadow-dialog"
            >
              {selectedIds.length === 1 && (
                <button
                  type="button"
                  onClick={() => {
                    openInlineEditor(selectedIds[0]);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft"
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
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-primary-soft disabled:opacity-40"
              >
                <span>Group</span>
                <span className="font-mono text-[10px] text-muted">Ctrl+G</span>
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  dispatch(createUngroupNodesCommand(selectedIds));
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
          )}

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
