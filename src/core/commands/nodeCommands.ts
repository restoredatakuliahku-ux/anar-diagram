import type { Draft, Patch } from 'immer';
import type { DocumentCommand, FastCommandResult } from '@/core/commands/command';
import type {
  DiagramNode,
  FlowForgeDocument,
  GroupNode,
  NodeStyle,
  Page,
  ShapeNode,
} from '@/core/model/types';
import {
  clamp,
  getShapeAABB,
  mergeRects,
  MIN_SHAPE_SIZE,
  normalizeAngle,
  rotatePointAround,
} from '@/engine/geometry/geometry';
import type { Rect } from '@/core/model/types';

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';
export type SameSizeMode = 'width' | 'height' | 'both';
export type ArrangeDirection = 'front' | 'back' | 'forward' | 'backward';

function getActivePageIndex(doc: FlowForgeDocument): number {
  const idx = doc.pages.findIndex((p) => p.id === doc.activePageId);
  return idx >= 0 ? idx : 0;
}

function getDraftActivePage(draft: Draft<FlowForgeDocument>): Draft<Page> | undefined {
  return draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
}

interface NodeLocation {
  pageIndex: number;
  layerIndex: number;
  nodeIndex: number;
}

/**
 * Scans the plain unproxied document to locate targeted shapes in O(N) plain JS,
 * preventing Immer from allocating proxies for thousands of untouched nodes.
 */
function locateEditableShapes(
  doc: FlowForgeDocument,
  targetIds: Set<string>,
  includeLocked = false
): NodeLocation[] {
  const pageIndex = getActivePageIndex(doc);
  const page = doc.pages[pageIndex];
  if (!page) return [];

  const expanded = new Set<string>(targetIds);
  for (let li = 0; li < page.layers.length; li++) {
    const nodes = page.layers[li].nodes;
    for (let ni = 0; ni < nodes.length; ni++) {
      const node = nodes[ni];
      if (node.kind === 'group' && expanded.has(node.id)) {
        for (const cid of node.childIds) expanded.add(cid);
      }
    }
  }

  const locations: NodeLocation[] = [];
  for (let li = 0; li < page.layers.length; li++) {
    const layer = page.layers[li];
    if (layer.locked && !includeLocked) continue;
    const nodes = layer.nodes;
    for (let ni = 0; ni < nodes.length; ni++) {
      const node = nodes[ni];
      if (node.kind === 'shape' && expanded.has(node.id)) {
        if (!includeLocked && node.locked) continue;
        locations.push({ pageIndex, layerIndex: li, nodeIndex: ni });
      }
    }
  }
  return locations;
}

function collectEditableShapes(
  draft: Draft<FlowForgeDocument>,
  baseDoc: FlowForgeDocument,
  targetIds: Set<string>,
  includeLocked = false
): Draft<ShapeNode>[] {
  const locations = locateEditableShapes(baseDoc, targetIds, includeLocked);
  const shapes: Draft<ShapeNode>[] = [];
  for (let i = 0; i < locations.length; i++) {
    const loc = locations[i];
    const node = draft.pages[loc.pageIndex].layers[loc.layerIndex].nodes[loc.nodeIndex];
    if (node && node.kind === 'shape') {
      shapes.push(node);
    }
  }
  return shapes;
}

function collectMovedConnectorIds(
  doc: FlowForgeDocument,
  expandedTargetIds: Set<string>,
  movedShapeIds: Set<string>
): Set<string> {
  const pageIndex = getActivePageIndex(doc);
  const page = doc.pages[pageIndex];
  const out = new Set<string>();
  if (!page) return out;

  for (let li = 0; li < page.layers.length; li++) {
    const layer = page.layers[li];
    if (layer.locked) continue;
    for (let ni = 0; ni < layer.nodes.length; ni++) {
      const node = layer.nodes[ni];
      if (node.kind !== 'connector' || node.locked) continue;
      const explicit = expandedTargetIds.has(node.id);
      const fromMoved =
        node.from.kind === 'free' ? explicit : movedShapeIds.has(node.from.shapeId);
      const toMoved =
        node.to.kind === 'free' ? explicit : movedShapeIds.has(node.to.shapeId);
      if (fromMoved && toMoved) {
        const hasMovableCoords =
          node.waypoints.length > 0 ||
          node.from.kind === 'free' ||
          node.to.kind === 'free';
        if (hasMovableCoords) {
          out.add(node.id);
        }
      }
    }
  }
  return out;
}

