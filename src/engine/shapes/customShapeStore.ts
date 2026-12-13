import type {
  CustomShapeRecord,
  CustomShapeVertex,
  Point,
  Port,
  PortDirection,
} from '@/core/model/types';
import type { DocumentCommand } from '@/core/commands/command';

export const GLOBAL_CUSTOM_SHAPES_STORAGE_KEY = 'flowforge_global_custom_shapes_v1';

export interface CustomShapeFallbackData {
  pathD: string;
  pathBoxW?: number;
  pathBoxH?: number;
  vertices?: CustomShapeVertex[];
  closed?: boolean;
}

export interface VertexStarterPreset {
  id: string;
  name: string;
  closed: boolean;
  vertices: CustomShapeVertex[];
}

function makeRegularPolygon(sides: number, radius = 0.44, angleOffsetDeg = -90): CustomShapeVertex[] {
  const pts: CustomShapeVertex[] = [];
  for (let i = 0; i < sides; i++) {
    const rad = ((angleOffsetDeg + (360 * i) / sides) * Math.PI) / 180;
    pts.push({
      x: Number((Math.cos(rad) * radius).toFixed(3)),
      y: Number((Math.sin(rad) * radius).toFixed(3)),
    });
  }
  return pts;
}

function makeStar(points = 5, outerR = 0.45, innerR = 0.2): CustomShapeVertex[] {
  const out: CustomShapeVertex[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const rad = ((-90 + (180 * i) / points) * Math.PI) / 180;
    out.push({
      x: Number((Math.cos(rad) * r).toFixed(3)),
      y: Number((Math.sin(rad) * r).toFixed(3)),
    });
  }
  return out;
}

export const VERTEX_STARTER_PRESETS: VertexStarterPreset[] = [
  {
    id: 'rect',
    name: 'Persegi',
    closed: true,
    vertices: [
      { x: -0.44, y: -0.38 },
      { x: 0.44, y: -0.38 },
      { x: 0.44, y: 0.38 },
      { x: -0.44, y: 0.38 },
    ],
  },
  {
    id: 'triangle',
    name: 'Segitiga',
    closed: true,
    vertices: [
      { x: 0, y: -0.44 },
      { x: 0.45, y: 0.4 },
      { x: -0.45, y: 0.4 },
    ],
  },
  {
    id: 'diamond',
    name: 'Diamond',
    closed: true,
    vertices: [
      { x: 0, y: -0.44 },
      { x: 0.46, y: 0 },
      { x: 0, y: 0.44 },
      { x: -0.46, y: 0 },
    ],
  },
  {
    id: 'pentagon',
    name: 'Pentagon',
    closed: true,
    vertices: makeRegularPolygon(5, 0.44, -90),
  },
  {
    id: 'hexagon',
    name: 'Hexagon',
    closed: true,
    vertices: makeRegularPolygon(6, 0.45, 0),
  },
  {
    id: 'star',
    name: 'Bintang',
    closed: true,
    vertices: makeStar(5, 0.45, 0.2),
  },
  {
    id: 'arrow-right',
    name: 'Panah',
    closed: true,
    vertices: [
      { x: -0.45, y: -0.2 },
      { x: 0.08, y: -0.2 },
      { x: 0.08, y: -0.4 },
      { x: 0.46, y: 0 },
      { x: 0.08, y: 0.4 },
      { x: 0.08, y: 0.2 },
      { x: -0.45, y: 0.2 },
    ],
  },
  {
    id: 'shield',
    name: 'Perisai',
    closed: true,
    vertices: [
      { x: -0.42, y: -0.42 },
      { x: 0.42, y: -0.42 },
      { x: 0.42, y: 0.04, smooth: true },
      { x: 0, y: 0.46, smooth: true },
      { x: -0.42, y: 0.04, smooth: true },
    ],
  },
  {
    id: 'trapezoid',
    name: 'Trapesium',
    closed: true,
    vertices: [
      { x: -0.3, y: -0.38 },
      { x: 0.3, y: -0.38 },
      { x: 0.46, y: 0.38 },
      { x: -0.46, y: 0.38 },
    ],
  },
  {
    id: 'cloud-blob',
    name: 'Kurva Halus',
    closed: true,
    vertices: [
      { x: -0.36, y: -0.28, smooth: true },
      { x: 0, y: -0.44, smooth: true },
      { x: 0.38, y: -0.24, smooth: true },
      { x: 0.44, y: 0.16, smooth: true },
      { x: 0.12, y: 0.42, smooth: true },
      { x: -0.32, y: 0.36, smooth: true },
      { x: -0.46, y: 0.04, smooth: true },
    ],
  },
];

/**
 * Converts normalized `[-0.5, 0.5]` vertices into a centered SVG path `d` scaled to `(w, h)`.
 * Supports mixed sharp corners (`L`) and smooth quadratic curves (`smooth: true`).
 */
