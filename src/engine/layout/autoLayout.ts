import type { ConnectorNode, Point, ShapeNode } from '@/core/model/types';
import type { DocumentCommand } from '@/core/commands/command';

export type AutoLayoutAlgorithm =
  | 'hierarchical-tb'
  | 'hierarchical-lr'
  | 'tree'
  | 'radial'
  | 'organic'
  | 'grid';

export interface AutoLayoutOptions {
  algorithm: AutoLayoutAlgorithm;
  nodeSpacingX?: number;
  nodeSpacingY?: number;
  originX?: number;
  originY?: number;
}

/**
 * Pure graph layout engine supporting 6 PRD Section 4.8 modes:
 * Hierarchical (TB & LR), Tree, Radial, Organic (Force-Directed), and Grid.
 * Resilient to cyclic and disconnected graphs.
 */
export function computeAutoLayoutPositions(
  shapes: ShapeNode[],
  connectors: ConnectorNode[],
  options: AutoLayoutOptions
): Map<string, Point> {
  const result = new Map<string, Point>();
  if (shapes.length === 0) return result;

  const gapX = options.nodeSpacingX ?? 64;
  const gapY = options.nodeSpacingY ?? 56;
  const originX = options.originX ?? 80;
  const originY = options.originY ?? 80;

  const shapeIds = new Set(shapes.map((s) => s.id));
  const shapeById = new Map(shapes.map((s) => [s.id, s]));

  // Build directed adjacency among targeted shapes
  const outgoing = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const s of shapes) {
    outgoing.set(s.id, []);
    inDegree.set(s.id, 0);
  }
  for (const c of connectors) {
    if (c.from.kind === 'free' || c.to.kind === 'free') continue;
    const u = c.from.shapeId;
    const v = c.to.shapeId;
    if (!shapeIds.has(u) || !shapeIds.has(v) || u === v) continue;
    outgoing.get(u)!.push(v);
    inDegree.set(v, (inDegree.get(v) ?? 0) + 1);
  }

  if (options.algorithm === 'grid') {
    const cols = Math.max(1, Math.ceil(Math.sqrt(shapes.length)));
    const maxW = Math.max(...shapes.map((s) => s.w));
    const maxH = Math.max(...shapes.map((s) => s.h));
    shapes.forEach((s, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      result.set(s.id, {
        x: Math.round(originX + col * (maxW + gapX)),
        y: Math.round(originY + row * (maxH + gapY)),
      });
    });
    return result;
  }

  // Assign topological ranks via cycle-safe BFS (handles cycles & disconnected components)
  const rank = new Map<string, number>();
  const roots = shapes.filter((s) => (inDegree.get(s.id) ?? 0) === 0).map((s) => s.id);
  const queue: string[] = roots.length > 0 ? [...roots] : [shapes[0].id];
  for (const r of queue) rank.set(r, 0);

  const visited = new Set<string>(queue);
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const rU = rank.get(u) ?? 0;
    for (const v of outgoing.get(u) ?? []) {
      if (!visited.has(v)) {
        visited.add(v);
        rank.set(v, rU + 1);
        queue.push(v);
      }
    }
    // Pick up any remaining disconnected component
    if (head === queue.length && visited.size < shapes.length) {
      const nextUnvisited = shapes.find((s) => !visited.has(s.id));
      if (nextUnvisited) {
        visited.add(nextUnvisited.id);
        rank.set(nextUnvisited.id, 0);
        queue.push(nextUnvisited.id);
      }
    }
  }

  // Group nodes by rank
  const layers = new Map<number, ShapeNode[]>();
  for (const s of shapes) {
    const r = rank.get(s.id) ?? 0;
    const arr = layers.get(r) ?? [];
    arr.push(s);
    layers.set(r, arr);
  }
  const sortedRanks = Array.from(layers.keys()).sort((a, b) => a - b);

  if (options.algorithm === 'hierarchical-tb' || options.algorithm === 'tree') {
    let cursorY = originY;
    for (const r of sortedRanks) {
      const row = layers.get(r)!;
      const totalRowW =
        row.reduce((acc, s) => acc + s.w, 0) + Math.max(0, row.length - 1) * gapX;
      const rowStartX =
        options.algorithm === 'tree'
          ? Math.max(originX, originX + 360 - totalRowW / 2)
          : originX;
      let cursorX = rowStartX;
      let maxH = 0;
      for (const s of row) {
        result.set(s.id, { x: Math.round(cursorX), y: Math.round(cursorY) });
        cursorX += s.w + gapX;
        if (s.h > maxH) maxH = s.h;
      }
      cursorY += maxH + gapY;
    }
    return result;
  }

  if (options.algorithm === 'hierarchical-lr') {
    let cursorX = originX;
    for (const r of sortedRanks) {
      const col = layers.get(r)!;
      let cursorY = originY;
      let maxW = 0;
      for (const s of col) {
        result.set(s.id, { x: Math.round(cursorX), y: Math.round(cursorY) });
        cursorY += s.h + gapY;
        if (s.w > maxW) maxW = s.w;
      }
      cursorX += maxW + gapX;
    }
    return result;
  }

  if (options.algorithm === 'radial') {
    const centerX = originX + 380;
    const centerY = originY + 260;
    const ringStep = 175;
    for (const r of sortedRanks) {
      const ring = layers.get(r)!;
      if (r === 0 && ring.length === 1) {
        const s = ring[0];
        result.set(s.id, {
          x: Math.round(centerX - s.w / 2),
          y: Math.round(centerY - s.h / 2),
        });
        continue;
      }
      const radius = Math.max(120, r * ringStep);
      ring.forEach((s, idx) => {
        const angle = (2 * Math.PI * idx) / ring.length - Math.PI / 2;
        result.set(s.id, {
          x: Math.round(centerX + Math.cos(angle) * radius - s.w / 2),
          y: Math.round(centerY + Math.sin(angle) * radius - s.h / 2),
        });
      });
    }
    return result;
  }

  // Organic (deterministic Fruchterman-Reingold force-directed layout)
  const pos = new Map<string, { x: number; y: number }>();
  const cols = Math.max(1, Math.ceil(Math.sqrt(shapes.length)));
  shapes.forEach((s, i) => {
    pos.set(s.id, {
      x: originX + (i % cols) * 180,
      y: originY + Math.floor(i / cols) * 140,
    });
  });

  const k = 185;
  const iterations = 45;
  for (let iter = 0; iter < iterations; iter++) {
    const disp = new Map<string, { x: number; y: number }>();
    for (const s of shapes) disp.set(s.id, { x: 0, y: 0 });

    // Repulsive forces
    for (let i = 0; i < shapes.length; i++) {
      const u = shapes[i].id;
      const pu = pos.get(u)!;
      for (let j = i + 1; j < shapes.length; j++) {
        const v = shapes[j].id;
        const pv = pos.get(v)!;
        const dx = pu.x - pv.x;
        const dy = pu.y - pv.y;
        const dist = Math.max(12, Math.hypot(dx, dy));
        const force = (k * k) / dist;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        disp.get(u)!.x += fx;
        disp.get(u)!.y += fy;
        disp.get(v)!.x -= fx;
        disp.get(v)!.y -= fy;
      }
    }

    // Attractive forces along edges
    for (const [u, targets] of outgoing) {
      const pu = pos.get(u)!;
      for (const v of targets) {
        const pv = pos.get(v)!;
        const dx = pu.x - pv.x;
        const dy = pu.y - pv.y;
        const dist = Math.max(12, Math.hypot(dx, dy));
        const force = (dist * dist) / k;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        disp.get(u)!.x -= fx;
        disp.get(u)!.y -= fy;
        disp.get(v)!.x += fx;
        disp.get(v)!.y += fy;
      }
    }

    const temp = Math.max(8, 90 * (1 - iter / iterations));
    for (const s of shapes) {
      const d = disp.get(s.id)!;
      const len = Math.max(0.01, Math.hypot(d.x, d.y));
      const p = pos.get(s.id)!;
      p.x += (d.x / len) * Math.min(len, temp);
      p.y += (d.y / len) * Math.min(len, temp);
    }
  }

  // Normalize top-left to (originX, originY)
  let minX = Infinity;
  let minY = Infinity;
  for (const p of pos.values()) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
  }
  for (const [id, p] of pos) {
    const s = shapeById.get(id)!;
    result.set(id, {
      x: Math.round(p.x - minX + originX),
      y: Math.round(p.y - minY + originY),
    });
    void s;
  }

  return result;
}

