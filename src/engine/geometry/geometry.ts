import type { Point, Rect, ShapeNode } from '@/core/model/types';

export type ResizeHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type TransformHandleId = ResizeHandleId | 'rotate' | 'radius';

export interface ViewportTransform {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8.0;
export const MIN_SHAPE_SIZE = 12;
export const ROTATE_HANDLE_OFFSET = 26;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

export function screenToWorld(p: Point, vp: ViewportTransform): Point {
  return {
    x: (p.x - vp.offsetX) / vp.zoom,
    y: (p.y - vp.offsetY) / vp.zoom,
  };
}

export function worldToScreen(p: Point, vp: ViewportTransform): Point {
  return {
    x: p.x * vp.zoom + vp.offsetX,
    y: p.y * vp.zoom + vp.offsetY,
  };
}

export function zoomViewportAtPoint(
  vp: ViewportTransform,
  screenPoint: Point,
  nextZoomRaw: number
): ViewportTransform {
  const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
  const world = screenToWorld(screenPoint, vp);
  return {
    zoom: nextZoom,
    offsetX: screenPoint.x - world.x * nextZoom,
    offsetY: screenPoint.y - world.y * nextZoom,
  };
}

export function fitRectToViewport(
  target: Rect,
  canvasWidth: number,
  canvasHeight: number,
  padding = 48
): ViewportTransform {
  const availW = Math.max(1, canvasWidth - padding * 2);
  const availH = Math.max(1, canvasHeight - padding * 2);
  const zoom = clamp(
    Math.min(availW / Math.max(1, target.w), availH / Math.max(1, target.h)),
    MIN_ZOOM,
    2
  );
  const offsetX = (canvasWidth - target.w * zoom) / 2 - target.x * zoom;
  const offsetY = (canvasHeight - target.h * zoom) / 2 - target.y * zoom;
  return { zoom, offsetX, offsetY };
}

export function rotatePointAround(p: Point, center: Point, angleDeg: number): Point {
  if (angleDeg === 0) return { x: p.x, y: p.y };
  const rad = degToRad(angleDeg);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function getShapeCenter(shape: Pick<ShapeNode, 'x' | 'y' | 'w' | 'h'>): Point {
  return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
}

/**
 * Axis-aligned bounding box enclosing a potentially rotated shape.
 */
export function getShapeAABB(shape: Pick<ShapeNode, 'x' | 'y' | 'w' | 'h' | 'rotation'>): Rect {
  if (!shape.rotation || shape.rotation % 360 === 0) {
    return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  }
  const center = getShapeCenter(shape);
  const corners: Point[] = [
    rotatePointAround({ x: shape.x, y: shape.y }, center, shape.rotation),
    rotatePointAround({ x: shape.x + shape.w, y: shape.y }, center, shape.rotation),
    rotatePointAround({ x: shape.x + shape.w, y: shape.y + shape.h }, center, shape.rotation),
    rotatePointAround({ x: shape.x, y: shape.y + shape.h }, center, shape.rotation),
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.w < b.x ||
    b.x + b.w < a.x ||
    a.y + a.h < b.y ||
    b.y + b.h < a.y
  );
}

export function rectContainsPoint(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function mergeRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Accurate hit-test against rotated rectangle, ellipse, or diamond shapes.
 */
export function hitTestShape(worldPoint: Point, shape: ShapeNode, tolerance = 0): boolean {
  const center = getShapeCenter(shape);
  const local = rotatePointAround(worldPoint, center, -shape.rotation);

  const rx = shape.w / 2 + tolerance;
  const ry = shape.h / 2 + tolerance;
  const dx = local.x - center.x;
  const dy = local.y - center.y;

  if (shape.shapeType === 'ellipse') {
    if (rx <= 0 || ry <= 0) return false;
    return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1;
  }

  if (shape.shapeType === 'decision' || shape.shapeType === 'diamond') {
    if (rx <= 0 || ry <= 0) return false;
    return Math.abs(dx) / rx + Math.abs(dy) / ry <= 1;
  }

  return Math.abs(dx) <= rx && Math.abs(dy) <= ry;
}

export interface HandlePosition {
  id: TransformHandleId;
  point: Point;
}

/**
 * Returns world positions of the 8 resize handles, rotation handle, and optional corner radius handle.
 */
export function getShapeTransformHandles(
  shape: ShapeNode,
  zoom: number,
  includeRadiusHandle = true
): HandlePosition[] {
  const { x, y, w, h, rotation } = shape;
  const center = getShapeCenter(shape);
  const rotateOffsetWorld = ROTATE_HANDLE_OFFSET / Math.max(zoom, 0.2);

  const localHandles: HandlePosition[] = [
    { id: 'nw', point: { x, y } },
    { id: 'n', point: { x: x + w / 2, y } },
    { id: 'ne', point: { x: x + w, y } },
    { id: 'e', point: { x: x + w, y: y + h / 2 } },
    { id: 'se', point: { x: x + w, y: y + h } },
    { id: 's', point: { x: x + w / 2, y: y + h } },
    { id: 'sw', point: { x, y: y + h } },
    { id: 'w', point: { x, y: y + h / 2 } },
    { id: 'rotate', point: { x: x + w / 2, y: y - rotateOffsetWorld } },
  ];

  if (
    includeRadiusHandle &&
    shape.shapeType !== 'ellipse' &&
    shape.shapeType !== 'decision' &&
    shape.shapeType !== 'diamond' &&
    w >= 36 &&
    h >= 36
  ) {
    const r = clamp(shape.style.cornerRadius ?? 0, 0, Math.min(w, h) / 2);
    const inset = clamp(Math.max(10 / Math.max(zoom, 0.5), r), 8, Math.min(w, h) / 2 - 4);
    localHandles.push({
      id: 'radius',
      point: { x: x + inset, y: y + inset },
    });
  }

  if (rotation === 0) return localHandles;
  return localHandles.map((handle) => ({
    id: handle.id,
    point: rotatePointAround(handle.point, center, rotation),
  }));
}

export function hitTestTransformHandles(
  worldPoint: Point,
  handles: HandlePosition[],
  zoom: number,
  hitRadiusPx = 7
): TransformHandleId | null {
  const hitRadiusWorld = hitRadiusPx / Math.max(zoom, 0.1);
  const r2 = hitRadiusWorld * hitRadiusWorld;
  for (const h of handles) {
    const dx = worldPoint.x - h.point.x;
    const dy = worldPoint.y - h.point.y;
    if (dx * dx + dy * dy <= r2) {
      return h.id;
    }
  }
  return null;
}

export type OuterCornerId = 'nw' | 'ne' | 'se' | 'sw';

/**
 * Computes the tight Oriented Bounding Box (OBB) wrapping `shapes` at a given `rotationDeg`.
 * The returned rect's center `(x + w/2, y + h/2)` is in world space; rotating the rect around
 * its center by `rotationDeg` aligns tightly with all rotated children.
 */
export function computeOrientedBounds(
  shapes: ShapeNode[],
  rotationDeg = 0
): Rect | null {
  if (shapes.length === 0) return null;
  const norm = normalizeAngle(rotationDeg);
  if (norm === 0) {
    return mergeRects(shapes.map((s) => getShapeAABB(s)));
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const origin: Point = { x: 0, y: 0 };

  for (const s of shapes) {
    const center = getShapeCenter(s);
    const rawCorners: Point[] = [
      { x: s.x, y: s.y },
      { x: s.x + s.w, y: s.y },
      { x: s.x + s.w, y: s.y + s.h },
      { x: s.x, y: s.y + s.h },
    ];
    for (const c of rawCorners) {
      const worldPt = s.rotation ? rotatePointAround(c, center, s.rotation) : c;
      const localPt = rotatePointAround(worldPt, origin, -norm);
      if (localPt.x < minX) minX = localPt.x;
      if (localPt.y < minY) minY = localPt.y;
      if (localPt.x > maxX) maxX = localPt.x;
      if (localPt.y > maxY) maxY = localPt.y;
    }
  }

  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const worldCenter = rotatePointAround(
    { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    origin,
    norm
  );
  return {
    x: worldCenter.x - w / 2,
    y: worldCenter.y - h / 2,
    w,
    h,
  };
}

/**
 * Returns the top rotate handle position for a bounding rect (optionally rotated around its center).
 */
export function getRectRotateHandle(rect: Rect, zoom: number, rotationDeg = 0): Point {
  const offsetWorld = ROTATE_HANDLE_OFFSET / Math.max(zoom, 0.2);
  const pt: Point = { x: rect.x + rect.w / 2, y: rect.y - offsetWorld };
  if (!rotationDeg) return pt;
  const center: Point = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  return rotatePointAround(pt, center, rotationDeg);
}

/**
 * Figma-style outer corner rotation hit-test:
 * Returns `'nw' | 'ne' | 'se' | 'sw'` when pointer sits OUTSIDE the rect within the outer halo
 * (`innerRadiusPx < dist <= outerRadiusPx`) of a corner, never stealing inner resize handles.
 */
export function hitTestOuterCornerRotateZone(
  worldPoint: Point,
  rect: Rect,
  zoom: number,
  rotationDeg = 0,
  innerRadiusPx = 9,
  outerRadiusPx = 28
): OuterCornerId | null {
  const center: Point = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  const local =
    rotationDeg !== 0
      ? rotatePointAround(worldPoint, center, -rotationDeg)
      : worldPoint;

  // Must lie strictly outside the bounding box so inside-box drags always move/resize cleanly
  const isInside =
    local.x >= rect.x &&
    local.x <= rect.x + rect.w &&
    local.y >= rect.y &&
    local.y <= rect.y + rect.h;
  if (isInside) return null;

  const safeZoom = Math.max(zoom, 0.15);
  const innerWorld = innerRadiusPx / safeZoom;
  const outerWorld = outerRadiusPx / safeZoom;

  const corners: Array<{ id: OuterCornerId; x: number; y: number }> = [
    { id: 'nw', x: rect.x, y: rect.y },
    { id: 'ne', x: rect.x + rect.w, y: rect.y },
    { id: 'se', x: rect.x + rect.w, y: rect.y + rect.h },
    { id: 'sw', x: rect.x, y: rect.y + rect.h },
  ];

  let best: OuterCornerId | null = null;
  let bestDist = Infinity;
  for (const c of corners) {
    const d = Math.hypot(local.x - c.x, local.y - c.y);
    if (d > innerWorld && d <= outerWorld && d < bestDist) {
      bestDist = d;
      best = c.id;
    }
  }
  return best;
}

/**
 * Computes resized rect in shape's local coordinate space, preserving aspect ratio if requested.
 */
export function computeResizedRect(
  initial: Rect,
  handle: ResizeHandleId,
  localDelta: Point,
  preserveAspect: boolean
): Rect {
  let left = initial.x;
  let right = initial.x + initial.w;
  let top = initial.y;
  let bottom = initial.y + initial.h;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  if (hasW) left = Math.min(right - MIN_SHAPE_SIZE, initial.x + localDelta.x);
  if (hasE) right = Math.max(left + MIN_SHAPE_SIZE, initial.x + initial.w + localDelta.x);
  if (hasN) top = Math.min(bottom - MIN_SHAPE_SIZE, initial.y + localDelta.y);
  if (hasS) bottom = Math.max(top + MIN_SHAPE_SIZE, initial.y + initial.h + localDelta.y);

  let w = right - left;
  let h = bottom - top;

  if (preserveAspect && initial.h > 0 && initial.w > 0) {
    const ratio = initial.w / initial.h;
    if ((hasW || hasE) && (hasN || hasS)) {
      const targetH = w / ratio;
      if (targetH >= MIN_SHAPE_SIZE) {
        h = targetH;
        if (hasN) top = bottom - h;
        else bottom = top + h;
      }
    } else if (hasW || hasE) {
      h = Math.max(MIN_SHAPE_SIZE, w / ratio);
      const cy = initial.y + initial.h / 2;
      top = cy - h / 2;
    } else if (hasN || hasS) {
      w = Math.max(MIN_SHAPE_SIZE, h * ratio);
      const cx = initial.x + initial.w / 2;
      left = cx - w / 2;
    }
  }

  return { x: left, y: top, w, h };
}

export function getRectResizeHandles(rect: Rect, rotationDeg = 0): HandlePosition[] {
  const { x, y, w, h } = rect;
  const local: HandlePosition[] = [
    { id: 'nw', point: { x, y } },
    { id: 'n', point: { x: x + w / 2, y } },
    { id: 'ne', point: { x: x + w, y } },
    { id: 'e', point: { x: x + w, y: y + h / 2 } },
    { id: 'se', point: { x: x + w, y: y + h } },
    { id: 's', point: { x: x + w / 2, y: y + h } },
    { id: 'sw', point: { x, y: y + h } },
    { id: 'w', point: { x, y: y + h / 2 } },
  ];
  if (!rotationDeg) return local;
  const center: Point = { x: x + w / 2, y: y + h / 2 };
  return local.map((item) => ({
    id: item.id,
    point: rotatePointAround(item.point, center, rotationDeg),
  }));
}

export function snapValue(value: number, gridSize: number, enabled: boolean): number {
  if (!enabled || gridSize <= 0) return value;
  return Math.round(value / gridSize) * gridSize;
}
