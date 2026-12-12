import type {
  ConnectorEndpoint,
  ConnectorNode,
  FlowForgeDocument,
  Point,
  ShapeNode,
} from '@/core/model/types';
import { routeFastElbow } from '@/engine/router/orthogonalRouter';

export interface ViewportState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface RenderTelemetry {
  frameTimeMs: number;
  visibleShapes: number;
  visibleConnectors: number;
  totalShapes: number;
  totalConnectors: number;
}

function resolveEndpoint(
  endpoint: ConnectorEndpoint,
  shapeMap: Map<string, ShapeNode>
): Point | null {
  if (endpoint.kind === 'free') return endpoint.point;
  const shape = shapeMap.get(endpoint.shapeId);
  if (!shape) return null;
  if (endpoint.kind === 'floating') {
    return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
  }
  const port = shape.ports.find((p) => p.id === endpoint.portId);
  if (!port) {
    return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
  }
  return {
    x: shape.x + shape.w * port.nx,
    y: shape.y + shape.h * port.ny,
  };
}

export function renderDocumentToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  doc: FlowForgeDocument,
  viewport: ViewportState,
  isDarkUi: boolean,
  routedWaypoints?: Map<string, Point[]>
): RenderTelemetry {
  const t0 = performance.now();
  const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Canvas background
  ctx.fillStyle = isDarkUi ? '#101216' : '#EEF0F4';
  ctx.fillRect(0, 0, width, height);

  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.zoom, viewport.zoom);

  // World viewport bounds for culling
  const viewMinX = -viewport.offsetX / viewport.zoom;
  const viewMinY = -viewport.offsetY / viewport.zoom;
  const viewMaxX = (width - viewport.offsetX) / viewport.zoom;
  const viewMaxY = (height - viewport.offsetY) / viewport.zoom;

  // Optional page background & dot grid
  if (page) {
    if (page.size.showBounds) {
      ctx.fillStyle = doc.theme.pageBackground || '#FFFFFF';
      ctx.fillRect(0, 0, page.size.width, page.size.height);
      ctx.strokeStyle = isDarkUi ? '#2B2F36' : '#D5DAE2';
      ctx.lineWidth = 1 / viewport.zoom;
      ctx.strokeRect(0, 0, page.size.width, page.size.height);
    }

    if (page.grid.visible && viewport.zoom >= 0.35) {
      const step = page.grid.size;
      const startX = Math.floor(viewMinX / step) * step;
      const startY = Math.floor(viewMinY / step) * step;
      ctx.fillStyle = isDarkUi ? 'rgba(154,161,174,0.22)' : 'rgba(100,116,139,0.25)';
      const dotSize = Math.max(1, 1.5 / viewport.zoom);
      for (let gx = startX; gx <= viewMaxX; gx += step) {
        for (let gy = startY; gy <= viewMaxY; gy += step) {
          ctx.fillRect(gx, gy, dotSize, dotSize);
        }
      }
    }
  }

  const shapes: ShapeNode[] = [];
  const connectors: ConnectorNode[] = [];
  const shapeMap = new Map<string, ShapeNode>();

  if (page) {
    for (const layer of page.layers) {
      if (!layer.visible) continue;
      for (const node of layer.nodes) {
        if (node.hidden) continue;
        if (node.kind === 'shape') {
          shapes.push(node);
          shapeMap.set(node.id, node);
        } else if (node.kind === 'connector') {
          connectors.push(node);
        }
      }
    }
  }

  // Draw culled connectors first
  let visibleConnectors = 0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < connectors.length; i++) {
    const conn = connectors[i];
    const start = resolveEndpoint(conn.from, shapeMap);
    const end = resolveEndpoint(conn.to, shapeMap);
    if (!start || !end) continue;

    const cMinX = Math.min(start.x, end.x) - 20;
    const cMaxX = Math.max(start.x, end.x) + 20;
    const cMinY = Math.min(start.y, end.y) - 20;
    const cMaxY = Math.max(start.y, end.y) + 20;
    if (cMaxX < viewMinX || cMinX > viewMaxX || cMaxY < viewMinY || cMinY > viewMaxY) {
      continue;
    }

    visibleConnectors++;
    const pts =
      routedWaypoints?.get(conn.id) ??
      (conn.waypoints.length > 0 ? [start, ...conn.waypoints, end] : routeFastElbow(start, end));

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let p = 1; p < pts.length; p++) {
      ctx.lineTo(pts[p].x, pts[p].y);
    }
    ctx.strokeStyle = conn.style.stroke ?? '#64748B';
    ctx.lineWidth = conn.style.strokeWidth ?? 1.5;
    ctx.stroke();
  }

  // Draw culled shapes
  let visibleShapes = 0;
  const drawText = viewport.zoom >= 0.45;
  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    if (
      s.x + s.w < viewMinX ||
      s.x > viewMaxX ||
      s.y + s.h < viewMinY ||
      s.y > viewMaxY
    ) {
      continue;
    }
    visibleShapes++;
    const r = Math.min(s.style.cornerRadius ?? 6, s.w / 2, s.h / 2);

    ctx.beginPath();
    if (s.shapeType === 'decision') {
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      ctx.moveTo(cx, s.y);
      ctx.lineTo(s.x + s.w, cy);
      ctx.lineTo(cx, s.y + s.h);
      ctx.lineTo(s.x, cy);
      ctx.closePath();
    } else if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(s.x, s.y, s.w, s.h, r);
    } else {
      ctx.rect(s.x, s.y, s.w, s.h);
    }

    if (s.style.fill && s.style.fillType !== 'none') {
      ctx.fillStyle = s.style.fill;
      ctx.fill();
    }
    ctx.strokeStyle = s.style.stroke ?? '#4F46E5';
    ctx.lineWidth = s.style.strokeWidth ?? 1.5;
    ctx.stroke();

    if (drawText && s.text?.content) {
      ctx.fillStyle = s.text.color ?? '#1B1F27';
      ctx.fillText(s.text.content, s.x + s.w / 2, s.y + s.h / 2, s.w - 12);
    }
  }

  ctx.restore();

  return {
    frameTimeMs: performance.now() - t0,
    visibleShapes,
    visibleConnectors,
    totalShapes: shapes.length,
    totalConnectors: connectors.length,
  };
}