export function createAutoLayoutCommand(
  algorithm: AutoLayoutAlgorithm,
  selectedShapeIds?: string[]
): DocumentCommand {
  const selSet =
    selectedShapeIds && selectedShapeIds.length > 1
      ? new Set(selectedShapeIds)
      : null;

  return {
    type: `layout.auto.${algorithm}`,
    label: `Auto Layout (${algorithm})`,
    apply(draft, baseDoc) {
      const pageIdx = Math.max(
        0,
        baseDoc.pages.findIndex((p) => p.id === baseDoc.activePageId)
      );
      const basePage = baseDoc.pages[pageIdx];
      const draftPage = draft.pages[pageIdx];
      if (!basePage || !draftPage) return;

      const shapes: ShapeNode[] = [];
      const connectors: ConnectorNode[] = [];
      for (const layer of basePage.layers) {
        if (!layer.visible || layer.locked) continue;
        for (const n of layer.nodes) {
          if (n.hidden || n.locked) continue;
          if (n.kind === 'shape' && (!selSet || selSet.has(n.id))) {
            shapes.push(n);
          } else if (n.kind === 'connector') {
            connectors.push(n);
          }
        }
      }

      if (shapes.length < 2) return;

      const minX = selSet ? Math.min(...shapes.map((s) => s.x)) : 80;
      const minY = selSet ? Math.min(...shapes.map((s) => s.y)) : 80;

      const positions = computeAutoLayoutPositions(shapes, connectors, {
        algorithm,
        originX: minX,
        originY: minY,
      });

      for (const layer of draftPage.layers) {
        if (layer.locked) continue;
        for (const n of layer.nodes) {
          if (n.kind === 'shape' && !n.locked) {
            const target = positions.get(n.id);
            if (target) {
              n.x = target.x;
              n.y = target.y;
            }
          }
        }
      }
    },
  };
}