export function createMoveNodesCommand(
  nodeIds: string[],
  dx: number,
  dy: number,
  coalesceKey?: string
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.move',
    label: 'Move nodes',
    coalesceKey,
    apply(draft, baseDoc) {
      if (dx === 0 && dy === 0) return;
      const shapes = collectEditableShapes(draft, baseDoc, idSet);
      const movedShapeIds = new Set<string>();
      for (let i = 0; i < shapes.length; i++) {
        shapes[i].x += dx;
        shapes[i].y += dy;
        movedShapeIds.add(shapes[i].id);
      }

      // Rigidly translate manual waypoints & free endpoints of connectors moving with the group/selection
      const page = getDraftActivePage(draft);
      if (!page) return;
      const expanded = new Set<string>(idSet);
      for (const layer of page.layers) {
        for (const node of layer.nodes) {
          if (node.kind === 'group' && (expanded.has(node.id) || node.childIds.some((c) => expanded.has(c)))) {
            for (const cid of node.childIds) expanded.add(cid);
          }
        }
      }
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'connector' || node.locked) continue;
          const explicit = expanded.has(node.id);
          const fromMoved =
            node.from.kind === 'free' ? explicit : movedShapeIds.has(node.from.shapeId);
          const toMoved =
            node.to.kind === 'free' ? explicit : movedShapeIds.has(node.to.shapeId);
          if (!fromMoved || !toMoved) continue;
          if (node.from.kind === 'free') {
            node.from.point.x += dx;
            node.from.point.y += dy;
          }
          if (node.to.kind === 'free') {
            node.to.point.x += dx;
            node.to.point.y += dy;
          }
          for (let wi = 0; wi < node.waypoints.length; wi++) {
            node.waypoints[wi].x += dx;
            node.waypoints[wi].y += dy;
          }
        }
      }
    },
    executeFast(baseDoc, nowIso): FastCommandResult | null {
      if (dx === 0 && dy === 0) return null;
      const locations = locateEditableShapes(baseDoc, idSet);
      if (locations.length === 0) return null;

      // Fall back to Immer `apply` when any moving connector has manual waypoints or free endpoints
      const pageIndex = locations[0].pageIndex;
      const origPage = baseDoc.pages[pageIndex];
      const movedShapeIds = new Set<string>();
      for (let i = 0; i < locations.length; i++) {
        const loc = locations[i];
        movedShapeIds.add(origPage.layers[loc.layerIndex].nodes[loc.nodeIndex].id);
      }
      const movedConnectors = collectMovedConnectorIds(baseDoc, idSet, movedShapeIds);
      if (movedConnectors.size > 0) return null;

      const patches: Patch[] = [];
      const inversePatches: Patch[] = [];

      const pages = baseDoc.pages.slice();
      const layers = origPage.layers.slice();
      const clonedLayerNodes = new Map<number, DiagramNode[]>();

      for (let i = 0; i < locations.length; i++) {
        const { layerIndex, nodeIndex } = locations[i];
        let nodes = clonedLayerNodes.get(layerIndex);
        if (!nodes) {
          nodes = origPage.layers[layerIndex].nodes.slice();
          clonedLayerNodes.set(layerIndex, nodes);
        }
        const orig = nodes[nodeIndex] as ShapeNode;
        const nextX = orig.x + dx;
        const nextY = orig.y + dy;
        nodes[nodeIndex] = { ...orig, x: nextX, y: nextY };

        if (dx !== 0) {
          patches.push({
            op: 'replace',
            path: ['pages', pageIndex, 'layers', layerIndex, 'nodes', nodeIndex, 'x'],
            value: nextX,
          });
          inversePatches.push({
            op: 'replace',
            path: ['pages', pageIndex, 'layers', layerIndex, 'nodes', nodeIndex, 'x'],
            value: orig.x,
          });
        }
        if (dy !== 0) {
          patches.push({
            op: 'replace',
            path: ['pages', pageIndex, 'layers', layerIndex, 'nodes', nodeIndex, 'y'],
            value: nextY,
          });
          inversePatches.push({
            op: 'replace',
            path: ['pages', pageIndex, 'layers', layerIndex, 'nodes', nodeIndex, 'y'],
            value: orig.y,
          });
        }
      }

      for (const [layerIndex, nodes] of clonedLayerNodes) {
        layers[layerIndex] = { ...origPage.layers[layerIndex], nodes };
      }

      pages[pageIndex] = { ...origPage, layers };

      if (baseDoc.meta.updatedAt !== nowIso) {
        patches.push({ op: 'replace', path: ['meta', 'updatedAt'], value: nowIso });
        inversePatches.push({
          op: 'replace',
          path: ['meta', 'updatedAt'],
          value: baseDoc.meta.updatedAt,
        });
      }

      const document: FlowForgeDocument = {
        ...baseDoc,
        pages,
        meta: { ...baseDoc.meta, updatedAt: nowIso },
      };

      return { document, patches, inversePatches };
    },
  };
}

