import type {
  ConnectorNode,
  ContainerNode,
  FlowForgeDocument,
  Point,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import type { FlattenedScene } from '@/core/model/sceneHelpers';
import type { DraftConnectorState } from '@/core/store/useEditorStore';
import {
  computeOrientedBounds,
  degToRad,
  getRectResizeHandles,
  getRectRotateHandle,
  getShapeAABB,
  getShapeCenter,
  getShapeTransformHandles,
  worldToScreen,
  type ViewportTransform,
} from '@/engine/geometry/geometry';
import {
  buildShapePathIR,
  getShapeRegistryRevision,
} from '@/engine/shapes/shapeRegistry';
import {
  getPortWorldPosition,
  getQuickCreateHandles,
} from '@/engine/connectors/portGeometry';
import {
  drawArrowMarker,
  drawPolylineWithJumps,
  getConnectorSegmentMidpoints,
  getPointAtRatio,
  isConnectorDangling,
  resolveConnectorGeometry,
} from '@/engine/connectors/connectorGeometry';
import {
  formatUmlMember,
  getUmlClassData,
  validateUmlRelation,
  type UmlClassData,
} from '@/engine/domains/umlClass';
import { getErdEntityData, type ErdEntityData } from '@/engine/domains/erd';
import {
  computeSequenceActivations,
  isSequenceLifeline,
  LIFELINE_HEAD_HEIGHT,
} from '@/engine/domains/umlSequence';
import {
  getSwimlaneData,
  resolveRenderedSwimlaneSizes,
} from '@/engine/domains/swimlane';
import { layoutWrappedText, normalizeFontFamily } from '@/engine/text/textLayout';
import { deriveGradientEndColor } from '@/engine/styling/stylePresets';
import {
  computeImageDrawRect,
  getReadyShapeImage,
  isImageShape,
  type ImageFitMode,
} from '@/engine/io/assetCache';
import type {
  AlignmentGuideLine,
  SpacingGuideIndicator,
} from '@/engine/guides/smartGuides';

export interface ContentRenderTelemetry {
  frameTimeMs: number;
  visibleShapes: number;
  visibleConnectors: number;
  totalShapes: number;
  totalConnectors: number;
}

export interface OverlayRenderState {
  selectedIds: string[];
  hoveredId: string | null;
  hoveredGroupId?: string | null;
  activeTool: string;
  marquee: Rect | null;
  draftConnector: DraftConnectorState | null;
  activeGuides: AlignmentGuideLine[];
  activeSpacings: SpacingGuideIndicator[];
  dropTargetContainerId?: string | null;
  editingNodeId?: string | null;
  routedWaypoints?: Map<string, Point[]>;
  validateDangling: boolean;
  /** Oriented bounding box preview while actively rotating a Group or Multi-Selection */
  groupRotationPreview?: { bounds: Rect; rotationDeg: number } | null;
}

function drawRoundedPillRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapConnectorLabelLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxLineWidth: number
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      out.push('');
      continue;
    }
    if (ctx.measureText(para).width <= maxLineWidth) {
      out.push(para);
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxLineWidth) {
        current = candidate;
      } else {
        if (current) out.push(current);
        // Break a single ultra-long token without spaces cleanly
        if (ctx.measureText(word).width > maxLineWidth) {
          let chunk = '';
          for (const ch of word) {
            if (chunk && ctx.measureText(chunk + ch).width > maxLineWidth) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) out.push(current);
  }

  return out.length > 0 ? out : [''];
}

function drawConnectorLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSizePx: number,
  withBackground: boolean,
  borderColor?: string,
  bgColor = '#FFFFFF'
): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = `${fontSizePx}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxLineWidth = Math.max(110, fontSizePx * 15);
  const lines = wrapConnectorLabelLines(ctx, text, maxLineWidth);
  const lineH = Math.max(14, fontSizePx * 1.32);
  let maxW = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxW) maxW = w;
  }

  const padX = Math.max(6, fontSizePx * 0.55);
  const padY = Math.max(3, fontSizePx * 0.28);
  const pillW = maxW + padX * 2;
  const pillH = lines.length * lineH + padY * 2;

  if (withBackground) {
    ctx.globalAlpha = 1;
    drawRoundedPillRect(ctx, x - pillW / 2, y - pillH / 2, pillW, pillH, 4);
    ctx.fillStyle = bgColor;
    ctx.fill();
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#1B1F27';
  const startY = y - ((lines.length - 1) * lineH) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, startY + i * lineH + 0.5);
  }
  ctx.restore();
}

function getWorldViewportRect(
  width: number,
  height: number,
  vp: ViewportTransform
): Rect {
  return {
    x: -vp.offsetX / vp.zoom,
    y: -vp.offsetY / vp.zoom,
    w: width / vp.zoom,
    h: height / vp.zoom,
  };
}

/**
 * Layer 1: Canvas background, page bounds, crisp dot/line grid, and persistent ruler guides.
 */
export function renderGridLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  doc: FlowForgeDocument,
  viewport: ViewportTransform,
  isDarkUi: boolean
): void {
  const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const defaultSurround = isDarkUi ? '#101216' : '#EEF0F4';
  const surroundColor = doc.theme.canvasSurroundColor || defaultSurround;
  ctx.fillStyle = page?.size.showBounds
    ? surroundColor
    : doc.theme.canvasSurroundColor || doc.theme.pageBackground || defaultSurround;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.zoom, viewport.zoom);

  const viewRect = getWorldViewportRect(width, height, viewport);

  if (page?.size.showBounds) {
    ctx.fillStyle = doc.theme.pageBackground || '#FFFFFF';
    ctx.fillRect(0, 0, page.size.width, page.size.height);
    ctx.strokeStyle = isDarkUi ? '#2B2F36' : '#D5DAE2';
    ctx.lineWidth = 1 / viewport.zoom;
    ctx.strokeRect(0, 0, page.size.width, page.size.height);
  }

  if (page?.grid.visible) {
    let step = page.grid.size;
    while (step * viewport.zoom < 10) {
      step *= 2;
    }

    const startX = Math.floor(viewRect.x / step) * step;
    const endX = viewRect.x + viewRect.w;
    const startY = Math.floor(viewRect.y / step) * step;
    const endY = viewRect.y + viewRect.h;

    if (page.grid.type === 'line') {
      ctx.beginPath();
      for (let gx = startX; gx <= endX; gx += step) {
        ctx.moveTo(gx, viewRect.y);
        ctx.lineTo(gx, endY);
      }
      for (let gy = startY; gy <= endY; gy += step) {
        ctx.moveTo(viewRect.x, gy);
        ctx.lineTo(endX, gy);
      }
      ctx.strokeStyle =
        page.grid.color ||
        (isDarkUi ? 'rgba(154,161,174,0.12)' : 'rgba(100,116,139,0.16)');
      ctx.lineWidth = 1 / viewport.zoom;
      ctx.stroke();
    } else {
      ctx.fillStyle =
        page.grid.color ||
        (isDarkUi ? 'rgba(154,161,174,0.24)' : 'rgba(100,116,139,0.28)');
      const dotSize = Math.max(1 / viewport.zoom, 1.4 / viewport.zoom);
      for (let gx = startX; gx <= endX; gx += step) {
        for (let gy = startY; gy <= endY; gy += step) {
          ctx.fillRect(gx - dotSize / 2, gy - dotSize / 2, dotSize, dotSize);
        }
      }
    }
  }

  // Persistent ruler guides
  if (page?.guides && page.guides.length > 0) {
    ctx.save();
    ctx.strokeStyle = isDarkUi ? 'rgba(56, 189, 248, 0.55)' : 'rgba(14, 165, 233, 0.6)';
    ctx.lineWidth = 1 / viewport.zoom;
    ctx.setLineDash([4 / viewport.zoom, 4 / viewport.zoom]);
    ctx.beginPath();
    for (const g of page.guides) {
      if (g.axis === 'x') {
        ctx.moveTo(g.position, viewRect.y);
        ctx.lineTo(g.position, viewRect.y + viewRect.h);
      } else {
        ctx.moveTo(viewRect.x, g.position);
        ctx.lineTo(viewRect.x + viewRect.w, g.position);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawContainerNode(
  ctx: CanvasRenderingContext2D,
  c: ContainerNode,
  drawText: boolean
): void {
  ctx.save();
  const stroke = c.style.stroke ?? '#64748B';
  const fill = c.style.fill ?? 'rgba(100,116,139,0.05)';
  const sw = c.style.strokeWidth ?? 1.5;

  if (c.style.strokeDash === 'dashed') ctx.setLineDash([6, 4]);
  else if (c.style.strokeDash === 'dotted') ctx.setLineDash([2, 3]);
  else ctx.setLineDash([]);

  if (c.containerType === 'swimlane') {
    const swData = getSwimlaneData(c);
    if (swData) {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.strokeRect(c.x, c.y, c.w, c.h);

      const titleBarH = 28;
      const laneSizes = resolveRenderedSwimlaneSizes(c, swData);
      if (swData.orientation === 'horizontal') {
        // Top title bar
        ctx.fillStyle = `${stroke}1A`;
        ctx.fillRect(c.x, c.y, c.w, titleBarH);
        ctx.strokeRect(c.x, c.y, c.w, titleBarH);
        if (drawText && c.title) {
          ctx.fillStyle = '#1B1F27';
          ctx.font = '700 12px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(c.title, c.x + c.w / 2, c.y + titleBarH / 2, c.w - 16);
        }

        let curY = c.y + titleBarH;
        for (let i = 0; i < swData.lanes.length; i++) {
          const lane = swData.lanes[i];
          const lh = laneSizes[i] ?? Math.max(64, lane.size);
          ctx.fillStyle = lane.tint ?? 'rgba(79,70,229,0.03)';
          ctx.fillRect(c.x, curY, c.w, lh);
          ctx.fillStyle = `${stroke}10`;
          ctx.fillRect(c.x, curY, swData.headerSize, lh);
          ctx.strokeStyle = stroke;
          ctx.strokeRect(c.x, curY, swData.headerSize, lh);
          ctx.strokeRect(c.x, curY, c.w, lh);

          if (drawText) {
            ctx.save();
            ctx.translate(c.x + swData.headerSize / 2, curY + lh / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillStyle = '#1B1F27';
            ctx.font = '600 11.5px Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(lane.title, 0, 0, lh - 12);
            ctx.restore();
          }
          curY += lh;
        }
      } else {
        const hasTitle = Boolean(c.title && c.title.trim());
        const topOffset = hasTitle ? titleBarH : 0;
        if (hasTitle) {
          ctx.fillStyle = `${stroke}1A`;
          ctx.fillRect(c.x, c.y, c.w, titleBarH);
          ctx.strokeRect(c.x, c.y, c.w, titleBarH);
          if (drawText) {
            ctx.fillStyle = '#1B1F27';
            ctx.font = '700 12px Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(c.title!, c.x + c.w / 2, c.y + titleBarH / 2, c.w - 16);
          }
        }

        const bodyH = Math.max(60, c.h - topOffset);
        let curX = c.x;
        for (let i = 0; i < swData.lanes.length; i++) {
          const lane = swData.lanes[i];
          const lw = laneSizes[i] ?? Math.max(80, lane.size);
          ctx.fillStyle = lane.tint ?? 'rgba(79,70,229,0.03)';
          ctx.fillRect(curX, c.y + topOffset, lw, bodyH);
          ctx.fillStyle = `${stroke}14`;
          ctx.fillRect(curX, c.y + topOffset, lw, swData.headerSize);
          ctx.strokeStyle = stroke;
          ctx.strokeRect(curX, c.y + topOffset, lw, swData.headerSize);
          ctx.strokeRect(curX, c.y + topOffset, lw, bodyH);
          if (drawText) {
            ctx.fillStyle = '#1B1F27';
            ctx.font = '600 12px Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              lane.title,
              curX + lw / 2,
              c.y + topOffset + swData.headerSize / 2,
              lw - 12
            );
          }
          curX += lw;
        }
      }
      ctx.restore();
      return;
    }
  }

  if (c.containerType === 'uml-package') {
    const tabW = Math.min(c.w * 0.55, Math.max(96, (c.title?.length ?? 7) * 8 + 20));
    const tabH = 24;
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = sw;
    // Tab
    ctx.fillRect(c.x, c.y, tabW, tabH);
    ctx.strokeRect(c.x, c.y, tabW, tabH);
    // Body
    ctx.fillRect(c.x, c.y + tabH, c.w, Math.max(20, c.h - tabH));
    ctx.strokeRect(c.x, c.y + tabH, c.w, Math.max(20, c.h - tabH));
    if (drawText && c.title) {
      ctx.fillStyle = '#1B1F27';
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.title, c.x + 8, c.y + tabH / 2, tabW - 14);
    }
  } else if (c.containerType === 'uml-fragment') {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = sw;
    ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.strokeRect(c.x, c.y, c.w, c.h);

    const operator = String((c.data?.operator as string | undefined) ?? c.title ?? 'alt');
    const guard = String((c.data?.guard as string | undefined) ?? '');
    const tabW = Math.max(52, operator.length * 9 + 24);
    const tabH = 24;

    // Pentagon operator tab
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + tabW, c.y);
    ctx.lineTo(c.x + tabW, c.y + tabH - 8);
    ctx.lineTo(c.x + tabW - 8, c.y + tabH);
    ctx.lineTo(c.x, c.y + tabH);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.stroke();

    if (drawText) {
      ctx.fillStyle = stroke;
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(operator, c.x + 8, c.y + tabH / 2);
      if (guard) {
        ctx.fillStyle = '#475569';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(guard, c.x + tabW + 10, c.y + tabH / 2);
      }
    }
  } else {
    const r = Math.min(c.style.cornerRadius ?? 6, 16);
    ctx.beginPath();
    if (r > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(c.x, c.y, c.w, c.h, r);
    } else {
      ctx.rect(c.x, c.y, c.w, c.h);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = sw;
    ctx.stroke();

    if (drawText && c.title) {
      ctx.setLineDash([]);
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = stroke;
      ctx.textBaseline = 'middle';
      if (c.containerType === 'uml-boundary') {
        ctx.textAlign = 'center';
        ctx.fillText(c.title, c.x + c.w / 2, c.y + 14, c.w - 16);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(c.title, c.x + 10, c.y + 14, c.w - 20);
      }
    }
  }

  ctx.restore();
}

function drawUmlClassContent(
  ctx: CanvasRenderingContext2D,
  s: ShapeNode,
  data: UmlClassData,
  drawText: boolean
): void {
  const hw = s.w / 2;
  const hh = s.h / 2;
  const stroke = s.style.stroke ?? '#4F46E5';
  const headerH = data.stereotype === 'class' ? 36 : 48;

  // Header tint
  ctx.fillStyle = `${stroke}18`;
  ctx.fillRect(-hw, -hh, s.w, headerH);

  // Header divider
  ctx.beginPath();
  ctx.moveTo(-hw, -hh + headerH);
  ctx.lineTo(hw, -hh + headerH);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();

  if (drawText) {
    ctx.fillStyle = '#1B1F27';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (data.stereotype !== 'class') {
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = stroke;
      ctx.fillText(`«${data.stereotype}»`, 0, -hh + 14, s.w - 12);
      ctx.fillStyle = '#1B1F27';
      ctx.font = `${data.stereotype === 'abstract' ? 'italic ' : ''}700 13px Inter, system-ui, sans-serif`;
      ctx.fillText(data.className, 0, -hh + 33, s.w - 12);
    } else {
      ctx.font = '700 13px Inter, system-ui, sans-serif';
      ctx.fillText(data.className, 0, -hh + headerH / 2, s.w - 12);
    }
  }

  let cursorY = -hh + headerH;
  const rowH = 20;

  if (data.showAttributes) {
    if (drawText) {
      ctx.font = '400 11.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#1B1F27';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      data.attributes.forEach((attr, idx) => {
        ctx.fillText(
          formatUmlMember(attr, false),
          -hw + 8,
          cursorY + 5 + idx * rowH + rowH / 2,
          s.w - 16
        );
      });
    }
    cursorY += Math.max(1, data.attributes.length) * rowH + 10;
    if (data.showMethods) {
      ctx.beginPath();
      ctx.moveTo(-hw, cursorY);
      ctx.lineTo(hw, cursorY);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  if (data.showMethods && drawText) {
    ctx.font = '400 11.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#1B1F27';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    data.methods.forEach((m, idx) => {
      ctx.fillText(
        formatUmlMember(m, true),
        -hw + 8,
        cursorY + 5 + idx * rowH + rowH / 2,
        s.w - 16
      );
    });
  }
}

function drawErdEntityContent(
  ctx: CanvasRenderingContext2D,
  s: ShapeNode,
  data: ErdEntityData,
  drawText: boolean
): void {
  const hw = s.w / 2;
  const hh = s.h / 2;
  const stroke = s.style.stroke ?? '#0EA5E9';
  const headerH = 34;

  ctx.fillStyle = `${stroke}20`;
  ctx.fillRect(-hw, -hh, s.w, headerH);

  ctx.beginPath();
  ctx.moveTo(-hw, -hh + headerH);
  ctx.lineTo(hw, -hh + headerH);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();

  if (!drawText) return;

  ctx.fillStyle = '#1B1F27';
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(data.tableName, 0, -hh + headerH / 2, s.w - 12);

  const rowH = 22;
  let y = -hh + headerH + 4;

  for (const col of data.columns) {
    const cy = y + rowH / 2;
    let nameX = -hw + 8;

    if (col.isPk) {
      ctx.fillStyle = '#FEF3C7';
      ctx.fillRect(nameX, cy - 7, 22, 14);
      ctx.fillStyle = '#B45309';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PK', nameX + 11, cy);
      nameX += 26;
    } else if (col.isFk) {
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(nameX, cy - 7, 22, 14);
      ctx.fillStyle = '#0369A1';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FK', nameX + 11, cy);
      nameX += 26;
    }

    ctx.fillStyle = '#1B1F27';
    ctx.font = `${col.isPk ? '600' : '400'} 11.5px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(col.name, nameX, cy, s.w * 0.52);

    ctx.fillStyle = '#64748B';
    ctx.font = '400 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(col.dataType, hw - 8, cy, s.w * 0.4);

    y += rowH;
  }
}