/**
 * Auto-Tidy Connectors (PRD 4.8):
 * Clears messy manual waypoints and picks optimal facing ports (E<->W or S<->N)
 * based on relative centers between connected shapes.
 */
export function createAutoTidyConnectorsCommand(): DocumentCommand {
  return {
    type: 'connectors.autoTidy',
    label: 'Auto-tidy connectors',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      const shapeMap = new Map<string, ShapeNode>();
      for (const l of page.layers) {
        for (const n of l.nodes) {
          if (n.kind === 'shape') shapeMap.set(n.id, n);
        }
      }

      for (const l of page.layers) {
        if (l.locked) continue;
        for (const n of l.nodes) {
          if (n.kind !== 'connector' || n.locked) continue;
          const seq = n.data as Record<string, unknown> | undefined;
          if (seq?.domain === 'uml-sequence') continue;

          n.waypoints = [];
          n.routing = 'orthogonal';

          if (n.from.kind !== 'free' && n.to.kind !== 'free') {
            const s1 = shapeMap.get(n.from.shapeId);
            const s2 = shapeMap.get(n.to.shapeId);
            if (s1 && s2 && s1.id !== s2.id) {
              const dx = s2.x + s2.w / 2 - (s1.x + s1.w / 2);
              const dy = s2.y + s2.h / 2 - (s1.y + s1.h / 2);
              if (Math.abs(dx) >= Math.abs(dy)) {
                n.from = { kind: 'port', shapeId: s1.id, portId: dx >= 0 ? 'e' : 'w' };
                n.to = { kind: 'port', shapeId: s2.id, portId: dx >= 0 ? 'w' : 'e' };
              } else {
                n.from = { kind: 'port', shapeId: s1.id, portId: dy >= 0 ? 's' : 'n' };
                n.to = { kind: 'port', shapeId: s2.id, portId: dy >= 0 ? 'n' : 's' };
              }
            }
          }
        }
      }
    },
  };
}
