import type {
  CustomShapeElement,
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
  elements?: CustomShapeElement[];
}

export interface CustomShapeSubLayerIR {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: 'solid' | 'dashed' | 'dotted';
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
 * Builds an SVG path `d` string for a single normalized `CustomShapeElement` scaled to `(w, h)`.
 */
export function buildElementSvgPath(
  el: CustomShapeElement,
  w: number,
  h: number
): string {
  if (el.kind === 'ellipse') {
    const cx = (el.cx ?? 0) * w;
    const cy = (el.cy ?? 0) * h;
    const rx = Math.max(1, (el.rx ?? 0.25) * w);
    const ry = Math.max(1, (el.ry ?? 0.25) * h);
    return `M ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} Z`;
  }
  const verts = el.vertices ?? [];
  if (verts.length === 0) return '';
  const isClosed = el.kind === 'line' ? false : el.closed !== false;
  return buildSvgPathFromVertices(verts, w, h, isClosed);
}

/**
 * Emits per-element styled SVG sub-layers for multi-element custom shapes (Phase 20).
 */
export function buildCustomShapeSubLayers(
  source: Pick<CustomShapeFallbackData, 'elements'>,
  w: number,
  h: number
): CustomShapeSubLayerIR[] | undefined {
  if (!source.elements || source.elements.length === 0) return undefined;
  const layers: CustomShapeSubLayerIR[] = [];
  for (const el of source.elements) {
    const d = buildElementSvgPath(el, w, h);
    if (!d) continue;
    const closed = el.kind === 'ellipse' ? true : el.kind === 'line' ? false : el.closed !== false;
    layers.push({
      d,
      fill: el.kind === 'line' ? 'none' : (el.fill ?? (closed ? 'inherit' : 'none')),
      stroke: el.stroke ?? 'inherit',
      strokeWidth: el.strokeWidth,
      strokeDash: el.strokeDash ?? 'solid',
      closed,
    });
  }
  return layers.length > 0 ? layers : undefined;
}

export type StudioDrawShapeKind =
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'arrow-right'
  | 'line';

const DRAW_KIND_LABELS: Record<StudioDrawShapeKind, string> = {
  rect: 'Persegi',
  ellipse: 'Lingkaran',
  triangle: 'Segitiga',
  diamond: 'Diamond',
  star: 'Bintang',
  'arrow-right': 'Panah',
  line: 'Garis',
};

/**
 * Builds a `CustomShapeElement` fitted precisely to the user's drag-to-draw gesture
 * (`startNorm` -> `endNorm` in normalized `[-0.48..0.48]` coordinates).
 * Holding `shiftKey` constrains shapes to 1:1 visual proportions (or 15° angles for lines).
 */
export function createElementFromDragBounds(
  kind: StudioDrawShapeKind,
  startNorm: Point,
  endNorm: Point,
  id: string,
  shiftKey = false,
  boxAspect = 1.2
): CustomShapeElement {
  const clampNorm = (v: number) => Number(Math.max(-0.48, Math.min(0.48, v)).toFixed(3));

  if (kind === 'line') {
    let ex = endNorm.x;
    let ey = endNorm.y;
    const dist = Math.hypot(ex - startNorm.x, ey - startNorm.y);
    if (dist < 0.03) {
      ex = clampNorm(startNorm.x + 0.34);
      ey = startNorm.y;
    } else if (shiftKey) {
      const vx = (ex - startNorm.x) * boxAspect;
      const vy = ey - startNorm.y;
      const vLen = Math.hypot(vx, vy);
      const step = Math.PI / 12; // 15 deg
      const snapped = Math.round(Math.atan2(vy, vx) / step) * step;
      ex = clampNorm(startNorm.x + (Math.cos(snapped) * vLen) / boxAspect);
      ey = clampNorm(startNorm.y + Math.sin(snapped) * vLen);
    }
    return {
      id,
      kind: 'line',
      label: DRAW_KIND_LABELS.line,
      vertices: [
        { x: clampNorm(startNorm.x), y: clampNorm(startNorm.y) },
        { x: clampNorm(ex), y: clampNorm(ey) },
      ],
      closed: false,
      fill: 'none',
      stroke: 'inherit',
      strokeDash: 'solid',
    };
  }

  let x1 = startNorm.x;
  let y1 = startNorm.y;
  let x2 = endNorm.x;
  let y2 = endNorm.y;

  const rawW = Math.abs(x2 - x1);
  const rawH = Math.abs(y2 - y1);

  if (rawW < 0.03 && rawH < 0.03) {
    // Gentle click-to-drop fallback centered at cursor
    const halfW = 0.2;
    const halfH = 0.2;
    x1 = clampNorm(startNorm.x - halfW);
    x2 = clampNorm(startNorm.x + halfW);
    y1 = clampNorm(startNorm.y - halfH);
    y2 = clampNorm(startNorm.y + halfH);
  } else if (shiftKey) {
    const signX = x2 >= x1 ? 1 : -1;
    const signY = y2 >= y1 ? 1 : -1;
    const visualSide = Math.max(rawW * boxAspect, rawH);
    x2 = clampNorm(x1 + (signX * visualSide) / boxAspect);
    y2 = clampNorm(y1 + signY * visualSide);
  }

  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const bw = Math.max(0.06, maxX - minX);
  const bh = Math.max(0.06, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  if (kind === 'ellipse') {
    return {
      id,
      kind: 'ellipse',
      label: DRAW_KIND_LABELS.ellipse,
      cx: clampNorm(cx),
      cy: clampNorm(cy),
      rx: Number(Math.max(0.03, bw / 2).toFixed(3)),
      ry: Number(Math.max(0.03, bh / 2).toFixed(3)),
      closed: true,
      fill: 'inherit',
      stroke: 'inherit',
      strokeDash: 'solid',
    };
  }

  const preset =
    VERTEX_STARTER_PRESETS.find((p) => p.id === kind) ?? VERTEX_STARTER_PRESETS[0];
  let pMinX = Infinity;
  let pMaxX = -Infinity;
  let pMinY = Infinity;
  let pMaxY = -Infinity;
  for (const v of preset.vertices) {
    if (v.x < pMinX) pMinX = v.x;
    if (v.x > pMaxX) pMaxX = v.x;
    if (v.y < pMinY) pMinY = v.y;
    if (v.y > pMaxY) pMaxY = v.y;
  }
  const pW = Math.max(0.01, pMaxX - pMinX);
  const pH = Math.max(0.01, pMaxY - pMinY);

  return {
    id,
    kind: 'polygon',
    label: DRAW_KIND_LABELS[kind] ?? preset.name,
    vertices: preset.vertices.map((v) => ({
      ...v,
      x: clampNorm(minX + ((v.x - pMinX) / pW) * bw),
      y: clampNorm(minY + ((v.y - pMinY) / pH) * bh),
    })),
    closed: preset.closed,
    fill: 'inherit',
    stroke: 'inherit',
    strokeDash: 'solid',
  };
}

/**
 * Creates a normalized `CustomShapeElement` from a starter preset or line/ellipse primitive.
 */
export function createElementFromPreset(
  presetId: string,
  id: string,
  scale = 1,
  offsetX = 0,
  offsetY = 0
): CustomShapeElement {
  const clampNorm = (v: number) => Number(Math.max(-0.48, Math.min(0.48, v)).toFixed(3));

  if (presetId === 'ellipse') {
    const r = Number((0.28 * scale).toFixed(3));
    return {
      id,
      kind: 'ellipse',
      label: 'Lingkaran',
      cx: clampNorm(offsetX),
      cy: clampNorm(offsetY),
      rx: r,
      ry: r,
      closed: true,
      fill: 'inherit',
      stroke: 'inherit',
      strokeDash: 'solid',
    };
  }

  if (presetId === 'line' || presetId === 'line-h') {
    return {
      id,
      kind: 'line',
      label: 'Garis',
      vertices: [
        { x: clampNorm(-0.4 * scale + offsetX), y: clampNorm(offsetY) },
        { x: clampNorm(0.4 * scale + offsetX), y: clampNorm(offsetY) },
      ],
      closed: false,
      fill: 'none',
      stroke: 'inherit',
      strokeDash: 'solid',
    };
  }

  const preset =
    VERTEX_STARTER_PRESETS.find((p) => p.id === presetId) ?? VERTEX_STARTER_PRESETS[0];
  return {
    id,
    kind: 'polygon',
    label: preset.name,
    vertices: preset.vertices.map((v) => ({
      ...v,
      x: clampNorm(v.x * scale + offsetX),
      y: clampNorm(v.y * scale + offsetY),
    })),
    closed: preset.closed,
    fill: 'inherit',
    stroke: 'inherit',
    strokeDash: 'solid',
  };
}

export function translateCustomElement(
  el: CustomShapeElement,
  dx: number,
  dy: number
): CustomShapeElement {
  const clampNorm = (v: number) => Number(Math.max(-0.48, Math.min(0.48, v)).toFixed(3));
  if (el.kind === 'ellipse') {
    return {
      ...el,
      cx: clampNorm((el.cx ?? 0) + dx),
      cy: clampNorm((el.cy ?? 0) + dy),
    };
  }
  return {
    ...el,
    vertices: (el.vertices ?? []).map((v) => ({
      ...v,
      x: clampNorm(v.x + dx),
      y: clampNorm(v.y + dy),
    })),
  };
}

export function flipCustomElements(
  elements: CustomShapeElement[],
  axis: 'x' | 'y'
): CustomShapeElement[] {
  return elements.map((el) => {
    if (el.kind === 'ellipse') {
      return {
        ...el,
        cx: axis === 'x' ? Number((-(el.cx ?? 0)).toFixed(3)) : el.cx,
        cy: axis === 'y' ? Number((-(el.cy ?? 0)).toFixed(3)) : el.cy,
      };
    }
    return {
      ...el,
      vertices: flipVertices(el.vertices ?? [], axis),
    };
  });
}

export function normalizeCustomElementsToBounds(
  elements: CustomShapeElement[]
): CustomShapeElement[] {
  if (elements.length === 0) return elements;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    if (el.kind === 'ellipse') {
      const cx = el.cx ?? 0;
      const cy = el.cy ?? 0;
      const rx = el.rx ?? 0.2;
      const ry = el.ry ?? 0.2;
      minX = Math.min(minX, cx - rx);
      maxX = Math.max(maxX, cx + rx);
      minY = Math.min(minY, cy - ry);
      maxY = Math.max(maxY, cy + ry);
    } else {
      for (const v of el.vertices ?? []) {
        minX = Math.min(minX, v.x);
        maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
      }
    }
  }
  if (!Number.isFinite(minX)) return elements;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(0.05, maxX - minX, maxY - minY);
  const scale = 0.88 / span;

  return elements.map((el) => {
    if (el.kind === 'ellipse') {
      return {
        ...el,
        cx: Number((((el.cx ?? 0) - cx) * scale).toFixed(3)),
        cy: Number((((el.cy ?? 0) - cy) * scale).toFixed(3)),
        rx: Number(Math.max(0.03, (el.rx ?? 0.2) * scale).toFixed(3)),
        ry: Number(Math.max(0.03, (el.ry ?? 0.2) * scale).toFixed(3)),
      };
    }
    return {
      ...el,
      vertices: (el.vertices ?? []).map((v) => ({
        ...v,
        x: Number(((v.x - cx) * scale).toFixed(3)),
        y: Number(((v.y - cy) * scale).toFixed(3)),
      })),
    };
  });
}

/**
 * Builds the outline SVG path for a `CustomShapeRecord` or `CustomShapeFallbackData` at any `(w, h)`.
 */
export function buildCustomShapeOutline(
  source: Pick<
    CustomShapeFallbackData,
    'pathD' | 'pathBoxW' | 'pathBoxH' | 'vertices' | 'closed' | 'elements'
  >,
  w: number,
  h: number
): string {
  if (source.elements && source.elements.length > 0) {
    const parts = source.elements
      .map((el) => buildElementSvgPath(el, w, h))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }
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

/**
 * Generates a guaranteed unique custom shape ID against all existing Project + Global IDs
 * so creating a new shape with a matching name (e.g. default "Shape Baru") never overwrites a prior shape.
 */
export function createUniqueCustomShapeId(
  name: string,
  existingIds: Iterable<string>,
  fallbackPrefix = 'custom'
): string {
  const used = new Set(existingIds);
  const base = createCustomShapeSlug(name, fallbackPrefix);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

export function createDefaultCustomPorts(): Port[] {
  return [
    { id: 'p-n', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
    { id: 'p-e', nx: 1, ny: 0.5, direction: 'E', maxConnections: null },
    { id: 'p-s', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
    { id: 'p-w', nx: 0, ny: 0.5, direction: 'W', maxConnections: null },
  ];
}