export interface GroupShapeSnapshot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GroupConnectorSnapshot {
  id: string;
  fromFree?: { x: number; y: number };
  toFree?: { x: number; y: number };
  waypoints: Array<{ x: number; y: number }>;
}

/**
 * Proportionally scales a Group or Multi-Selection of shapes (and internal connector
 * waypoints / free endpoints) from `initialBounds` into `targetBounds` in one
 * coalesced, 100% Undo/Redo-reversible command (Phase 14).
 */
export function createScaleNodesCommand(
  shapeSnapshots: GroupShapeSnapshot[],
  connectorSnapshots: GroupConnectorSnapshot[],
  initialBounds: { x: number; y: number; w: number; h: number },
  targetBounds: { x: number; y: number; w: number; h: number },
  coalesceKey?: string
): DocumentCommand {
  const shapeSnapMap = new Map(shapeSnapshots.map((s) => [s.id, s]));
  const connSnapMap = new Map(connectorSnapshots.map((c) => [c.id, c]));

  return {
    type: 'nodes.scaleGroup',
    label: 'Resize group',
    coalesceKey,
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || shapeSnapshots.length === 0) return;

      const baseW = Math.max(1, initialBounds.w);
      const baseH = Math.max(1, initialBounds.h);
      const rawSx = targetBounds.w / baseW;
      const rawSy = targetBounds.h / baseH;
      if (!Number.isFinite(rawSx) || !Number.isFinite(rawSy)) return;

      // Ensure no individual shape collapses below MIN_SHAPE_SIZE
      let minSx = 0.05;
      let minSy = 0.05;
      for (const s of shapeSnapshots) {
        if (s.w > 0) minSx = Math.max(minSx, MIN_SHAPE_SIZE / s.w);
        if (s.h > 0) minSy = Math.max(minSy, MIN_SHAPE_SIZE / s.h);
      }
      const sx = Math.max(minSx, rawSx);
      const sy = Math.max(minSy, rawSy);

      // Anchor X/Y properly when clamped to minimum scale
      const actualW = baseW * sx;
      const actualH = baseH * sy;
      const movedLeft = Math.abs(targetBounds.x - initialBounds.x) > 0.5;
      const movedTop = Math.abs(targetBounds.y - initialBounds.y) > 0.5;
      const originX = movedLeft
        ? initialBounds.x + initialBounds.w - actualW
        : targetBounds.x;
      const originY = movedTop
        ? initialBounds.y + initialBounds.h - actualH
        : targetBounds.y;

      const mapX = (px: number) => originX + (px - initialBounds.x) * sx;
      const mapY = (py: number) => originY + (py - initialBounds.y) * sy;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.locked) continue;
          if (node.kind === 'shape') {
            const snap = shapeSnapMap.get(node.id);
            if (!snap) continue;
            node.x = Math.round(mapX(snap.x));
            node.y = Math.round(mapY(snap.y));
            node.w = Math.max(MIN_SHAPE_SIZE, Math.round(snap.w * sx));
            node.h = Math.max(MIN_SHAPE_SIZE, Math.round(snap.h * sy));
          } else if (node.kind === 'connector') {
            const snap = connSnapMap.get(node.id);
            if (!snap) continue;
            if (snap.fromFree && node.from.kind === 'free') {
              node.from.point = {
                x: Math.round(mapX(snap.fromFree.x)),
                y: Math.round(mapY(snap.fromFree.y)),
              };
            }
            if (snap.toFree && node.to.kind === 'free') {
              node.to.point = {
                x: Math.round(mapX(snap.toFree.x)),
                y: Math.round(mapY(snap.toFree.y)),
              };
            }
            if (snap.waypoints.length > 0) {
              node.waypoints = snap.waypoints.map((wp) => ({
                x: Math.round(mapX(wp.x)),
                y: Math.round(mapY(wp.y)),
              }));
            }
          }
        }
      }
    },
  };
}

