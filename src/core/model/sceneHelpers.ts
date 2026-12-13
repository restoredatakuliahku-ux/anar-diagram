import type {
  ConnectorNode,
  ContainerNode,
  DiagramNode,
  FlowForgeDocument,
  GroupNode,
  Layer,
  Page,
  Point,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import { getShapeAABB, rectContainsPoint } from '@/engine/geometry/geometry';
import { SpatialIndex } from '@/engine/spatial/spatialIndex';

export function getActivePage(doc: FlowForgeDocument): Page | undefined {
  return doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
}

export interface FlattenedScene {
  page: Page | undefined;
  shapes: ShapeNode[];
  connectors: ConnectorNode[];
  containers: ContainerNode[];
  groups: GroupNode[];
  shapeMap: Map<string, ShapeNode>;
  containerMap: Map<string, ContainerNode>;
  nodeMap: Map<string, DiagramNode>;
  nodeLayerMap: Map<string, Layer>;
  spatialIndex: SpatialIndex<string>;
}

/**
 * Deduplicates nodes sharing identical IDs within each page (defends against
 * legacy corrupted saves or StrictMode double-mounts). Preserves the first occurrence.
 */
export function deduplicateDocumentNodes(doc: FlowForgeDocument): FlowForgeDocument {
  let changed = false;
  const nextPages = doc.pages.map((page) => {
    const seen = new Set<string>();
    let pageChanged = false;
    const nextLayers = page.layers.map((layer) => {
      const filtered = layer.nodes.filter((n) => {
        if (seen.has(n.id)) {
          pageChanged = true;
          return false;
        }
        seen.add(n.id);
        return true;
      });
      return filtered.length === layer.nodes.length ? layer : { ...layer, nodes: filtered };
    });
    if (pageChanged) changed = true;
    return pageChanged ? { ...page, layers: nextLayers } : page;
  });
  return changed ? { ...doc, pages: nextPages } : doc;
}

/**
 * Builds a fast lookup and Quadtree spatial index for the active page.
 */
export function buildFlattenedScene(doc: FlowForgeDocument): FlattenedScene {
  const page = getActivePage(doc);
  const shapes: ShapeNode[] = [];
  const connectors: ConnectorNode[] = [];
  const containers: ContainerNode[] = [];
  const groups: GroupNode[] = [];
  const shapeMap = new Map<string, ShapeNode>();
  const containerMap = new Map<string, ContainerNode>();
  const nodeMap = new Map<string, DiagramNode>();
  const nodeLayerMap = new Map<string, Layer>();
  const spatialItems: { id: string; bounds: Rect }[] = [];

  if (page) {
    for (const layer of page.layers) {
      for (const node of layer.nodes) {
        if (nodeMap.has(node.id)) continue;
        nodeMap.set(node.id, node);
        nodeLayerMap.set(node.id, layer);

        if (node.kind === 'group') {
          groups.push(node);
          continue;
        }
        if (!layer.visible || node.hidden) continue;

        if (node.kind === 'shape') {
          shapes.push(node);
          shapeMap.set(node.id, node);
          spatialItems.push({ id: node.id, bounds: getShapeAABB(node) });
        } else if (node.kind === 'container') {
          containers.push(node);
          containerMap.set(node.id, node);
        } else if (node.kind === 'connector') {
          connectors.push(node);
        }
      }
    }
  }

  const spatialIndex = new SpatialIndex<string>(12, 8);
  spatialIndex.bulkLoad(spatialItems);

  return {
    page,
    shapes,
    connectors,
    containers,
    groups,
    shapeMap,
    containerMap,
    nodeMap,
    nodeLayerMap,
    spatialIndex,
  };
}

/**
 * Recursively collects all descendant shape/container IDs owned by `containerId`.
 */
export function getContainerDescendantIds(
  doc: FlowForgeDocument,
  containerId: string
): string[] {
  const page = getActivePage(doc);
  if (!page) return [];

  const childrenByParent = new Map<string, string[]>();
  for (const layer of page.layers) {
    for (const node of layer.nodes) {
      if (node.parentId) {
        const list = childrenByParent.get(node.parentId) ?? [];
        list.push(node.id);
        childrenByParent.set(node.parentId, list);
      }
    }
  }

  const descendants: string[] = [];
  const queue = [...(childrenByParent.get(containerId) ?? [])];
  const visited = new Set<string>([containerId]);

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    descendants.push(id);
    const sub = childrenByParent.get(id);
    if (sub) queue.push(...sub);
  }
  return descendants;
}

/**
 * Finds the innermost (smallest area) visible unlocked container enclosing `point`.
 */
export function findEnclosingContainer(
  containers: ContainerNode[],
  point: Point,
  excludeId?: string
): ContainerNode | null {
  let best: ContainerNode | null = null;
  let bestArea = Infinity;
  for (const c of containers) {
    if (c.id === excludeId || c.locked || c.hidden) continue;
    if (rectContainsPoint({ x: c.x, y: c.y, w: c.w, h: c.h }, point)) {
      const area = c.w * c.h;
      if (area < bestArea) {
        bestArea = area;
        best = c;
      }
    }
  }
  return best;
}

/**
 * Expands any selected node ID to include sibling members if it belongs to a group.
 */
export function expandSelectionWithGroups(
  doc: FlowForgeDocument,
  ids: string[]
): string[] {
  const page = getActivePage(doc);
  if (!page) return ids;

  const groups: GroupNode[] = [];
  for (const layer of page.layers) {
    for (const n of layer.nodes) {
      if (n.kind === 'group') groups.push(n);
    }
  }

  const expanded = new Set<string>(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of groups) {
      const touchesGroup =
        expanded.has(g.id) || g.childIds.some((cid) => expanded.has(cid));
      if (touchesGroup) {
        for (const cid of g.childIds) {
          if (!expanded.has(cid)) {
            expanded.add(cid);
            changed = true;
          }
        }
      }
    }
  }

  return Array.from(expanded);
}

/**
 * Resolves all shape IDs inside a set of node IDs (expanding groups recursively).
 */
export function resolveShapeIds(doc: FlowForgeDocument, ids: string[]): string[] {
  const page = getActivePage(doc);
  if (!page) return [];

  const nodeMap = new Map<string, DiagramNode>();
  for (const layer of page.layers) {
    for (const n of layer.nodes) {
      nodeMap.set(n.id, n);
    }
  }

  const result = new Set<string>();
  const visit = (id: string) => {
    const node = nodeMap.get(id);
    if (!node) return;
    if (node.kind === 'shape') {
      result.add(node.id);
    } else if (node.kind === 'group') {
      for (const cid of node.childIds) visit(cid);
    }
  };

  for (const id of ids) visit(id);
  return Array.from(result);
}