function hashJitter(seed: string, idx: number): number {
  let h = 2166136261 ^ idx;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000 - 0.5;
}

/**
 * Bounded Path2D cache to eliminate per-frame SVG path parsing & GC churn on 2,000+ shapes.
 */
interface CachedPath2DEntry {
  outline: Path2D;
  details?: Path2D[];
  subLayers?: Array<{
    path: Path2D;
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    strokeDash?: 'solid' | 'dashed' | 'dotted';
    closed?: boolean;
  }>;
}

const MAX_PATH2D_CACHE = 512;
const path2DCache = new Map<string, CachedPath2DEntry>();

function getCachedShapePaths(s: ShapeNode): CachedPath2DEntry {
  const rev = getShapeRegistryRevision();
  const hasFallback = Boolean((s.data as Record<string, unknown> | undefined)?.customShapeFallback);
  const key = `${rev}:${hasFallback ? s.id : s.shapeType}:${Math.round(s.w)}:${Math.round(s.h)}:${Math.round(s.style.cornerRadius ?? 0)}`;
  const cached = path2DCache.get(key);
  if (cached) return cached;

  const ir = buildShapePathIR(s);
  const entry: CachedPath2DEntry = {
    outline: new Path2D(ir.outline),
    details: ir.details ? ir.details.map((d) => new Path2D(d)) : undefined,
    subLayers: ir.subLayers
      ? ir.subLayers.map((sl) => ({
          path: new Path2D(sl.d),
          fill: sl.fill,
          stroke: sl.stroke,
          strokeWidth: sl.strokeWidth,
          strokeDash: sl.strokeDash,
          closed: sl.closed,
        }))
      : undefined,
  };
  if (path2DCache.size >= MAX_PATH2D_CACHE) {
    const oldestKey = path2DCache.keys().next().value;
    if (oldestKey !== undefined) path2DCache.delete(oldestKey);
  }
  path2DCache.set(key, entry);
  return entry;
}