export interface GroupRotateShapeSnapshot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}

/**
 * Rotates a Group or Multi-Selection of shapes (plus internal free endpoints & waypoints)
 * around a shared `center` by `deltaDeg` in a single coalesced Undo/Redo command.
 */
export function createRotateNodesCommand(
  shapeSnapshots: GroupRotateShapeSnapshot[],
  connectorSnapshots: GroupConnectorSnapshot[],
  center: { x: number; y: number },
  deltaDeg: number,
  coalesceKey?: string,
  groupSnapshots: Array<{ id: string; rotation: number }> = []
): DocumentCommand {
  const shapeSnapMap = new Map(shapeSnapshots.map((s) => [s.id, s]));
  const connSnapMap = new Map(connectorSnapshots.map((c) => [c.id, c]));
  const groupSnapMap = new Map(groupSnapshots.map((g) => [g.id, g]));

  return {
    type: 'nodes.rotateGroup',
    label: 'Rotate selection',
    coalesceKey,
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || shapeSnapshots.length === 0) return;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.locked) continue;
          if (node.kind === 'group') {
            const gSnap = groupSnapMap.get(node.id);
            if (gSnap) {
              node.rotation = normalizeAngle(Math.round(gSnap.rotation + deltaDeg));
            }
          } else if (node.kind === 'shape') {
            const snap = shapeSnapMap.get(node.id);
            if (!snap) continue;
            const origCenter = { x: snap.x + snap.w / 2, y: snap.y + snap.h / 2 };
            const rotatedCenter = rotatePointAround(origCenter, center, deltaDeg);
            node.x = Math.round(rotatedCenter.x - snap.w / 2);
            node.y = Math.round(rotatedCenter.y - snap.h / 2);
            node.rotation = normalizeAngle(Math.round(snap.rotation + deltaDeg));
          } else if (node.kind === 'connector') {
            const snap = connSnapMap.get(node.id);
            if (!snap) continue;
            if (snap.fromFree && node.from.kind === 'free') {
              const rp = rotatePointAround(snap.fromFree, center, deltaDeg);
              node.from.point = { x: Math.round(rp.x), y: Math.round(rp.y) };
            }
            if (snap.toFree && node.to.kind === 'free') {
              const rp = rotatePointAround(snap.toFree, center, deltaDeg);
              node.to.point = { x: Math.round(rp.x), y: Math.round(rp.y) };
            }
            if (snap.waypoints.length > 0) {
              node.waypoints = snap.waypoints.map((wp) => {
                const rp = rotatePointAround(wp, center, deltaDeg);
                return { x: Math.round(rp.x), y: Math.round(rp.y) };
              });
            }
          }
        }
      }
    },
  };
}

export interface ShapeGeometryPatch {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rotation?: number;
  cornerRadius?: number;
  aspectLocked?: boolean;
}

export function createUpdateShapeGeometryCommand(
  shapeId: string,
  patch: ShapeGeometryPatch,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'shape.geometry',
    label: 'Transform shape',
    coalesceKey,
    apply(draft, baseDoc) {
      const shapes = collectEditableShapes(draft, baseDoc, new Set([shapeId]));
      const node = shapes[0];
      if (!node) return;
      if (patch.x !== undefined) node.x = patch.x;
      if (patch.y !== undefined) node.y = patch.y;
      if (patch.w !== undefined) node.w = Math.max(MIN_SHAPE_SIZE, patch.w);
      if (patch.h !== undefined) node.h = Math.max(MIN_SHAPE_SIZE, patch.h);
      if (patch.rotation !== undefined) node.rotation = patch.rotation;
      if (patch.aspectLocked !== undefined) node.aspectLocked = patch.aspectLocked;
      if (patch.cornerRadius !== undefined) {
        node.style.cornerRadius = clamp(
          patch.cornerRadius,
          0,
          Math.min(node.w, node.h) / 2
        );
      }
    },
  };
}