export function buildSvgPathFromVertices(
  vertices: CustomShapeVertex[],
  w: number,
  h: number,
  closed = true
): string {
  if (vertices.length === 0) {
    const hw = w / 2;
    const hh = h / 2;
    return `M ${(-hw).toFixed(2)} ${(-hh).toFixed(2)} H ${hw.toFixed(2)} V ${hh.toFixed(2)} H ${(-hw).toFixed(2)} Z`;
  }
  const pts = vertices.map((v) => ({
    x: v.x * w,
    y: v.y * h,
    smooth: Boolean(v.smooth),
  }));

  if (pts.length === 1) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  }

  if (pts.length === 2 || !pts.some((p) => p.smooth)) {
    const segs = pts.map(
      (p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`
    );
    return closed ? `${segs.join(' ')} Z` : segs.join(' ');
  }

  const n = pts.length;
  const mid = (a: Point, b: Point): Point => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });

  if (closed) {
    const cmds: string[] = [];
    const firstStart = pts[0].smooth ? mid(pts[n - 1], pts[0]) : pts[0];
    cmds.push(`M ${firstStart.x.toFixed(2)} ${firstStart.y.toFixed(2)}`);

    for (let i = 0; i < n; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      if (curr.smooth) {
        const endPt = next.smooth ? mid(curr, next) : next;
        cmds.push(
          `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`
        );
      } else {
        const target = next.smooth ? mid(curr, next) : next;
        cmds.push(`L ${target.x.toFixed(2)} ${target.y.toFixed(2)}`);
      }
    }
    cmds.push('Z');
    return cmds.join(' ');
  }

  // Open polyline with optional smooth vertices
  const cmds: string[] = [`M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`];
  for (let i = 1; i < n - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    if (curr.smooth) {
      const endPt = i === n - 2 ? next : mid(curr, next);
      cmds.push(
        `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`
      );
    } else {
      cmds.push(`L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`);
    }
  }
  const last = pts[n - 1];
  cmds.push(`L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`);
  return cmds.join(' ');
}

function perpDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpSimplify(pts: Point[], eps: number): Point[] {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      maxIdx = i;
    }
  }
  if (maxD > eps) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), eps);
    const right = rdpSimplify(pts.slice(maxIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Simplifies raw freehand stroke points (in normalized [-0.5, 0.5] space) into clean editable smooth vertices.
 */
export function simplifyFreehandPoints(
  rawPoints: Point[],
  epsilon = 0.028
): CustomShapeVertex[] {
  if (rawPoints.length < 3) {
    return rawPoints.map((p) => ({
      x: Number(p.x.toFixed(3)),
      y: Number(p.y.toFixed(3)),
      smooth: true,
    }));
  }
  const simplified = rdpSimplify(rawPoints, epsilon);
  // Drop closing tail vertex if very close to start point
  const out = [...simplified];
  if (
    out.length > 3 &&
    Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 0.08
  ) {
    out.pop();
  }
  return out.map((p) => ({
    x: Number(Math.max(-0.48, Math.min(0.48, p.x)).toFixed(3)),
    y: Number(Math.max(-0.48, Math.min(0.48, p.y)).toFixed(3)),
    smooth: true,
  }));
}

/**
 * Centers and scales vertices cleanly into [-0.44, 0.44] while preserving aspect ratio.
 */
export function normalizeVerticesToBounds(
  vertices: CustomShapeVertex[]
): CustomShapeVertex[] {
  if (vertices.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(0.05, maxX - minX, maxY - minY);
  const scale = 0.88 / span;
  return vertices.map((v) => ({
    ...v,
    x: Number(((v.x - cx) * scale).toFixed(3)),
    y: Number(((v.y - cy) * scale).toFixed(3)),
  }));
}

export function flipVertices(
  vertices: CustomShapeVertex[],
  axis: 'x' | 'y'
): CustomShapeVertex[] {
  return vertices.map((v) => ({
    ...v,
    x: axis === 'x' ? Number((-v.x).toFixed(3)) : v.x,
    y: axis === 'y' ? Number((-v.y).toFixed(3)) : v.y,
  }));
}

/**
 * Scales an arbitrary centered SVG path `d` string by `(sx, sy)` so raw/imported custom shapes resize cleanly.
 */
export function scaleCenteredSvgPath(pathD: string, sx: number, sy: number): string {
  if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) return pathD;
  const tokens = pathD.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
  if (!tokens) return pathD;

  const out: string[] = [];
  let cmd = '';
  let argIdx = 0;

  for (const tok of tokens) {
    if (/^[A-Za-z]$/.test(tok)) {
      cmd = tok;
      argIdx = 0;
      out.push(tok);
      continue;
    }
    const num = Number(tok);
    if (!Number.isFinite(num)) {
      out.push(tok);
      continue;
    }
    const upper = cmd.toUpperCase();
    let scaled = num;
    if (upper === 'H') {
      scaled = num * sx;
    } else if (upper === 'V') {
      scaled = num * sy;
    } else if (upper === 'A') {
      const mod = argIdx % 7;
      if (mod === 0 || mod === 5) scaled = num * sx;
      else if (mod === 1 || mod === 6) scaled = num * sy;
      else scaled = num; // rotation, large-arc-flag, sweep-flag
    } else {
      scaled = argIdx % 2 === 0 ? num * sx : num * sy;
    }
    out.push(Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(2));
    argIdx++;
  }
  return out.join(' ');
}

export function inferPortDirection(nx: number, ny: number): PortDirection {
  const dN = ny;
  const dS = 1 - ny;
  const dW = nx;
  const dE = 1 - nx;
  const min = Math.min(dN, dS, dW, dE);
  if (min > 0.25) return 'any';
  if (min === dN) return 'N';
  if (min === dS) return 'S';
  if (min === dW) return 'W';
  return 'E';
}

/**
 * Builds the outline SVG path for a `CustomShapeRecord` or `CustomShapeFallbackData` at any `(w, h)`.
 */
export function buildCustomShapeOutline(
  source: Pick<CustomShapeFallbackData, 'pathD' | 'pathBoxW' | 'pathBoxH' | 'vertices' | 'closed'>,
  w: number,
  h: number
): string {
  if (source.vertices && source.vertices.length >= 2) {
    return buildSvgPathFromVertices(source.vertices, w, h, source.closed !== false);
  }
  const boxW = Math.max(1, source.pathBoxW ?? 120);
  const boxH = Math.max(1, source.pathBoxH ?? 96);
  return scaleCenteredSvgPath(source.pathD, w / boxW, h / boxH);
}

// ==================== GLOBAL APP STORAGE (localStorage) ====================

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

export function loadGlobalCustomShapes(): CustomShapeRecord[] {
  const st = safeStorage();
  if (!st) return [];
  try {
    const raw = st.getItem(GLOBAL_CUSTOM_SHAPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomShapeRecord =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as CustomShapeRecord).id === 'string' &&
            typeof (item as CustomShapeRecord).pathD === 'string'
        )
    );
  } catch {
    return [];
  }
}

export function saveGlobalCustomShapes(records: CustomShapeRecord[]): void {
  const st = safeStorage();
  if (!st) return;
  try {
    st.setItem(GLOBAL_CUSTOM_SHAPES_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertGlobalCustomShape(record: CustomShapeRecord): CustomShapeRecord[] {
  const normalized: CustomShapeRecord = {
    ...structuredClone(record),
    scope: 'app',
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
  const current = loadGlobalCustomShapes();
  const idx = current.findIndex((r) => r.id === normalized.id);
  const next =
    idx >= 0
      ? current.map((r, i) => (i === idx ? normalized : r))
      : [...current, normalized];
  saveGlobalCustomShapes(next);
  return next;
}

export function deleteGlobalCustomShape(shapeId: string): CustomShapeRecord[] {
  const next = loadGlobalCustomShapes().filter((r) => r.id !== shapeId);
  saveGlobalCustomShapes(next);
  return next;
}

// ==================== PROJECT DOCUMENT COMMANDS (1-STEP UNDO/REDO) ====================

export function createUpsertProjectCustomShapeCommand(
  record: CustomShapeRecord
): DocumentCommand {
  const normalized: CustomShapeRecord = {
    ...structuredClone(record),
    scope: 'project',
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
  return {
    type: 'customShape.project.upsert',
    label: `Save custom shape "${normalized.name}"`,
    apply(draft) {
      if (!draft.customShapes) draft.customShapes = [];
      const idx = draft.customShapes.findIndex((s) => s.id === normalized.id);
      if (idx >= 0) draft.customShapes[idx] = normalized;
      else draft.customShapes.push(normalized);
    },
  };
}

export function createDeleteProjectCustomShapeCommand(
  shapeId: string
): DocumentCommand {
  return {
    type: 'customShape.project.delete',
    label: `Delete custom shape`,
    apply(draft) {
      if (!draft.customShapes) return;
      draft.customShapes = draft.customShapes.filter((s) => s.id !== shapeId);
    },
  };
}

export function createCustomShapeSlug(name: string, fallbackPrefix = 'custom'): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${fallbackPrefix}-${base || Date.now().toString(36)}`;
}

export function createDefaultCustomPorts(): Port[] {
  return [
    { id: 'p-n', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
    { id: 'p-e', nx: 1, ny: 0.5, direction: 'E', maxConnections: null },
    { id: 'p-s', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
    { id: 'p-w', nx: 0, ny: 0.5, direction: 'W', maxConnections: null },
  ];
}