function drawRichWrappedText(
  ctx: CanvasRenderingContext2D,
  s: ShapeNode,
  sketchMode: boolean,
  knockoutBg?: string
): void {
  const txt = s.text;
  if (!txt?.content) return;

  const fontSize = txt.fontSize ?? 13;
  const weight = txt.fontWeight === 'bold' ? '700' : '400';
  const style = txt.fontStyle === 'italic' ? 'italic' : 'normal';
  const family = normalizeFontFamily(txt.fontFamily, sketchMode);
  ctx.font = `${style} ${weight} ${fontSize}px ${family}`;
  ctx.fillStyle = txt.color ?? '#1B1F27';

  // Counter-rotate if rotateWithShape === false
  ctx.save();
  if (s.rotation && txt.rotateWithShape === false) {
    ctx.rotate(-degToRad(s.rotation));
  }

  // Specialized text anchor offsets for lifelines & actors
  if (
    s.shapeType === 'uml-lifeline' ||
    s.shapeType === 'uml-actor' ||
    s.shapeType === 'uml-actor-lifeline'
  ) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textY =
      s.shapeType === 'uml-lifeline'
        ? -s.h / 2 + LIFELINE_HEAD_HEIGHT / 2
        : s.shapeType === 'uml-actor'
          ? s.h / 2 - 8
          : -s.h / 2 + 52;
    ctx.fillText(txt.content, 0, textY, Math.max(8, s.w - 14));
    ctx.restore();
    return;
  }

  const padX = 10;
  const padY = 8;
  const maxW = Math.max(16, s.w - padX * 2);
  const layout = layoutWrappedText(txt.content, maxW, txt, (str) => ctx.measureText(str).width);
  const alignH = txt.alignH ?? 'center';
  const alignV = txt.alignV ?? 'middle';

  ctx.textAlign = alignH;
  ctx.textBaseline = 'middle';

  const anchorX =
    alignH === 'left' ? -s.w / 2 + padX : alignH === 'right' ? s.w / 2 - padX : 0;

  let startY: number;
  if (alignV === 'top') {
    startY = -s.h / 2 + padY + layout.lineHeight / 2;
  } else if (alignV === 'bottom') {
    startY = s.h / 2 - padY - layout.totalHeight + layout.lineHeight / 2;
  } else {
    startY = -layout.totalHeight / 2 + layout.lineHeight / 2;
  }

  if (knockoutBg && layout.lines.some((l) => l.text.trim().length > 0)) {
    let maxLineW = 0;
    for (let i = 0; i < layout.lines.length; i++) {
      const w = Math.min(maxW, ctx.measureText(layout.lines[i].text).width);
      if (w > maxLineW) maxLineW = w;
    }
    const blockX =
      alignH === 'left'
        ? anchorX
        : alignH === 'right'
          ? anchorX - maxLineW
          : anchorX - maxLineW / 2;
    const blockTop = startY - layout.lineHeight / 2;
    const blockH = layout.lines.length * layout.lineHeight;
    ctx.save();
    ctx.globalAlpha = 1;
    drawRoundedPillRect(ctx, blockX - 6, blockTop - 3, maxLineW + 12, blockH + 6, 4);
    ctx.fillStyle = knockoutBg;
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = txt.color ?? '#1B1F27';
  }

  for (let i = 0; i < layout.lines.length; i++) {
    const line = layout.lines[i].text;
    const ly = startY + i * layout.lineHeight;
    ctx.fillText(line, anchorX, ly, maxW);

    if (
      txt.textDecoration === 'underline' ||
      txt.textDecoration === 'line-through'
    ) {
      const tw = Math.min(maxW, ctx.measureText(line).width);
      const x1 =
        alignH === 'left'
          ? anchorX
          : alignH === 'right'
            ? anchorX - tw
            : anchorX - tw / 2;
      const decY =
        txt.textDecoration === 'underline' ? ly + fontSize * 0.42 : ly;
      ctx.beginPath();
      ctx.moveTo(x1, decY);
      ctx.lineTo(x1 + tw, decY);
      ctx.strokeStyle = txt.color ?? '#1B1F27';
      ctx.lineWidth = Math.max(1, fontSize / 12);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * Layer 2: Static scene content using Quadtree spatial index culling & Shared Path IR.
 */
export function renderContentLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  scene: FlattenedScene,
  viewport: ViewportTransform,
  routedWaypoints?: Map<string, Point[]>,
  validateDangling = true,
  editingNodeId: string | null = null,
  sketchMode = false
): ContentRenderTelemetry {
  const t0 = performance.now();

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.zoom, viewport.zoom);

  const viewRect = getWorldViewportRect(width, height, viewport);
  const viewMaxX = viewRect.x + viewRect.w;
  const viewMaxY = viewRect.y + viewRect.h;
  const drawText = viewport.zoom >= 0.42;

  // 0. Render Containers underneath shapes & connectors (largest first so nested containers sit on top)
  if (scene.containers.length > 0) {
    const sortedContainers = [...scene.containers].sort(
      (a, b) => b.w * b.h - a.w * a.h
    );
    for (const c of sortedContainers) {
      if (
        c.x + c.w < viewRect.x ||
        c.x > viewMaxX ||
        c.y + c.h < viewRect.y ||
        c.y > viewMaxY
      ) {
        continue;
      }
      drawContainerNode(ctx, c, drawText);
    }
  }

  // 1. Render culled shapes via Shared Path IR + Domain Structured Renderers
  // (Defer `textbox` shapes to render ABOVE connectors so text placed on lines is never crossed out)
  const visibleIds = new Set(
    scene.spatialIndex.queryRect(viewRect).map((item) => item.id)
  );
  let visibleShapes = 0;
  const deferredTextboxes: ShapeNode[] = [];

  const drawShapeItem = (s: ShapeNode, knockoutBg?: string) => {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;

    ctx.save();
    ctx.translate(cx, cy);
    if (s.rotation) ctx.rotate(degToRad(s.rotation));
    if (s.flipX || s.flipY) ctx.scale(s.flipX ? -1 : 1, s.flipY ? -1 : 1);
    if (s.style.opacity !== undefined && s.style.opacity < 1) {
      ctx.globalAlpha = s.style.opacity;
    }

    if (s.style.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.14)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
    }

    const cachedPaths = getCachedShapePaths(s);
    const outlinePath = cachedPaths.outline;
    const isImg = isImageShape(s);
    const hasSubLayers = Boolean(cachedPaths.subLayers && cachedPaths.subLayers.length > 0 && !isImg);

    if (hasSubLayers && cachedPaths.subLayers) {
      const nodeFillEnabled =
        Boolean(s.style.fill) &&
        s.style.fillType !== 'none' &&
        s.style.fillType !== 'image' &&
        s.style.fill !== 'transparent';
      const nodeStrokeW = s.style.strokeWidth ?? 1.5;
      const nodeStrokeColor =
        nodeStrokeW > 0 && s.style.stroke && s.style.stroke !== 'transparent'
          ? s.style.stroke
          : null;

      for (const layer of cachedPaths.subLayers) {
        const layerFill =
          layer.fill === 'none' || !layer.closed
            ? null
            : layer.fill && layer.fill !== 'inherit'
              ? layer.fill
              : nodeFillEnabled
                ? s.style.fill!
                : null;
        if (layerFill) {
          ctx.fillStyle = layerFill;
          ctx.fill(layer.path);
        }

        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        const layerStroke =
          layer.stroke === 'none'
            ? null
            : layer.stroke && layer.stroke !== 'inherit'
              ? layer.stroke
              : nodeStrokeColor;
        const layerSw = layer.strokeWidth ?? nodeStrokeW;
        if (layerStroke && layerSw > 0) {
          const dashMode = layer.strokeDash ?? s.style.strokeDash;
          if (dashMode === 'dashed') ctx.setLineDash([6, 4]);
          else if (dashMode === 'dotted') ctx.setLineDash([2, 3]);
          else ctx.setLineDash([]);
          ctx.strokeStyle = layerStroke;
          ctx.lineWidth = layerSw;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke(layer.path);
          ctx.setLineDash([]);
        }
      }
    } else if (s.style.fill && s.style.fillType !== 'none' && s.style.fillType !== 'image' && s.style.fill !== 'transparent') {
      if (s.style.fillType === 'linear-gradient') {
        const grad = ctx.createLinearGradient(-s.w / 2, -s.h / 2, s.w / 2, s.h / 2);
        grad.addColorStop(0, s.style.fill);
        grad.addColorStop(1, deriveGradientEndColor(s.style.fill));
        ctx.fillStyle = grad;
      } else if (s.style.fillType === 'radial-gradient') {
        const grad = ctx.createRadialGradient(
          0,
          0,
          Math.min(s.w, s.h) * 0.08,
          0,
          0,
          Math.max(s.w, s.h) * 0.65
        );
        grad.addColorStop(0, deriveGradientEndColor(s.style.fill));
        grad.addColorStop(1, s.style.fill);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = s.style.fill;
      }
      ctx.fill(outlinePath);
    }

    if (isImg) {
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.clip(outlinePath);
      const readyImg = getReadyShapeImage(s);
      const fit = ((s.data as Record<string, unknown> | undefined)?.imageFit as ImageFitMode) ?? 'contain';
      if (readyImg) {
        const r = computeImageDrawRect(
          s.w,
          s.h,
          readyImg.naturalWidth,
          readyImg.naturalHeight,
          fit
        );
        ctx.drawImage(readyImg, r.x, r.y, r.w, r.h);
      } else {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
        if (drawText) {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '11px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Memuat gambar...', 0, 0, Math.max(12, s.w - 12));
        }
      }
      ctx.restore();
    }

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    if (s.style.strokeDash === 'dashed') ctx.setLineDash([6, 4]);
    else if (s.style.strokeDash === 'dotted') ctx.setLineDash([2, 3]);
    else ctx.setLineDash([]);

    const strokeW = s.style.strokeWidth ?? 1.5;
    if (!hasSubLayers && strokeW > 0 && s.style.stroke && s.style.stroke !== 'transparent') {
      ctx.strokeStyle = s.style.stroke;
      ctx.lineWidth = strokeW;
      ctx.stroke(outlinePath);

      // Deterministic hand-drawn double-pass sketch stroke
      if (sketchMode) {
        ctx.save();
        ctx.globalAlpha = (s.style.opacity ?? 1) * 0.45;
        ctx.translate(hashJitter(s.id, 1) * 2.2, hashJitter(s.id, 2) * 2.2);
        ctx.rotate(hashJitter(s.id, 3) * 0.02);
        ctx.stroke(outlinePath);
        ctx.restore();
      }

      if (cachedPaths.details) {
        if (isSequenceLifeline(s)) ctx.setLineDash([5, 5]);
        for (const detailPath of cachedPaths.details) {
          ctx.stroke(detailPath);
        }
        ctx.setLineDash([]);
      }
    }
    ctx.setLineDash([]);

    const umlClassData = getUmlClassData(s);
    const erdData = getErdEntityData(s);

    if (umlClassData) {
      drawUmlClassContent(ctx, s, umlClassData, drawText);
    } else if (erdData) {
      drawErdEntityContent(ctx, s, erdData, drawText);
    } else if (isImg) {
      const imgData = s.data as Record<string, unknown> | undefined;
      const showCaption = Boolean(imgData?.showCaption);
      const caption =
        (typeof imgData?.caption === 'string' && imgData.caption.trim()) ||
        (typeof imgData?.fileName === 'string' ? imgData.fileName : '');
      if (drawText && showCaption && caption) {
        ctx.save();
        ctx.fillStyle = s.text?.color ?? '#475569';
        ctx.font = '11px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(caption, 0, s.h / 2 + 6, Math.max(40, s.w + 24));
        ctx.restore();
      }
      if (drawText && s.text?.content && s.id !== editingNodeId) {
        drawRichWrappedText(ctx, s, sketchMode, knockoutBg);
      }
    } else if (drawText && s.id !== editingNodeId) {
      drawRichWrappedText(ctx, s, sketchMode, knockoutBg);
    }

    // Small link indicator badge if shape has pageLinkId or hyperlink
    if (drawText && (s.pageLinkId || s.hyperlink)) {
      ctx.beginPath();
      ctx.arc(s.w / 2 - 8, -s.h / 2 + 8, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#0EA5E9';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 8px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('↗', s.w / 2 - 8, -s.h / 2 + 8.5);
    }

    ctx.restore();
  };

  for (let i = 0; i < scene.shapes.length; i++) {
    const s = scene.shapes[i];
    if (!visibleIds.has(s.id)) continue;
    visibleShapes++;
    if (s.shapeType === 'textbox') {
      deferredTextboxes.push(s);
      continue;
    }
    drawShapeItem(s);
  }

  // 1b. Render Sequence Activation Bars on top of lifeline stems
  if (scene.shapes.some((s) => isSequenceLifeline(s))) {
    const activations = computeSequenceActivations(scene.shapes, scene.connectors);
    for (const bar of activations) {
      ctx.fillStyle = '#EEF0FF';
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = 1.25;
      ctx.fillRect(bar.x, bar.startY, bar.width, bar.endY - bar.startY);
      ctx.strokeRect(bar.x, bar.startY, bar.width, bar.endY - bar.startY);
    }
  }

  // 2. Render culled connectors (Pass 2a: lines & arrows, Pass 2b: ALL connector labels on top)
  let visibleConnectors = 0;
  const visibleConnectorBounds: Rect[] = [];
  const deferredConnectorLabels: Array<{
    text: string;
    x: number;
    y: number;
    withBg: boolean;
  }> = [];
  const priorVisiblePolylines: Point[][] = [];
  const enableJumps = scene.connectors.length <= 200;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < scene.connectors.length; i++) {
    const conn = scene.connectors[i];
    const resolved = resolveConnectorGeometry(conn, scene.shapeMap, routedWaypoints);
    if (!resolved || resolved.points.length < 2) continue;

    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    for (let p = 0; p < resolved.points.length; p++) {
      const pt = resolved.points[p];
      if (pt.x < cMinX) cMinX = pt.x;
      if (pt.y < cMinY) cMinY = pt.y;
      if (pt.x > cMaxX) cMaxX = pt.x;
      if (pt.y > cMaxY) cMaxY = pt.y;
    }

    if (
      cMaxX + 20 < viewRect.x ||
      cMinX - 20 > viewMaxX ||
      cMaxY + 20 < viewRect.y ||
      cMinY - 20 > viewMaxY
    ) {
      continue;
    }

    visibleConnectors++;
    visibleConnectorBounds.push({
      x: cMinX - 16,
      y: cMinY - 16,
      w: cMaxX - cMinX + 32,
      h: cMaxY - cMinY + 32,
    });
    const dangling = validateDangling && isConnectorDangling(conn, scene.shapeMap);
    const umlIssue = validateUmlRelation(conn, scene.shapeMap);
    const strokeColor = umlIssue
      ? '#DC2626'
      : dangling
        ? '#F59E0B'
        : (conn.style.stroke ?? '#64748B');
    const strokeWidth = conn.style.strokeWidth ?? 1.5;

    ctx.save();
    if (conn.style.opacity !== undefined && conn.style.opacity < 1) {
      ctx.globalAlpha = conn.style.opacity;
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;

    if (conn.style.strokeDash === 'dashed') ctx.setLineDash([7, 4]);
    else if (conn.style.strokeDash === 'dotted') ctx.setLineDash([2, 4]);
    else ctx.setLineDash([]);

    if (resolved.isCurved && resolved.bezier) {
      const [p0, cp1, cp2, p3] = resolved.bezier;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p3.x, p3.y);
      ctx.stroke();
    } else {
      const jumpStyle = enableJumps ? (conn.jumpStyle ?? 'arc') : 'none';
      drawPolylineWithJumps(ctx, resolved.points, jumpStyle, priorVisiblePolylines, 6);
      if (enableJumps) {
        priorVisiblePolylines.push(resolved.points);
      }
    }

    const pts = resolved.points;
    if (conn.arrowEnd && conn.arrowEnd !== 'none') {
      const tip = pts[pts.length - 1];
      const prev =
        resolved.isCurved && resolved.bezier ? resolved.bezier[2] : pts[pts.length - 2];
      const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
      drawArrowMarker(ctx, tip, angle, conn.arrowEnd, strokeColor, strokeWidth);
    }
    if (conn.arrowStart && conn.arrowStart !== 'none') {
      const tip = pts[0];
      const next = resolved.isCurved && resolved.bezier ? resolved.bezier[1] : pts[1];
      const angle = Math.atan2(tip.y - next.y, tip.x - next.x);
      drawArrowMarker(ctx, tip, angle, conn.arrowStart, strokeColor, strokeWidth);
    }

    if (
      viewport.zoom >= 0.4 &&
      conn.id !== editingNodeId &&
      conn.labels &&
      conn.labels.length > 0
    ) {
      for (const lbl of conn.labels) {
        if (!lbl.text) continue;
        const pos = getPointAtRatio(pts, lbl.t);
        deferredConnectorLabels.push({
          text: lbl.text,
          x: pos.x,
          y: pos.y,
          withBg: lbl.background !== false,
        });
      }
    }

    ctx.restore();
  }

  // 2b. Render ALL connector labels in a dedicated top pass so NO connector line can ever cross any label
  for (const item of deferredConnectorLabels) {
    drawConnectorLabelPill(ctx, item.text, item.x, item.y, 12, item.withBg);
  }

  // 2c. Render deferred `textbox` shapes ABOVE connectors; apply clean white text knockout
  // when a transparent textbox overlaps a connector line (identical to connector labels like "Ya"/"Tidak")
  for (const tb of deferredTextboxes) {
    const isTransparent =
      tb.style.fillType === 'none' || !tb.style.fill || tb.style.fill === 'transparent';
    let overlapsConnector = false;
    if (isTransparent && visibleConnectorBounds.length > 0) {
      const aabb = getShapeAABB(tb);
      overlapsConnector = visibleConnectorBounds.some(
        (cb) =>
          aabb.x <= cb.x + cb.w &&
          aabb.x + aabb.w >= cb.x &&
          aabb.y <= cb.y + cb.h &&
          aabb.y + aabb.h >= cb.y
      );
    }
    drawShapeItem(tb, overlapsConnector ? '#FFFFFF' : undefined);
  }

  ctx.restore();

  return {
    frameTimeMs: performance.now() - t0,
    visibleShapes,
    visibleConnectors,
    totalShapes: scene.shapes.length,
    totalConnectors: scene.connectors.length,
  };
}