export function createDeleteNodesCommand(nodeIds: string[]): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.delete',
    label: 'Delete nodes',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || idSet.size === 0) return;

      // Expand groups being deleted
      for (const layer of page.layers) {
        for (const n of layer.nodes) {
          if (n.kind === 'group' && idSet.has(n.id)) {
            for (const cid of n.childIds) idSet.add(cid);
          }
        }
      }

      for (const layer of page.layers) {
        if (layer.locked) continue;
        layer.nodes = layer.nodes.filter((n) => {
          if (n.locked) return true;
          if (idSet.has(n.id)) return false;
          if (n.kind === 'connector') {
            const fromDeleted = n.from.kind !== 'free' && idSet.has(n.from.shapeId);
            const toDeleted = n.to.kind !== 'free' && idSet.has(n.to.shapeId);
            if (fromDeleted || toDeleted) return false;
          }
          return true;
        });

        // Clean up group child references, empty groups, and orphaned container parentIds
        layer.nodes = layer.nodes.filter((n) => {
          if (n.parentId && idSet.has(n.parentId)) {
            n.parentId = null;
          }
          if (n.kind === 'group') {
            n.childIds = n.childIds.filter((cid) => !idSet.has(cid));
            return n.childIds.length > 0;
          }
          return true;
        });
      }
    },
  };
}

interface AlignUnit {
  shapes: Draft<ShapeNode>[];
  shapeIds: Set<string>;
  memberIds: Set<string>;
  aabb: Rect;
}

/**
 * Groups selected unlocked shapes into atomic Align Units:
 * - Each complete selected GroupNode becomes 1 atomic unit (card) so aligning never collapses its members.
 * - Each ungrouped shape becomes its own unit.
 */
function buildAlignUnits(
  draft: Draft<FlowForgeDocument>,
  baseDoc: FlowForgeDocument,
  idSet: Set<string>
): AlignUnit[] {
  const shapes = collectEditableShapes(draft, baseDoc, idSet);
  if (shapes.length === 0) return [];
  const page = getDraftActivePage(draft);
  if (!page) return [];

  const shapeById = new Map<string, Draft<ShapeNode>>();
  for (const s of shapes) shapeById.set(s.id, s);

  const assignedShapeIds = new Set<string>();
  const units: AlignUnit[] = [];

  for (const layer of page.layers) {
    for (const node of layer.nodes) {
      if (node.kind !== 'group' || node.childIds.length === 0) continue;
      const groupShapes: Draft<ShapeNode>[] = [];
      let allShapesSelected = true;
      for (const cid of node.childIds) {
        const s = shapeById.get(cid);
        if (s) {
          groupShapes.push(s);
        } else {
          // Check if cid is an unselected/locked shape on the page; ignore connectors in childIds
          const origNode = baseDoc.pages
            .find((p) => p.id === (baseDoc.activePageId ?? baseDoc.pages[0]?.id))
            ?.layers.flatMap((l) => l.nodes)
            .find((n) => n.id === cid);
          if (origNode?.kind === 'shape') {
            allShapesSelected = false;
            break;
          }
        }
      }
      if (!allShapesSelected || groupShapes.length === 0) continue;
      if (groupShapes.some((s) => assignedShapeIds.has(s.id))) continue;

      const aabb = mergeRects(groupShapes.map((s) => getShapeAABB(s)));
      if (!aabb) continue;
      const shapeIds = new Set(groupShapes.map((s) => s.id));
      for (const id of shapeIds) assignedShapeIds.add(id);
      units.push({
        shapes: groupShapes,
        shapeIds,
        memberIds: new Set(node.childIds),
        aabb,
      });
    }
  }

  for (const s of shapes) {
    if (assignedShapeIds.has(s.id)) continue;
    units.push({
      shapes: [s],
      shapeIds: new Set([s.id]),
      memberIds: new Set([s.id]),
      aabb: getShapeAABB(s),
    });
  }

  return units;
}

function translateAlignUnit(
  page: Draft<Page>,
  unit: AlignUnit,
  dx: number,
  dy: number
): void {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
  for (const s of unit.shapes) {
    s.x += dx;
    s.y += dy;
  }
  // Translate waypoints & free endpoints of internal connectors belonging to this unit
  for (const layer of page.layers) {
    if (layer.locked) continue;
    for (const node of layer.nodes) {
      if (node.kind !== 'connector' || node.locked) continue;
      const explicit = unit.memberIds.has(node.id);
      const fromIn =
        node.from.kind === 'free' ? explicit : unit.shapeIds.has(node.from.shapeId);
      const toIn =
        node.to.kind === 'free' ? explicit : unit.shapeIds.has(node.to.shapeId);
      if (!fromIn || !toIn) continue;
      if (node.from.kind === 'free') {
        node.from.point.x += dx;
        node.from.point.y += dy;
      }
      if (node.to.kind === 'free') {
        node.to.point.x += dx;
        node.to.point.y += dy;
      }
      for (const wp of node.waypoints) {
        wp.x += dx;
        wp.y += dy;
      }
    }
  }
}

export function createAlignNodesCommand(
  nodeIds: string[],
  mode: AlignMode
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: `nodes.align.${mode}`,
    label: `Align ${mode}`,
    apply(draft, baseDoc) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      const units = buildAlignUnits(draft, baseDoc, idSet);
      if (units.length === 0) return;

      // Single unit (1 Shape OR 1 atomic Group): align relative to active Page bounds
      if (units.length === 1) {
        const u = units[0];
        const pageW = page.size.width;
        const pageH = page.size.height;
        let dx = 0;
        let dy = 0;
        switch (mode) {
          case 'left':
            dx = 0 - u.aabb.x;
            break;
          case 'center':
            dx = pageW / 2 - (u.aabb.x + u.aabb.w / 2);
            break;
          case 'right':
            dx = pageW - (u.aabb.x + u.aabb.w);
            break;
          case 'top':
            dy = 0 - u.aabb.y;
            break;
          case 'middle':
            dy = pageH / 2 - (u.aabb.y + u.aabb.h / 2);
            break;
          case 'bottom':
            dy = pageH - (u.aabb.y + u.aabb.h);
            break;
        }
        translateAlignUnit(page, u, dx, dy);
        return;
      }

      // Multiple units: align units against each other while keeping every Group intact
      const minX = Math.min(...units.map((u) => u.aabb.x));
      const maxX = Math.max(...units.map((u) => u.aabb.x + u.aabb.w));
      const minY = Math.min(...units.map((u) => u.aabb.y));
      const maxY = Math.max(...units.map((u) => u.aabb.y + u.aabb.h));
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;

      for (const u of units) {
        let dx = 0;
        let dy = 0;
        switch (mode) {
          case 'left':
            dx = minX - u.aabb.x;
            break;
          case 'center':
            dx = midX - (u.aabb.x + u.aabb.w / 2);
            break;
          case 'right':
            dx = maxX - (u.aabb.x + u.aabb.w);
            break;
          case 'top':
            dy = minY - u.aabb.y;
            break;
          case 'middle':
            dy = midY - (u.aabb.y + u.aabb.h / 2);
            break;
          case 'bottom':
            dy = maxY - (u.aabb.y + u.aabb.h);
            break;
        }
        translateAlignUnit(page, u, dx, dy);
      }
    },
  };
}

export function createDistributeNodesCommand(
  nodeIds: string[],
  axis: DistributeAxis
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: `nodes.distribute.${axis}`,
    label: `Distribute ${axis}`,
    apply(draft, baseDoc) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      const units = buildAlignUnits(draft, baseDoc, idSet);
      if (units.length < 3) return;

      if (axis === 'horizontal') {
        units.sort((a, b) => a.aabb.x - b.aabb.x);
        const first = units[0].aabb;
        const last = units[units.length - 1].aabb;
        const totalSpan = last.x + last.w - first.x;
        const totalWidths = units.reduce((acc, u) => acc + u.aabb.w, 0);
        const gap = (totalSpan - totalWidths) / (units.length - 1);
        let cursor = first.x + first.w + gap;
        for (let i = 1; i < units.length - 1; i++) {
          translateAlignUnit(page, units[i], cursor - units[i].aabb.x, 0);
          cursor += units[i].aabb.w + gap;
        }
      } else {
        units.sort((a, b) => a.aabb.y - b.aabb.y);
        const first = units[0].aabb;
        const last = units[units.length - 1].aabb;
        const totalSpan = last.y + last.h - first.y;
        const totalHeights = units.reduce((acc, u) => acc + u.aabb.h, 0);
        const gap = (totalSpan - totalHeights) / (units.length - 1);
        let cursor = first.y + first.h + gap;
        for (let i = 1; i < units.length - 1; i++) {
          translateAlignUnit(page, units[i], 0, cursor - units[i].aabb.y);
          cursor += units[i].aabb.h + gap;
        }
      }
    },
  };
}