function drawPortsForShape(
  ctx: CanvasRenderingContext2D,
  shape: ShapeNode,
  viewport: ViewportTransform,
  accentColor: string,
  highlightPortId?: string
): void {
  for (const port of shape.ports) {
    const sp = worldToScreen(getPortWorldPosition(shape, port), viewport);
    const isHighlighted = highlightPortId === port.id;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, isHighlighted ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = isHighlighted ? accentColor : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function drawQuickCreateArrows(
  ctx: CanvasRenderingContext2D,
  shape: ShapeNode,
  viewport: ViewportTransform,
  accentColor: string
): void {
  const handles = getQuickCreateHandles(shape, viewport.zoom);
  for (const h of handles) {
    const sp = worldToScreen(h.point, viewport);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    const rot =
      h.direction === 'E'
        ? 0
        : h.direction === 'S'
          ? Math.PI / 2
          : h.direction === 'W'
            ? Math.PI
            : -Math.PI / 2;
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-4, -4.5);
    ctx.lineTo(-4, 4.5);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = 0.78;
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Layer 3: Active interaction overlay (ports, quick-create arrows, handles, connectors, smart guides).
 */
export function renderOverlayLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  scene: FlattenedScene,
  viewport: ViewportTransform,
  overlay: OverlayRenderState,
  isDarkUi: boolean
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const primary = isDarkUi ? '#7C83FF' : '#4F46E5';
  const accent = isDarkUi ? '#38BDF8' : '#0EA5E9';
  const guideColor = isDarkUi ? '#FF6B9D' : '#F0447C';
  const selectedSet = new Set(overlay.selectedIds);

  // 0. Container drop-target highlight & selected container outlines
  if (overlay.dropTargetContainerId) {
    const targetCont = scene.containerMap.get(overlay.dropTargetContainerId);
    if (targetCont) {
      const tl = worldToScreen({ x: targetCont.x, y: targetCont.y }, viewport);
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.fillStyle = isDarkUi ? 'rgba(56,189,248,0.12)' : 'rgba(14,165,233,0.10)';
      ctx.lineWidth = 2;
      ctx.fillRect(tl.x, tl.y, targetCont.w * viewport.zoom, targetCont.h * viewport.zoom);
      ctx.strokeRect(tl.x, tl.y, targetCont.w * viewport.zoom, targetCont.h * viewport.zoom);
      ctx.restore();
    }
  }

  for (const id of overlay.selectedIds) {
    const c = scene.containerMap.get(id);
    if (!c) continue;
    const tl = worldToScreen({ x: c.x, y: c.y }, viewport);
    const cw = c.w * viewport.zoom;
    const ch = c.h * viewport.zoom;
    ctx.save();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(tl.x, tl.y, cw, ch);
    if (!c.locked) {
      const corners = [
        { x: tl.x, y: tl.y },
        { x: tl.x + cw, y: tl.y },
        { x: tl.x + cw, y: tl.y + ch },
        { x: tl.x, y: tl.y + ch },
      ];
      for (const pt of corners) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(pt.x - 4, pt.y - 4, 8, 8);
        ctx.strokeRect(pt.x - 4, pt.y - 4, 8, 8);
      }
    }
    ctx.restore();
  }

  // 1. Hover highlight + Ports on hovered shape or hovered connector
  if (overlay.hoveredId) {
    const hoveredShape = scene.shapeMap.get(overlay.hoveredId);
    if (hoveredShape) {
      if (!selectedSet.has(hoveredShape.id)) {
        const center = worldToScreen(getShapeCenter(hoveredShape), viewport);
        ctx.save();
        ctx.translate(center.x, center.y);
        if (hoveredShape.rotation) ctx.rotate(degToRad(hoveredShape.rotation));
        ctx.strokeStyle = primary;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
          (-hoveredShape.w * viewport.zoom) / 2,
          (-hoveredShape.h * viewport.zoom) / 2,
          hoveredShape.w * viewport.zoom,
          hoveredShape.h * viewport.zoom
        );
        ctx.restore();
      }
      if (!hoveredShape.locked) {
        const isSelected = selectedSet.has(hoveredShape.id);
        const showHoverPorts =
          !isSelected ||
          overlay.activeTool === 'connector' ||
          Boolean(overlay.draftConnector);
        if (showHoverPorts) {
          drawPortsForShape(
            ctx,
            hoveredShape,
            viewport,
            accent,
            overlay.draftConnector?.hoverTarget?.shapeId === hoveredShape.id
              ? overlay.draftConnector.hoverTarget.portId
              : undefined
          );
        }
        if (overlay.activeTool === 'select' && !overlay.draftConnector) {
          drawQuickCreateArrows(ctx, hoveredShape, viewport, accent);
        }
      }
    } else {
      // Hover thickening on connector
      const hoveredConn = scene.connectors.find((c) => c.id === overlay.hoveredId);
      if (hoveredConn && !selectedSet.has(hoveredConn.id)) {
        const res = resolveConnectorGeometry(
          hoveredConn,
          scene.shapeMap,
          overlay.routedWaypoints
        );
        if (res && res.points.length >= 2) {
          ctx.save();
          ctx.strokeStyle = primary;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = (hoveredConn.style.strokeWidth ?? 1.5) * viewport.zoom + 3;
          ctx.beginPath();
          const p0 = worldToScreen(res.points[0], viewport);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < res.points.length; i++) {
            const sp = worldToScreen(res.points[i], viewport);
            ctx.lineTo(sp.x, sp.y);
          }
          ctx.stroke();
          ctx.restore();

          // Keep hovered connector labels clean & uncrossed above the hover highlight
          if (
            viewport.zoom >= 0.4 &&
            hoveredConn.id !== overlay.editingNodeId &&
            hoveredConn.labels &&
            hoveredConn.labels.length > 0
          ) {
            const fontSizeScreen = Math.max(9, 12 * viewport.zoom);
            for (const lbl of hoveredConn.labels) {
              if (!lbl.text) continue;
              const sp = worldToScreen(getPointAtRatio(res.points, lbl.t), viewport);
              drawConnectorLabelPill(
                ctx,
                lbl.text,
                sp.x,
                sp.y,
                fontSizeScreen,
                lbl.background !== false
              );
            }
          }
        }
      }
    }
  }

  // 1b. Group Area Hover outline (shows full draggable Group card when hovering empty space inside a Group)
  if (overlay.hoveredGroupId) {
    const hoveredGroup = scene.groups.find((g) => g.id === overlay.hoveredGroupId);
    if (hoveredGroup && hoveredGroup.childIds.length > 0) {
      const alreadyFullySelected = hoveredGroup.childIds.every((cid) =>
        selectedSet.has(cid)
      );
      if (!alreadyFullySelected) {
        const groupShapes = hoveredGroup.childIds
          .map((cid) => scene.shapeMap.get(cid))
          .filter((s): s is ShapeNode => Boolean(s));
        const groupRot = hoveredGroup.rotation ?? 0;
        const gBounds = computeOrientedBounds(groupShapes, groupRot);
        if (gBounds) {
          const cScreen = worldToScreen(
            { x: gBounds.x + gBounds.w / 2, y: gBounds.y + gBounds.h / 2 },
            viewport
          );
          const gw = gBounds.w * viewport.zoom;
          const gh = gBounds.h * viewport.zoom;
          ctx.save();
          ctx.translate(cScreen.x, cScreen.y);
          if (groupRot) ctx.rotate(degToRad(groupRot));
          ctx.fillStyle = isDarkUi
            ? 'rgba(129, 140, 248, 0.07)'
            : 'rgba(79, 70, 229, 0.045)';
          ctx.fillRect(-gw / 2, -gh / 2, gw, gh);
          ctx.strokeStyle = primary;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(-gw / 2, -gh / 2, gw, gh);
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    }
  }

  // 2. Selected shapes & selected connectors
  const selectedShapes: ShapeNode[] = [];
  const selectedConnectors: ConnectorNode[] = [];
  for (const id of overlay.selectedIds) {
    const s = scene.shapeMap.get(id);
    if (s) {
      selectedShapes.push(s);
    } else {
      const c = scene.connectors.find((conn) => conn.id === id);
      if (c) selectedConnectors.push(c);
    }
  }

  if (selectedShapes.length === 1 && selectedConnectors.length === 0) {
    const s = selectedShapes[0];
    const center = worldToScreen(getShapeCenter(s), viewport);
    const sw = s.w * viewport.zoom;
    const sh = s.h * viewport.zoom;

    ctx.save();
    ctx.translate(center.x, center.y);
    if (s.rotation) ctx.rotate(degToRad(s.rotation));

    ctx.strokeStyle = s.locked ? '#94A3B8' : primary;
    ctx.lineWidth = 1.5;
    if (s.locked) ctx.setLineDash([4, 3]);
    ctx.strokeRect(-sw / 2, -sh / 2, sw, sh);
    ctx.setLineDash([]);
    ctx.restore();

    if (!s.locked) {
      const handles = getShapeTransformHandles(s, viewport.zoom, true);
      const topCenter = handles.find((h) => h.id === 'n');
      const rotHandle = handles.find((h) => h.id === 'rotate');

      if (topCenter && rotHandle) {
        const p1 = worldToScreen(topCenter.point, viewport);
        const p2 = worldToScreen(rotHandle.point, viewport);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = primary;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      for (const h of handles) {
        const sp = worldToScreen(h.point, viewport);
        if (h.id === 'rotate') {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else if (h.id === 'radius') {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 3.8, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          const size = 8;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(sp.x - size / 2, sp.y - size / 2, size, size);
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sp.x - size / 2, sp.y - size / 2, size, size);
        }
      }

      if (overlay.activeTool === 'select' && !overlay.draftConnector) {
        drawQuickCreateArrows(ctx, s, viewport, accent);
      }
    }
  } else if (selectedShapes.length > 1) {
    for (const s of selectedShapes) {
      const center = worldToScreen(getShapeCenter(s), viewport);
      ctx.save();
      ctx.translate(center.x, center.y);
      if (s.rotation) ctx.rotate(degToRad(s.rotation));
      ctx.strokeStyle = primary;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.strokeRect(
        (-s.w * viewport.zoom) / 2,
        (-s.h * viewport.zoom) / 2,
        s.w * viewport.zoom,
        s.h * viewport.zoom
      );
      ctx.restore();
    }

    const matchingGroup = scene.groups.find(
      (g) =>
        g.childIds.length > 0 &&
        g.childIds.every((cid) => selectedSet.has(cid)) &&
        selectedShapes.every((s) => g.childIds.includes(s.id))
    );
    const isGrouped =
      Boolean(matchingGroup) ||
      scene.groups.some((g) => g.childIds.some((cid) => selectedSet.has(cid)));

    const activePreview = overlay.groupRotationPreview;
    const frameRotation = activePreview
      ? activePreview.rotationDeg
      : (matchingGroup?.rotation ?? 0);
    const frameBounds = activePreview
      ? activePreview.bounds
      : computeOrientedBounds(selectedShapes, frameRotation);

    if (frameBounds) {
      const centerWorld = {
        x: frameBounds.x + frameBounds.w / 2,
        y: frameBounds.y + frameBounds.h / 2,
      };
      const centerScreen = worldToScreen(centerWorld, viewport);
      const mw = frameBounds.w * viewport.zoom;
      const mh = frameBounds.h * viewport.zoom;

      // Draw rotated outer bounding frame (rotates 1:1 with the Group / Multi-Selection!)
      ctx.save();
      ctx.translate(centerScreen.x, centerScreen.y);
      if (frameRotation) ctx.rotate(degToRad(frameRotation));
      if (isGrouped) {
        ctx.fillStyle = isDarkUi
          ? 'rgba(129, 140, 248, 0.05)'
          : 'rgba(79, 70, 229, 0.03)';
        ctx.fillRect(-mw / 2, -mh / 2, mw, mh);
      }
      ctx.strokeStyle = primary;
      ctx.lineWidth = 1.5;
      if (isGrouped) {
        ctx.setLineDash([6, 4]);
      }
      ctx.strokeRect(-mw / 2, -mh / 2, mw, mh);
      ctx.setLineDash([]);
      if (isGrouped) {
        const tagText = 'Group';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(tagText).width + 10;
        const th = 16;
        const tx = -mw / 2;
        const ty = -mh / 2 - th - 4;
        ctx.fillStyle = primary;
        ctx.beginPath();
        ctx.roundRect(tx, ty, tw, th, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tagText, tx + 5, ty + th / 2 + 0.5);
      }
      ctx.restore();

      // 8 proportional resize handles + top rotate handle (aligned to the rotated OBB!)
      const anyUnlocked = selectedShapes.some((s) => !s.locked);
      if (anyUnlocked) {
        ctx.save();
        const groupHandles = getRectResizeHandles(frameBounds, frameRotation);
        const topMid = groupHandles.find((h) => h.id === 'n');
        const rotWorld = getRectRotateHandle(frameBounds, viewport.zoom, frameRotation);
        if (topMid) {
          const p1 = worldToScreen(topMid.point, viewport);
          const p2 = worldToScreen(rotWorld, viewport);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.25;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(p2.x, p2.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        const sz = 8;
        for (const h of groupHandles) {
          const sp = worldToScreen(h.point, viewport);
          ctx.save();
          ctx.translate(sp.x, sp.y);
          if (frameRotation) ctx.rotate(degToRad(frameRotation));
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(-sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.restore();
      }
    }
  }

  // 3. Selected connectors (endpoints + waypoints + segment midpoint add handles)
  for (const conn of selectedConnectors) {
    const res = resolveConnectorGeometry(
      conn,
      scene.shapeMap,
      overlay.routedWaypoints
    );
    if (!res || res.points.length < 2) continue;

    ctx.save();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const p0 = worldToScreen(res.points[0], viewport);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < res.points.length; i++) {
      const sp = worldToScreen(res.points[i], viewport);
      ctx.lineTo(sp.x, sp.y);
    }
    ctx.stroke();

    // Compute label positions so midpoint dots don't clutter active labels
    const activeLabels =
      conn.id !== overlay.editingNodeId && conn.labels
        ? conn.labels
            .filter((l) => Boolean(l.text))
            .map((l) => ({
              label: l,
              worldPos: getPointAtRatio(res.points, l.t),
            }))
        : [];

    // Segment midpoints, manual waypoints, and reconnect handles only appear when a single connector is selected
    if (overlay.selectedIds.length === 1) {
      const mids = getConnectorSegmentMidpoints(res.points);
      for (const m of mids) {
        const obscuredByLabel = activeLabels.some(
          (al) => Math.hypot(m.point.x - al.worldPos.x, m.point.y - al.worldPos.y) < 22
        );
        if (obscuredByLabel) continue;
        const sp = worldToScreen(m.point, viewport);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.7;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Explicit manual waypoints (drag to move, double-click to delete)
      for (const wp of conn.waypoints) {
        const sp = worldToScreen(wp, viewport);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = primary;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Start & End reconnect handles
      for (const endPt of [res.points[0], res.points[res.points.length - 1]]) {
        const sp = worldToScreen(endPt, viewport);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Re-render selected connector labels ABOVE the Layer 3 selection stroke so labels are never crossed out
    if (viewport.zoom >= 0.4 && activeLabels.length > 0) {
      const fontSizeScreen = Math.max(9, 12 * viewport.zoom);
      for (const { label, worldPos } of activeLabels) {
        const sp = worldToScreen(worldPos, viewport);
        drawConnectorLabelPill(
          ctx,
          label.text,
          sp.x,
          sp.y,
          fontSizeScreen,
          label.background !== false,
          primary
        );
      }
    }
    ctx.restore();
  }

  // 4. Draft Connector Preview (while dragging from port or using connector tool)
  if (overlay.draftConnector) {
    const startScreen = worldToScreen(overlay.draftConnector.startPoint, viewport);
    const endScreen = worldToScreen(
      overlay.draftConnector.hoverTarget?.point ?? overlay.draftConnector.currentPoint,
      viewport
    );
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(startScreen.x, startScreen.y);
    ctx.lineTo(endScreen.x, endScreen.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(endScreen.x, endScreen.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }

  // 5. Smart Guides (magenta alignment lines + equal spacing brackets)
  if (overlay.activeGuides.length > 0) {
    ctx.save();
    ctx.strokeStyle = guideColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const g of overlay.activeGuides) {
      if (g.axis === 'x') {
        const a = worldToScreen({ x: g.position, y: g.start }, viewport);
        const b = worldToScreen({ x: g.position, y: g.end }, viewport);
        ctx.moveTo(Math.round(a.x) + 0.5, a.y);
        ctx.lineTo(Math.round(b.x) + 0.5, b.y);
      } else {
        const a = worldToScreen({ x: g.start, y: g.position }, viewport);
        const b = worldToScreen({ x: g.end, y: g.position }, viewport);
        ctx.moveTo(a.x, Math.round(a.y) + 0.5);
        ctx.lineTo(b.x, Math.round(b.y) + 0.5);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  if (overlay.activeSpacings.length > 0) {
    ctx.save();
    ctx.strokeStyle = guideColor;
    ctx.fillStyle = guideColor;
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const sp of overlay.activeSpacings) {
      if (sp.axis === 'x') {
        const a = worldToScreen({ x: sp.from, y: sp.cross }, viewport);
        const b = worldToScreen({ x: sp.to, y: sp.cross }, viewport);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.moveTo(a.x, a.y - 4);
        ctx.lineTo(a.x, a.y + 4);
        ctx.moveTo(b.x, b.y - 4);
        ctx.lineTo(b.x, b.y + 4);
        ctx.stroke();
        const mx = (a.x + b.x) / 2;
        ctx.fillRect(mx - 14, a.y - 16, 28, 13);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(String(sp.distance), mx, a.y - 9.5);
        ctx.fillStyle = guideColor;
      } else {
        const a = worldToScreen({ x: sp.cross, y: sp.from }, viewport);
        const b = worldToScreen({ x: sp.cross, y: sp.to }, viewport);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.moveTo(a.x - 4, a.y);
        ctx.lineTo(a.x + 4, a.y);
        ctx.moveTo(b.x - 4, b.y);
        ctx.lineTo(b.x + 4, b.y);
        ctx.stroke();
        const my = (a.y + b.y) / 2;
        ctx.fillRect(a.x + 4, my - 6.5, 28, 13);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(String(sp.distance), a.x + 18, my);
        ctx.fillStyle = guideColor;
      }
    }
    ctx.restore();
  }

  // 6. Marquee selection box
  if (overlay.marquee) {
    const tl = worldToScreen(
      { x: overlay.marquee.x, y: overlay.marquee.y },
      viewport
    );
    const mw = overlay.marquee.w * viewport.zoom;
    const mh = overlay.marquee.h * viewport.zoom;
    ctx.fillStyle = isDarkUi
      ? 'rgba(124, 131, 255, 0.14)'
      : 'rgba(79, 70, 229, 0.10)';
    ctx.fillRect(tl.x, tl.y, mw, mh);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1;
    ctx.strokeRect(tl.x + 0.5, tl.y + 0.5, mw, mh);
  }

  ctx.restore();
}

function chooseRulerStep(zoom: number): number {
  const candidates = [10, 20, 50, 100, 200, 500, 1000];
  for (const step of candidates) {
    if (step * zoom >= 56) return step;
  }
  return 1000;
}

/**
 * Renders crisp horizontal and vertical rulers with adaptive ticks and cursor guide.
 */
export function renderRulers(
  hCtx: CanvasRenderingContext2D | null,
  vCtx: CanvasRenderingContext2D | null,
  width: number,
  height: number,
  dpr: number,
  viewport: ViewportTransform,
  cursorWorld: Point | null,
  isDarkUi: boolean
): void {
  const bg = isDarkUi ? '#1C1F24' : '#FFFFFF';
  const border = isDarkUi ? '#2B2F36' : '#E3E6EC';
  const tickColor = isDarkUi ? '#6B7280' : '#94A3B8';
  const textColor = isDarkUi ? '#9AA1AE' : '#6B7280';
  const cursorColor = isDarkUi ? '#7C83FF' : '#4F46E5';
  const rulerThickness = 22;
  const majorStep = chooseRulerStep(viewport.zoom);
  const minorStep = majorStep / 5;

  if (hCtx) {
    hCtx.save();
    hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hCtx.fillStyle = bg;
    hCtx.fillRect(0, 0, width, rulerThickness);

    const startWorldX =
      Math.floor(-viewport.offsetX / viewport.zoom / minorStep) * minorStep;
    const endWorldX = (width - viewport.offsetX) / viewport.zoom;

    hCtx.strokeStyle = tickColor;
    hCtx.fillStyle = textColor;
    hCtx.font = '10px "JetBrains Mono", monospace';
    hCtx.textBaseline = 'top';
    hCtx.beginPath();

    for (let wx = startWorldX; wx <= endWorldX; wx += minorStep) {
      const sx = Math.round(wx * viewport.zoom + viewport.offsetX) + 0.5;
      const isMajor = Math.abs(wx % majorStep) < 0.001;
      hCtx.moveTo(sx, isMajor ? 4 : 14);
      hCtx.lineTo(sx, rulerThickness);
      if (isMajor) {
        hCtx.fillText(String(Math.round(wx)), sx + 3, 2);
      }
    }
    hCtx.stroke();

    if (cursorWorld) {
      const cx = Math.round(cursorWorld.x * viewport.zoom + viewport.offsetX) + 0.5;
      hCtx.strokeStyle = cursorColor;
      hCtx.beginPath();
      hCtx.moveTo(cx, 0);
      hCtx.lineTo(cx, rulerThickness);
      hCtx.stroke();
    }

    hCtx.strokeStyle = border;
    hCtx.beginPath();
    hCtx.moveTo(0, rulerThickness - 0.5);
    hCtx.lineTo(width, rulerThickness - 0.5);
    hCtx.stroke();
    hCtx.restore();
  }

  if (vCtx) {
    vCtx.save();
    vCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vCtx.fillStyle = bg;
    vCtx.fillRect(0, 0, rulerThickness, height);

    const startWorldY =
      Math.floor(-viewport.offsetY / viewport.zoom / minorStep) * minorStep;
    const endWorldY = (height - viewport.offsetY) / viewport.zoom;

    vCtx.strokeStyle = tickColor;
    vCtx.fillStyle = textColor;
    vCtx.font = '10px "JetBrains Mono", monospace';
    vCtx.beginPath();

    for (let wy = startWorldY; wy <= endWorldY; wy += minorStep) {
      const sy = Math.round(wy * viewport.zoom + viewport.offsetY) + 0.5;
      const isMajor = Math.abs(wy % majorStep) < 0.001;
      vCtx.moveTo(isMajor ? 4 : 14, sy);
      vCtx.lineTo(rulerThickness, sy);
      if (isMajor) {
        vCtx.save();
        vCtx.translate(11, sy + 3);
        vCtx.rotate(-Math.PI / 2);
        vCtx.textAlign = 'right';
        vCtx.fillText(String(Math.round(wy)), 0, 0);
        vCtx.restore();
      }
    }
    vCtx.stroke();

    if (cursorWorld) {
      const cy = Math.round(cursorWorld.y * viewport.zoom + viewport.offsetY) + 0.5;
      vCtx.strokeStyle = cursorColor;
      vCtx.beginPath();
      vCtx.moveTo(0, cy);
      vCtx.lineTo(rulerThickness, cy);
      vCtx.stroke();
    }

    vCtx.strokeStyle = border;
    vCtx.beginPath();
    vCtx.moveTo(rulerThickness - 0.5, 0);
    vCtx.lineTo(rulerThickness - 0.5, height);
    vCtx.stroke();
    vCtx.restore();
  }
}