export function createSameSizeNodesCommand(
  nodeIds: string[],
  mode: SameSizeMode
): DocumentCommand {
  return {
    type: `nodes.sameSize.${mode}`,
    label: `Same size (${mode})`,
    apply(draft, baseDoc) {
      if (nodeIds.length < 2) return;
      const idSet = new Set(nodeIds);
      const shapes = collectEditableShapes(draft, baseDoc, idSet);
      if (shapes.length < 2) return;

      // Reference shape is the first selected ID if present, otherwise first editable shape
      const ref = shapes.find((s) => s.id === nodeIds[0]) ?? shapes[0];
      for (const s of shapes) {
        if (s.id === ref.id) continue;
        if (mode === 'width' || mode === 'both') s.w = ref.w;
        if (mode === 'height' || mode === 'both') s.h = ref.h;
      }
    },
  };
}

export function createArrangeNodesCommand(
  nodeIds: string[],
  direction: ArrangeDirection
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: `nodes.arrange.${direction}`,
    label: `Arrange ${direction}`,
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || idSet.size === 0) return;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        const nodes = layer.nodes;
        if (direction === 'front') {
          const rest = nodes.filter((n) => !idSet.has(n.id));
          const moved = nodes.filter((n) => idSet.has(n.id));
          layer.nodes = [...rest, ...moved];
        } else if (direction === 'back') {
          const moved = nodes.filter((n) => idSet.has(n.id));
          const rest = nodes.filter((n) => !idSet.has(n.id));
          layer.nodes = [...moved, ...rest];
        } else if (direction === 'forward') {
          for (let i = nodes.length - 2; i >= 0; i--) {
            if (idSet.has(nodes[i].id) && !idSet.has(nodes[i + 1].id)) {
              const tmp = nodes[i];
              nodes[i] = nodes[i + 1];
              nodes[i + 1] = tmp;
            }
          }
        } else if (direction === 'backward') {
          for (let i = 1; i < nodes.length; i++) {
            if (idSet.has(nodes[i].id) && !idSet.has(nodes[i - 1].id)) {
              const tmp = nodes[i];
              nodes[i] = nodes[i - 1];
              nodes[i - 1] = tmp;
            }
          }
        }
      }
    },
  };
}

export function createGroupNodesCommand(
  nodeIds: string[],
  groupId: string
): DocumentCommand {
  const uniqueIds = Array.from(new Set(nodeIds));
  return {
    type: 'nodes.group',
    label: 'Group nodes',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || uniqueIds.length < 2) return;

      // Support grouping unlocked nodes across any unlocked layer
      const validSet = new Set<string>();
      const shapeSet = new Set<string>();
      let targetLayer: Draft<Page>['layers'][number] | undefined;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const n of layer.nodes) {
          if (n.kind === 'group' || n.locked) continue;
          if (uniqueIds.includes(n.id)) {
            validSet.add(n.id);
            if (n.kind === 'shape') shapeSet.add(n.id);
            if (!targetLayer) targetLayer = layer;
          }
        }
      }
      if (!targetLayer || validSet.size < 2) return;

      // Automatically include unlocked internal connectors whose both ends are inside the group
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const n of layer.nodes) {
          if (n.kind !== 'connector' || n.locked) continue;
          const fromIn = n.from.kind !== 'free' && shapeSet.has(n.from.shapeId);
          const toIn = n.to.kind !== 'free' && shapeSet.has(n.to.shapeId);
          if (fromIn && toIn) {
            validSet.add(n.id);
          }
        }
      }

      const validChildren = Array.from(validSet);

      // Avoid creating an identical duplicate group
      for (const layer of page.layers) {
        for (const n of layer.nodes) {
          if (
            n.kind === 'group' &&
            n.childIds.length === validChildren.length &&
            n.childIds.every((cid) => validSet.has(cid))
          ) {
            return;
          }
        }
      }

      const group: GroupNode = {
        id: groupId,
        kind: 'group',
        parentId: null,
        childIds: validChildren,
      };
      targetLayer.nodes.push(group);
    },
  };
}

export function createUngroupNodesCommand(nodeIds: string[]): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.ungroup',
    label: 'Ungroup nodes',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page || idSet.size === 0) return;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        layer.nodes = layer.nodes.filter((n) => {
          if (n.kind !== 'group') return true;
          const matchesGroup =
            idSet.has(n.id) || n.childIds.some((cid) => idSet.has(cid));
          return !matchesGroup;
        });
      }
    },
  };
}

export function createSetNodesLockedCommand(
  nodeIds: string[],
  locked: boolean
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: locked ? 'nodes.lock' : 'nodes.unlock',
    label: locked ? 'Lock nodes' : 'Unlock nodes',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      for (const layer of page.layers) {
        for (const node of layer.nodes) {
          if (idSet.has(node.id)) {
            node.locked = locked;
          }
        }
      }
    },
  };
}

export function createSetNodesHiddenCommand(
  nodeIds: string[],
  hidden: boolean
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: hidden ? 'nodes.hide' : 'nodes.show',
    label: hidden ? 'Hide nodes' : 'Show nodes',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      for (const layer of page.layers) {
        for (const node of layer.nodes) {
          if (idSet.has(node.id)) {
            node.hidden = hidden;
          }
        }
      }
    },
  };
}

export function cloneNodesWithNewIds(
  sourceNodes: DiagramNode[],
  offsetX: number,
  offsetY: number,
  idFactory: (oldId: string, index: number) => string
): { cloned: DiagramNode[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>();
  sourceNodes.forEach((n, i) => {
    idMap.set(n.id, idFactory(n.id, i));
  });

  const cloned: DiagramNode[] = sourceNodes.map((orig) => {
    const copy = structuredClone(orig);
    copy.id = idMap.get(orig.id)!;
    copy.locked = false;
    copy.parentId = copy.parentId ? (idMap.get(copy.parentId) ?? null) : null;

    if (copy.kind === 'shape' || copy.kind === 'container') {
      copy.x += offsetX;
      copy.y += offsetY;
    } else if (copy.kind === 'group') {
      copy.childIds = copy.childIds.map((cid) => idMap.get(cid) ?? cid);
    } else if (copy.kind === 'connector') {
      if (copy.from.kind !== 'free') {
        copy.from.shapeId = idMap.get(copy.from.shapeId) ?? copy.from.shapeId;
      } else {
        copy.from.point = {
          x: copy.from.point.x + offsetX,
          y: copy.from.point.y + offsetY,
        };
      }
      if (copy.to.kind !== 'free') {
        copy.to.shapeId = idMap.get(copy.to.shapeId) ?? copy.to.shapeId;
      } else {
        copy.to.point = {
          x: copy.to.point.x + offsetX,
          y: copy.to.point.y + offsetY,
        };
      }
      copy.waypoints = copy.waypoints.map((pt) => ({
        x: pt.x + offsetX,
        y: pt.y + offsetY,
      }));
    }

    return copy;
  });

  return { cloned, idMap };
}

export function createPasteStyleCommand(
  targetNodeIds: string[],
  style: NodeStyle
): DocumentCommand {
  const idSet = new Set(targetNodeIds);
  const styleCopy = structuredClone(style);
  return {
    type: 'nodes.pasteStyle',
    label: 'Paste style',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (idSet.has(node.id) && !node.locked && node.kind !== 'group') {
            node.style = { ...node.style, ...styleCopy };
          }
        }
      }
    },
  };
}

export function createUpdateGridCommand(
  patch: Partial<Page['grid']>
): DocumentCommand {
  return {
    type: 'page.grid.update',
    label: 'Update grid settings',
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      Object.assign(page.grid, patch);
    },
  };
}

export function createToggleLayerFlagCommand(
  layerId: string,
  flag: 'visible' | 'locked'
): DocumentCommand {
  return {
    type: `layer.toggle.${flag}`,
    label: `Toggle layer ${flag}`,
    apply(draft) {
      const page = getDraftActivePage(draft);
      if (!page) return;
      const layer = page.layers.find((l) => l.id === layerId);
      if (!layer) return;
      layer[flag] = !layer[flag];
    },
  };
}
