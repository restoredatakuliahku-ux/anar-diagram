import type {
  ConnectorNode,
  ContainerNode,
  FlowForgeDocument,
  Page,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';
import { renderContentLayer } from '@/engine/renderer/multiLayerRenderer';
import { resolveConnectorGeometry, getPointAtRatio } from '@/engine/connectors/connectorGeometry';
import { computeExportRoutedWaypoints } from '@/engine/export/exportRouting';
import { buildShapePathIR } from '@/engine/shapes/shapeRegistry';
import { formatUmlMember, getUmlClassData } from '@/engine/domains/umlClass';
import { getErdEntityData } from '@/engine/domains/erd';
import {
  getSwimlaneData,
  resolveRenderedSwimlaneSizes,
} from '@/engine/domains/swimlane';
import {
  computeSequenceActivations,
  isSequenceLifeline,
  LIFELINE_HEAD_HEIGHT,
} from '@/engine/domains/umlSequence';
import {
  computeImageDrawRect,
  isImageShape,
  resolveShapeImageDataUrl,
  type ImageFitMode,
} from '@/engine/io/assetCache';
import { getShapeAABB, mergeRects } from '@/engine/geometry/geometry';
import { layoutWrappedText } from '@/engine/text/textLayout';

export interface RasterExportOptions {
  format: 'png' | 'jpg';
  scale: 1 | 2 | 4;
  transparentBg?: boolean;
  area?: 'page' | 'selection';
  selectedIds?: string[];
  padding?: number;
}

/**
 * Expands a selection set for export so selecting a Container (e.g. Swimlane)
 * automatically includes its child shapes and internal connectors.
 */
function expandExportSelection(page: Page, selectedIds: string[]): Set<string> {
  const expanded = new Set<string>(selectedIds);
  if (expanded.size === 0) return expanded;

  let changed = true;
  while (changed) {
    changed = false;
    for (const layer of page.layers) {
      if (!layer.visible) continue;
      for (const n of layer.nodes) {
        if (n.hidden) continue;
        if (n.parentId && expanded.has(n.parentId) && !expanded.has(n.id)) {
          expanded.add(n.id);
          changed = true;
        }
      }
    }
  }

  for (const layer of page.layers) {
    if (!layer.visible) continue;
    for (const n of layer.nodes) {
      if (n.hidden || n.kind !== 'connector' || expanded.has(n.id)) continue;
      const fromIn = n.from.kind !== 'free' && expanded.has(n.from.shapeId);
      const toIn = n.to.kind !== 'free' && expanded.has(n.to.shapeId);
      if (fromIn && toIn) expanded.add(n.id);
    }
  }

  return expanded;
}

/**
 * Renders the active page (or selection) to PNG (1x/2x/4x, optional transparent) or JPG via offscreen Canvas 2D.
 */
export async function exportPageToRasterBlob(
  doc: FlowForgeDocument,
  page: Page,
  options: RasterExportOptions
): Promise<Blob> {
  const useSelection =
    options.area === 'selection' && Boolean(options.selectedIds && options.selectedIds.length > 0);
  const pad = options.padding ?? 24;

  let filteredPage = page;
  let viewBox: Rect = {
    x: 0,
    y: 0,
    w: Math.max(1, Math.round(page.size.width)),
    h: Math.max(1, Math.round(page.size.height)),
  };

  if (useSelection && options.selectedIds) {
    const selSet = expandExportSelection(page, options.selectedIds);
    const boxes: Rect[] = [];
    filteredPage = {
      ...page,
      layers: page.layers.map((layer) => ({
        ...layer,
        nodes: layer.nodes.filter((n) => {
          if (!selSet.has(n.id)) return false;
          if (n.kind === 'shape') boxes.push(getShapeAABB(n));
          else if (n.kind === 'container') boxes.push({ x: n.x, y: n.y, w: n.w, h: n.h });
          return true;
        }),
      })),
    };
    const merged = mergeRects(boxes);
    if (merged) {
      viewBox = {
        x: Math.floor(merged.x - pad),
        y: Math.floor(merged.y - pad),
        w: Math.max(100, Math.ceil(merged.w + pad * 2)),
        h: Math.max(80, Math.ceil(merged.h + pad * 2)),
      };
    }
  }

  const width = Math.max(1, Math.round(viewBox.w));
  const height = Math.max(1, Math.round(viewBox.h));
  const scale = options.scale;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for raster export');

  if (options.format === 'jpg' || !options.transparentBg) {
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = doc.theme.pageBackground || '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  const pageDoc: FlowForgeDocument = {
    ...doc,
    activePageId: filteredPage.id,
    pages: doc.pages.map((p) => (p.id === filteredPage.id ? filteredPage : p)),
  };
  const scene = buildFlattenedScene(pageDoc);
  const routedWaypoints = computeExportRoutedWaypoints(
    scene.shapes,
    scene.connectors,
    scene.shapeMap
  );
  renderContentLayer(
    ctx,
    width,
    height,
    scale,
    scene,
    { offsetX: -viewBox.x, offsetY: -viewBox.y, zoom: 1 },
    routedWaypoints,
    false,
    null,
    Boolean(doc.theme.sketchMode)
  );

  const mime = options.format === 'jpg' ? 'image/jpeg' : 'image/png';
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode raster image'));
      },
      mime,
      options.format === 'jpg' ? 0.92 : undefined
    );
  });
}

function parseHexToRgbTuple(hex?: string): [number, number, number] {
  if (!hex || !hex.startsWith('#')) return [0.31, 0.27, 0.9];
  const raw = hex.slice(1);
  const clean =
    raw.length === 3
      ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`
      : raw.slice(0, 6);
  if (clean.length !== 6) return [0.31, 0.27, 0.9];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if ([r, g, b].some((n) => Number.isNaN(n))) return [0.31, 0.27, 0.9];
  return [r, g, b];
}

function parseColorOnWhite(
  colorStr: string | undefined,
  fallbackHex = '#64748B',
  fallbackAlpha = 0.06
): [number, number, number] {
  if (!colorStr || colorStr === 'transparent' || colorStr === 'none') {
    return [1, 1, 1];
  }
  const rgbaMatch = colorStr.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.max(0, Math.min(255, Number(rgbaMatch[1]))) / 255;
    const g = Math.max(0, Math.min(255, Number(rgbaMatch[2]))) / 255;
    const b = Math.max(0, Math.min(255, Number(rgbaMatch[3]))) / 255;
    const a = rgbaMatch[4] !== undefined ? Math.max(0, Math.min(1, Number(rgbaMatch[4]))) : 1;
    return [1 - (1 - r) * a, 1 - (1 - g) * a, 1 - (1 - b) * a];
  }
  if (colorStr.startsWith('#')) {
    const [r, g, b] = parseHexToRgbTuple(colorStr);
    if (colorStr.length === 9) {
      const a = parseInt(colorStr.slice(7, 9), 16) / 255;
      if (!Number.isNaN(a)) {
        return [1 - (1 - r) * a, 1 - (1 - g) * a, 1 - (1 - b) * a];
      }
    }
    return [r, g, b];
  }
  const [r, g, b] = parseHexToRgbTuple(fallbackHex);
  return [
    1 - (1 - r) * fallbackAlpha,
    1 - (1 - g) * fallbackAlpha,
    1 - (1 - b) * fallbackAlpha,
  ];
}

function decodeBase64DataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!m) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { mime: m[1].toLowerCase(), bytes };
  } catch {
    return null;
  }
}

function safePdfText(input: string): string {
  // Standard Helvetica WinAnsi encoding covers ASCII + Latin-1; replace exotic glyphs cleanly
  return input
    .replace(/«/g, '<<')
    .replace(/»/g, '>>')
    .replace(/•/g, '-')
    .replace(/·/g, '-')
    .replace(/[^\x20-\xFF]/g, '?');
}

export interface PdfExportOptions {
  scope: 'active' | 'all';
  area?: 'page' | 'selection';
  selectedIds?: string[];
  padding?: number;
}

/**
 * Generates a true multi-page or single-page Vector PDF via dynamically imported `pdf-lib` (PRD 3.1 & 4.11).
 * Dynamic import keeps initial cold-startup bundle lean (< 2s startup target).
 */
export async function exportDocumentToVectorPdf(
  doc: FlowForgeDocument,
  options: PdfExportOptions = { scope: 'active' }
): Promise<Uint8Array> {
  const { PDFDocument, rgb, degrees, StandardFonts } = await import('pdf-lib');
  const toRgb = (hex?: string) => {
    const [r, g, b] = parseHexToRgbTuple(hex);
    return rgb(r, g, b);
  };
  const toColorOnWhite = (colorStr?: string, fallbackHex = '#64748B', alpha = 0.06) => {
    const [r, g, b] = parseColorOnWhite(colorStr, fallbackHex, alpha);
    return rgb(r, g, b);
  };

  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title || 'Nodo Diagram');
  pdf.setCreator('Nodo Desktop');
  if (doc.altText) pdf.setSubject(doc.altText);

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdf.embedFont(StandardFonts.Courier);
  const fontMonoBold = await pdf.embedFont(StandardFonts.CourierBold);

  const blendTintRgb = (hex: string | undefined, alpha = 0.14) => {
    const [r, g, b] = parseHexToRgbTuple(hex);
    return rgb(1 - (1 - r) * alpha, 1 - (1 - g) * alpha, 1 - (1 - b) * alpha);
  };

  const drawPdfMarker = (
    pdfPage: ReturnType<typeof pdf.addPage>,
    toPdfX: (x: number) => number,
    toPdfY: (y: number, h?: number) => number,
    tip: { x: number; y: number },
    angleRad: number,
    marker: string,
    color: ReturnType<typeof rgb>,
    sw: number
  ) => {
    if (!marker || marker === 'none') return;
    const s = 10;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const pt = (lx: number, ly: number) => ({
      x: toPdfX(tip.x + lx * cos - ly * sin),
      y: toPdfY(tip.y + lx * sin + ly * cos),
    });
    const seg = (x1: number, y1: number, x2: number, y2: number) => {
      pdfPage.drawLine({
        start: pt(x1, y1),
        end: pt(x2, y2),
        color,
        thickness: sw,
      });
    };

    switch (marker) {
      case 'arrow':
      case 'open':
      case 'uml-inheritance': {
        seg(-s, -s * 0.45, 0, 0);
        seg(-s, s * 0.45, 0, 0);
        if (marker !== 'open') {
          seg(-s, -s * 0.45, -s, s * 0.45);
        }
        break;
      }
      case 'diamond':
      case 'uml-aggregation':
      case 'diamond-filled':
      case 'uml-composition': {
        seg(0, 0, -s * 0.7, -s * 0.45);
        seg(-s * 0.7, -s * 0.45, -s * 1.4, 0);
        seg(-s * 1.4, 0, -s * 0.7, s * 0.45);
        seg(-s * 0.7, s * 0.45, 0, 0);
        break;
      }
      case 'circle': {
        const c = pt(-s * 0.45, 0);
        pdfPage.drawCircle({
          x: c.x,
          y: c.y,
          size: s * 0.42,
          color: rgb(1, 1, 1),
          borderColor: color,
          borderWidth: sw,
        });
        break;
      }
      case 'crow-one': {
        seg(-s * 0.45, -s * 0.5, -s * 0.45, s * 0.5);
        seg(-s * 0.85, -s * 0.5, -s * 0.85, s * 0.5);
        break;
      }
      case 'crow-many': {
        seg(-s, 0, 0, -s * 0.55);
        seg(-s, 0, 0, s * 0.55);
        seg(-s, 0, 0, 0);
        break;
      }
      case 'crow-zero-one': {
        seg(-s * 0.4, -s * 0.5, -s * 0.4, s * 0.5);
        const c = pt(-s, 0);
        pdfPage.drawCircle({
          x: c.x,
          y: c.y,
          size: s * 0.35,
          color: rgb(1, 1, 1),
          borderColor: color,
          borderWidth: sw,
        });
        break;
      }
      case 'crow-zero-many': {
        seg(-s * 0.85, 0, 0, -s * 0.55);
        seg(-s * 0.85, 0, 0, s * 0.55);
        const c = pt(-s * 1.25, 0);
        pdfPage.drawCircle({
          x: c.x,
          y: c.y,
          size: s * 0.35,
          color: rgb(1, 1, 1),
          borderColor: color,
          borderWidth: sw,
        });
        break;
      }
    }
  };

  const pagesToExport: Page[] =
    options.scope === 'all'
      ? doc.pages
      : [doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0]].filter(Boolean);

  for (const page of pagesToExport) {
    const useSelection =
      options.scope !== 'all' &&
      options.area === 'selection' &&
      Boolean(options.selectedIds && options.selectedIds.length > 0);
    const selSet =
      useSelection && options.selectedIds
        ? expandExportSelection(page, options.selectedIds)
        : null;

    const shapes: ShapeNode[] = [];
    const containers: ContainerNode[] = [];
    const connectors: ConnectorNode[] = [];
    const shapeMap = new Map<string, ShapeNode>();

    for (const layer of page.layers) {
      if (!layer.visible) continue;
      for (const n of layer.nodes) {
        if (n.hidden) continue;
        if (selSet && !selSet.has(n.id)) continue;
        if (n.kind === 'shape') {
          shapes.push(n);
          shapeMap.set(n.id, n);
        } else if (n.kind === 'container') {
          containers.push(n);
        } else if (n.kind === 'connector') {
          connectors.push(n);
        }
      }
    }

    let originX = 0;
    let originY = 0;
    let pw = Math.max(200, page.size.width);
    let ph = Math.max(200, page.size.height);

    if (useSelection && (shapes.length > 0 || containers.length > 0)) {
      const pad = options.padding ?? 24;
      const merged = mergeRects([
        ...shapes.map((s) => getShapeAABB(s)),
        ...containers.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
      ]);
      if (merged) {
        originX = merged.x - pad;
        originY = merged.y - pad;
        pw = Math.max(200, merged.w + pad * 2);
        ph = Math.max(160, merged.h + pad * 2);
      }
    }

    const pdfPage = pdf.addPage([pw, ph]);
    const toPdfX = (x: number) => x - originX;
    const toPdfY = (y: number, h = 0) => ph - (y - originY) - h;

    // Page background
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: pw,
      height: ph,
      color: toRgb(doc.theme.pageBackground || '#FFFFFF'),
    });

    const routedWaypoints = computeExportRoutedWaypoints(shapes, connectors, shapeMap);

    // 1. Containers (sorted outer-to-inner; full parity for Swimlane, UML Package, Fragment, Boundary, Subnet, Frame)
    const sortedContainers = [...containers].sort((a, b) => b.w * b.h - a.w * a.h);
    for (const c of sortedContainers) {
      const strokeHex = c.style.stroke ?? '#64748B';
      const strokeRgb = toRgb(strokeHex);
      const sw = c.style.strokeWidth ?? 1.5;
      const borderDashArray =
        c.style.strokeDash === 'dashed'
          ? [6, 4]
          : c.style.strokeDash === 'dotted'
            ? [2, 3]
            : undefined;

      if (c.containerType === 'swimlane') {
        const swData = getSwimlaneData(c);
        if (swData) {
          const titleBarH = 28;
          const laneSizes = resolveRenderedSwimlaneSizes(c, swData);

          // Outer white container backdrop
          pdfPage.drawRectangle({
            x: toPdfX(c.x),
            y: toPdfY(c.y, c.h),
            width: c.w,
            height: c.h,
            color: rgb(1, 1, 1),
            borderColor: strokeRgb,
            borderWidth: sw,
          });

          if (swData.orientation === 'horizontal') {
            // Top title bar
            pdfPage.drawRectangle({
              x: toPdfX(c.x),
              y: toPdfY(c.y, titleBarH),
              width: c.w,
              height: titleBarH,
              color: blendTintRgb(strokeHex, 0.1),
              borderColor: strokeRgb,
              borderWidth: sw,
            });
            if (c.title) {
              const tSafe = safePdfText(c.title);
              const tw = fontBold.widthOfTextAtSize(tSafe, 12);
              pdfPage.drawText(tSafe, {
                x: toPdfX(c.x + (c.w - tw) / 2),
                y: toPdfY(c.y + titleBarH / 2 + 4),
                size: 12,
                font: fontBold,
                color: rgb(0.11, 0.12, 0.15),
              });
            }

            // Horizontal lanes + rotated left header labels
            let curY = c.y + titleBarH;
            for (let i = 0; i < swData.lanes.length; i++) {
              const lane = swData.lanes[i];
              const lh = laneSizes[i] ?? Math.max(64, lane.size);
              const laneBg = toColorOnWhite(lane.tint, strokeHex, 0.04);
              pdfPage.drawRectangle({
                x: toPdfX(c.x),
                y: toPdfY(curY, lh),
                width: c.w,
                height: lh,
                color: laneBg,
                borderColor: strokeRgb,
                borderWidth: sw,
              });
              pdfPage.drawRectangle({
                x: toPdfX(c.x),
                y: toPdfY(curY, lh),
                width: swData.headerSize,
                height: lh,
                color: blendTintRgb(strokeHex, 0.08),
                borderColor: strokeRgb,
                borderWidth: sw,
              });
              if (lane.title) {
                const lSafe = safePdfText(lane.title);
                const lFontSize = 11;
                const lW = fontBold.widthOfTextAtSize(lSafe, lFontSize);
                // Vertical bottom-to-top text rotated +90° CCW in PDF coordinates (matches Canvas -90°)
                pdfPage.drawText(lSafe, {
                  x: toPdfX(c.x + swData.headerSize / 2 + lFontSize * 0.35),
                  y: toPdfY(curY + lh / 2 + lW / 2),
                  size: lFontSize,
                  font: fontBold,
                  color: rgb(0.11, 0.12, 0.15),
                  rotate: degrees(90),
                });
              }
              curY += lh;
            }
          } else {
            // Vertical swimlane (optional top title bar + side-by-side columns)
            const hasTitle = Boolean(c.title && c.title.trim());
            const topOffset = hasTitle ? titleBarH : 0;
            if (hasTitle) {
              pdfPage.drawRectangle({
                x: toPdfX(c.x),
                y: toPdfY(c.y, titleBarH),
                width: c.w,
                height: titleBarH,
                color: blendTintRgb(strokeHex, 0.1),
                borderColor: strokeRgb,
                borderWidth: sw,
              });
              const tSafe = safePdfText(c.title!);
              const tw = fontBold.widthOfTextAtSize(tSafe, 12);
              pdfPage.drawText(tSafe, {
                x: toPdfX(c.x + (c.w - tw) / 2),
                y: toPdfY(c.y + titleBarH / 2 + 4),
                size: 12,
                font: fontBold,
                color: rgb(0.11, 0.12, 0.15),
              });
            }

            const bodyH = Math.max(60, c.h - topOffset);
            let curX = c.x;
            for (let i = 0; i < swData.lanes.length; i++) {
              const lane = swData.lanes[i];
              const lw = laneSizes[i] ?? Math.max(80, lane.size);
              const laneBg = toColorOnWhite(lane.tint, strokeHex, 0.04);
              pdfPage.drawRectangle({
                x: toPdfX(curX),
                y: toPdfY(c.y + topOffset, bodyH),
                width: lw,
                height: bodyH,
                color: laneBg,
                borderColor: strokeRgb,
                borderWidth: sw,
              });
              pdfPage.drawRectangle({
                x: toPdfX(curX),
                y: toPdfY(c.y + topOffset, swData.headerSize),
                width: lw,
                height: swData.headerSize,
                color: blendTintRgb(strokeHex, 0.1),
                borderColor: strokeRgb,
                borderWidth: sw,
              });
              if (lane.title) {
                const lSafe = safePdfText(lane.title);
                const lW = fontBold.widthOfTextAtSize(lSafe, 11.5);
                pdfPage.drawText(lSafe, {
                  x: toPdfX(curX + (lw - lW) / 2),
                  y: toPdfY(c.y + topOffset + swData.headerSize / 2 + 4),
                  size: 11.5,
                  font: fontBold,
                  color: rgb(0.11, 0.12, 0.15),
                });
              }
              curX += lw;
            }
          }
          continue;
        }
      }

      if (c.containerType === 'uml-package') {
        const tabW = Math.min(c.w * 0.55, Math.max(96, (c.title?.length ?? 7) * 8 + 20));
        const tabH = 24;
        const pkgFill = toColorOnWhite(c.style.fill, strokeHex, 0.05);
        pdfPage.drawRectangle({
          x: toPdfX(c.x),
          y: toPdfY(c.y, tabH),
          width: tabW,
          height: tabH,
          color: pkgFill,
          borderColor: strokeRgb,
          borderWidth: sw,
          borderDashArray,
        });
        pdfPage.drawRectangle({
          x: toPdfX(c.x),
          y: toPdfY(c.y + tabH, Math.max(20, c.h - tabH)),
          width: c.w,
          height: Math.max(20, c.h - tabH),
          color: pkgFill,
          borderColor: strokeRgb,
          borderWidth: sw,
          borderDashArray,
        });
        if (c.title) {
          pdfPage.drawText(safePdfText(c.title), {
            x: toPdfX(c.x + 8),
            y: toPdfY(c.y + 16),
            size: 11,
            font: fontBold,
            color: rgb(0.11, 0.12, 0.15),
          });
        }
        continue;
      }

      if (c.containerType === 'uml-fragment') {
        const op = String((c.data?.operator as string | undefined) ?? c.title ?? 'alt');
        const guard = String((c.data?.guard as string | undefined) ?? '');
        const tabW = Math.max(52, op.length * 9 + 24);
        const tabH = 24;
        pdfPage.drawRectangle({
          x: toPdfX(c.x),
          y: toPdfY(c.y, c.h),
          width: c.w,
          height: c.h,
          color: toColorOnWhite(c.style.fill, strokeHex, 0.04),
          borderColor: strokeRgb,
          borderWidth: sw,
          borderDashArray,
        });
        // Pentagon operator tab
        const pentD = `M 0 0 H ${tabW} V ${tabH - 8} L ${tabW - 8} ${tabH} H 0 Z`;
        try {
          pdfPage.drawSvgPath(pentD, {
            x: toPdfX(c.x),
            y: toPdfY(c.y),
            color: rgb(1, 1, 1),
            borderColor: strokeRgb,
            borderWidth: sw,
          });
        } catch {
          pdfPage.drawRectangle({
            x: toPdfX(c.x),
            y: toPdfY(c.y, tabH),
            width: tabW,
            height: tabH,
            color: rgb(1, 1, 1),
            borderColor: strokeRgb,
            borderWidth: sw,
          });
        }
        pdfPage.drawText(safePdfText(op), {
          x: toPdfX(c.x + 8),
          y: toPdfY(c.y + 16),
          size: 10.5,
          font: fontMonoBold,
          color: strokeRgb,
        });
        if (guard) {
          pdfPage.drawText(safePdfText(guard), {
            x: toPdfX(c.x + tabW + 10),
            y: toPdfY(c.y + 16),
            size: 10.5,
            font: fontMono,
            color: toRgb('#475569'),
          });
        }
        continue;
      }

      // Use Case Boundary, Network Subnet, Frame Container
      pdfPage.drawRectangle({
        x: toPdfX(c.x),
        y: toPdfY(c.y, c.h),
        width: c.w,
        height: c.h,
        color: toColorOnWhite(c.style.fill, strokeHex, 0.05),
        borderColor: strokeRgb,
        borderWidth: sw,
        borderDashArray,
      });
      if (c.title) {
        const tSafe = safePdfText(c.title);
        const tw = fontBold.widthOfTextAtSize(tSafe, 11.5);
        const tx =
          c.containerType === 'uml-boundary'
            ? toPdfX(c.x + (c.w - tw) / 2)
            : toPdfX(c.x + 10);
        pdfPage.drawText(tSafe, {
          x: tx,
          y: toPdfY(c.y + 18),
          size: 11.5,
          font: fontBold,
          color: strokeRgb,
        });
      }
    }

    // Helper to draw a shape (so `textbox` shapes can be deferred above connectors cleanly)
    const drawShapePdf = async (s: ShapeNode) => {
      const strokeHex =
        s.style.stroke && s.style.stroke !== 'transparent' ? s.style.stroke : undefined;
      const borderWidth = s.style.strokeWidth ?? 1.5;
      const borderColor = strokeHex && borderWidth > 0 ? toRgb(strokeHex) : undefined;
      const fillColor =
        s.style.fill && s.style.fillType !== 'none' && s.style.fill !== 'transparent'
          ? toRgb(s.style.fill)
          : undefined;
      const ir = buildShapePathIR(s);

      // Embedded PNG / JPEG image shapes
      const isImg = isImageShape(s);
      const imgDataUrl = isImg ? resolveShapeImageDataUrl(s) : null;
      let drewRasterImage = false;
      if (imgDataUrl) {
        const decoded = decodeBase64DataUrl(imgDataUrl);
        if (decoded && (decoded.mime.includes('png') || decoded.mime.includes('jpeg') || decoded.mime.includes('jpg'))) {
          try {
            const embedded = decoded.mime.includes('png')
              ? await pdf.embedPng(decoded.bytes)
              : await pdf.embedJpg(decoded.bytes);
            const fit =
              ((s.data as Record<string, unknown> | undefined)?.imageFit as ImageFitMode) ??
              'contain';
            const drawRect = computeImageDrawRect(
              embedded.width,
              embedded.height,
              s.w,
              s.h,
              fit
            );
            pdfPage.drawImage(embedded, {
              x: toPdfX(s.x + s.w / 2 + drawRect.x),
              y: toPdfY(s.y + s.h / 2 + drawRect.y, drawRect.h),
              width: drawRect.w,
              height: drawRect.h,
            });
            if (borderColor) {
              pdfPage.drawRectangle({
                x: toPdfX(s.x),
                y: toPdfY(s.y, s.h),
                width: s.w,
                height: s.h,
                borderColor,
                borderWidth,
              });
            }
            drewRasterImage = true;
          } catch {
            // Fall through to outline placeholder if image format cannot be embedded
          }
        }
      }

      if (!drewRasterImage) {
        if (ir.subLayers && ir.subLayers.length > 0) {
          for (const sl of ir.subLayers) {
            const slFill =
              sl.fill === 'none' || !sl.closed
                ? undefined
                : sl.fill && sl.fill !== 'inherit'
                  ? toRgb(sl.fill)
                  : fillColor;
            const slStroke =
              sl.stroke === 'none'
                ? undefined
                : sl.stroke && sl.stroke !== 'inherit'
                  ? toRgb(sl.stroke)
                  : borderColor;
            const slSw = sl.strokeWidth ?? borderWidth;
            try {
              pdfPage.drawSvgPath(sl.d, {
                x: toPdfX(s.x + s.w / 2),
                y: toPdfY(s.y + s.h / 2),
                color: slFill,
                borderColor: slStroke,
                borderWidth: slStroke ? slSw : 0,
              });
            } catch {
              // ignore unsupported sub-layer path
            }
          }
        } else {
          try {
            pdfPage.drawSvgPath(ir.outline, {
              x: toPdfX(s.x + s.w / 2),
              y: toPdfY(s.y + s.h / 2),
              color: fillColor,
              borderColor,
              borderWidth: borderColor ? borderWidth : 0,
            });
          } catch {
            pdfPage.drawRectangle({
              x: toPdfX(s.x),
              y: toPdfY(s.y, s.h),
              width: s.w,
              height: s.h,
              color: fillColor,
              borderColor,
              borderWidth: borderColor ? borderWidth : 0,
            });
          }
        }
      }

      const umlClass = getUmlClassData(s);
      const erdData = getErdEntityData(s);

      if (umlClass) {
        const headerH = umlClass.stereotype === 'class' ? 36 : 48;
        const accentHex = strokeHex ?? '#4F46E5';
        const accentRgb = toRgb(accentHex);
        pdfPage.drawRectangle({
          x: toPdfX(s.x + 1),
          y: toPdfY(s.y + 1, headerH - 1),
          width: Math.max(0, s.w - 2),
          height: headerH - 1,
          color: blendTintRgb(accentHex, 0.12),
        });
        pdfPage.drawLine({
          start: { x: toPdfX(s.x), y: toPdfY(s.y + headerH) },
          end: { x: toPdfX(s.x + s.w), y: toPdfY(s.y + headerH) },
          color: accentRgb,
          thickness: 1,
        });
        const titleSafe = safePdfText(umlClass.className);
        const titleW = fontBold.widthOfTextAtSize(titleSafe, 12);
        if (umlClass.stereotype !== 'class') {
          const stereoSafe = safePdfText(`<<${umlClass.stereotype}>>`);
          const stereoW = fontMono.widthOfTextAtSize(stereoSafe, 9);
          pdfPage.drawText(stereoSafe, {
            x: toPdfX(s.x + (s.w - stereoW) / 2),
            y: toPdfY(s.y + 17),
            size: 9,
            font: fontMono,
            color: accentRgb,
          });
          pdfPage.drawText(titleSafe, {
            x: toPdfX(s.x + (s.w - titleW) / 2),
            y: toPdfY(s.y + 36),
            size: 12,
            font: fontBold,
            color: rgb(0.11, 0.12, 0.15),
          });
        } else {
          pdfPage.drawText(titleSafe, {
            x: toPdfX(s.x + (s.w - titleW) / 2),
            y: toPdfY(s.y + 22),
            size: 12,
            font: fontBold,
            color: rgb(0.11, 0.12, 0.15),
          });
        }

        let cursorY = s.y + headerH;
        if (umlClass.showAttributes) {
          umlClass.attributes.forEach((a, idx) => {
            pdfPage.drawText(safePdfText(formatUmlMember(a, false)), {
              x: toPdfX(s.x + 8),
              y: toPdfY(cursorY + 17 + idx * 20),
              size: 9.5,
              font: fontMono,
              color: rgb(0.11, 0.12, 0.15),
            });
          });
          cursorY += Math.max(1, umlClass.attributes.length) * 20 + 10;
          if (umlClass.showMethods) {
            pdfPage.drawLine({
              start: { x: toPdfX(s.x), y: toPdfY(cursorY) },
              end: { x: toPdfX(s.x + s.w), y: toPdfY(cursorY) },
              color: accentRgb,
              thickness: 1,
            });
          }
        }
        if (umlClass.showMethods) {
          umlClass.methods.forEach((m, idx) => {
            pdfPage.drawText(safePdfText(formatUmlMember(m, true)), {
              x: toPdfX(s.x + 8),
              y: toPdfY(cursorY + 17 + idx * 20),
              size: 9.5,
              font: fontMono,
              color: rgb(0.11, 0.12, 0.15),
            });
          });
        }
      } else if (erdData) {
        const headerH = 34;
        const rowH = 22;
        const accentHex = strokeHex ?? '#0EA5E9';
        const accentRgb = toRgb(accentHex);

        pdfPage.drawRectangle({
          x: toPdfX(s.x + 1),
          y: toPdfY(s.y + 1, headerH - 1),
          width: Math.max(0, s.w - 2),
          height: headerH - 1,
          color: blendTintRgb(accentHex, 0.16),
        });
        pdfPage.drawLine({
          start: { x: toPdfX(s.x), y: toPdfY(s.y + headerH) },
          end: { x: toPdfX(s.x + s.w), y: toPdfY(s.y + headerH) },
          color: accentRgb,
          thickness: 1,
        });

        const tableSafe = safePdfText(erdData.tableName);
        const tableW = fontMonoBold.widthOfTextAtSize(tableSafe, 11.5);
        pdfPage.drawText(tableSafe, {
          x: toPdfX(s.x + (s.w - tableW) / 2),
          y: toPdfY(s.y + headerH / 2 + 4),
          size: 11.5,
          font: fontMonoBold,
          color: rgb(0.11, 0.12, 0.15),
        });

        erdData.columns.forEach((col, i) => {
          const cy = s.y + headerH + 4 + i * rowH + rowH / 2;
          let nameX = s.x + 8;

          if (col.isPk) {
            pdfPage.drawRectangle({
              x: toPdfX(nameX),
              y: toPdfY(cy + 7),
              width: 22,
              height: 14,
              color: toRgb('#FEF3C7'),
            });
            const pkW = fontMonoBold.widthOfTextAtSize('PK', 7.5);
            pdfPage.drawText('PK', {
              x: toPdfX(nameX + (22 - pkW) / 2),
              y: toPdfY(cy + 2.8),
              size: 7.5,
              font: fontMonoBold,
              color: toRgb('#B45309'),
            });
            nameX += 26;
          } else if (col.isFk) {
            pdfPage.drawRectangle({
              x: toPdfX(nameX),
              y: toPdfY(cy + 7),
              width: 22,
              height: 14,
              color: toRgb('#E0F2FE'),
            });
            const fkW = fontMonoBold.widthOfTextAtSize('FK', 7.5);
            pdfPage.drawText('FK', {
              x: toPdfX(nameX + (22 - fkW) / 2),
              y: toPdfY(cy + 2.8),
              size: 7.5,
              font: fontMonoBold,
              color: toRgb('#0369A1'),
            });
            nameX += 26;
          }

          pdfPage.drawText(safePdfText(col.name), {
            x: toPdfX(nameX),
            y: toPdfY(cy + 3.5),
            size: 9.8,
            font: col.isPk ? fontMonoBold : fontMono,
            color: rgb(0.11, 0.12, 0.15),
          });

          const dtSafe = safePdfText(col.dataType);
          const dtW = fontMono.widthOfTextAtSize(dtSafe, 9);
          pdfPage.drawText(dtSafe, {
            x: toPdfX(s.x + s.w - 8 - dtW),
            y: toPdfY(cy + 3.2),
            size: 9,
            font: fontMono,
            color: toRgb('#64748B'),
          });
        });
      }

      // Draw detail strokes (e.g. erd-weak-entity, cylinder rim, CCTV/PABX/Machine glyphs, flow-final X, lifeline stem)
      if (!drewRasterImage && ir.details && borderColor) {
        for (const d of ir.details) {
          try {
            pdfPage.drawSvgPath(d, {
              x: toPdfX(s.x + s.w / 2),
              y: toPdfY(s.y + s.h / 2),
              borderColor,
              borderWidth,
            });
          } catch {
            // ignore unsupported sub-path
          }
        }
      }

      if (!umlClass && !erdData && s.text?.content) {
        const fontSize = Math.max(6, Math.min(120, s.text.fontSize ?? 13));
        const font = s.text.fontWeight === 'bold' ? fontBold : fontRegular;
        const txtColor = toRgb(s.text.color ?? '#1B1F27');

        if (s.shapeType === 'uml-lifeline') {
          const safe = safePdfText(s.text.content);
          const textW = font.widthOfTextAtSize(safe, fontSize);
          pdfPage.drawText(safe, {
            x: toPdfX(s.x + (s.w - textW) / 2),
            y: toPdfY(s.y + LIFELINE_HEAD_HEIGHT / 2 + fontSize * 0.34),
            size: fontSize,
            font,
            color: txtColor,
          });
        } else {
          const padX = 10;
          const padY = 8;
          const maxW = Math.max(16, s.w - padX * 2);
          const layout = layoutWrappedText(s.text.content, maxW, s.text, (str) =>
            font.widthOfTextAtSize(safePdfText(str), fontSize)
          );
          const alignH = s.text.alignH ?? 'center';
          const alignV = s.text.alignV ?? 'middle';
          let firstCenterY: number;
          if (alignV === 'top') {
            firstCenterY = s.y + padY + layout.lineHeight / 2;
          } else if (alignV === 'bottom') {
            firstCenterY = s.y + s.h - padY - layout.totalHeight + layout.lineHeight / 2;
          } else {
            firstCenterY = s.y + s.h / 2 - layout.totalHeight / 2 + layout.lineHeight / 2;
          }
          layout.lines.forEach((ln, idx) => {
            const safe = safePdfText(ln.text);
            if (!safe) return;
            const textW = font.widthOfTextAtSize(safe, fontSize);
            const xPos =
              alignH === 'left'
                ? s.x + padX
                : alignH === 'right'
                  ? s.x + s.w - padX - textW
                  : s.x + (s.w - textW) / 2;
            const worldCenterY = firstCenterY + idx * layout.lineHeight;
            pdfPage.drawText(safe, {
              x: toPdfX(xPos),
              y: toPdfY(worldCenterY) - fontSize * 0.34,
              size: fontSize,
              font,
              color: txtColor,
            });
          });
        }
      }
    };

    // 2. Shapes (defer `textbox` above connectors)
    const deferredTextboxes: ShapeNode[] = [];
    for (const s of shapes) {
      if (s.shapeType === 'textbox') {
        deferredTextboxes.push(s);
      } else {
        await drawShapePdf(s);
      }
    }

    // 2b. UML Sequence Activation Bars
    if (shapes.some((s) => isSequenceLifeline(s))) {
      const bars = computeSequenceActivations(shapes, connectors);
      for (const bar of bars) {
        const barH = Math.max(8, bar.endY - bar.startY);
        pdfPage.drawRectangle({
          x: toPdfX(bar.x),
          y: toPdfY(bar.startY, barH),
          width: bar.width,
          height: barH,
          color: toRgb('#EEF0FF'),
          borderColor: toRgb('#4F46E5'),
          borderWidth: 1.25,
        });
      }
    }

    // 3. Connectors (obstacle-avoiding routing, dashArray, markers, & label knockout pills)
    const deferredPdfLabels: Array<{ text: string; x: number; y: number; withBg: boolean }> = [];
    for (const conn of connectors) {
      const res = resolveConnectorGeometry(conn, shapeMap, routedWaypoints);
      if (!res || res.points.length < 2) continue;
      const strokeColor = toRgb(conn.style.stroke ?? '#64748B');
      const thickness = conn.style.strokeWidth ?? 1.5;
      const dashArray =
        conn.style.strokeDash === 'dashed'
          ? [6, 4]
          : conn.style.strokeDash === 'dotted'
            ? [2, 3]
            : undefined;

      for (let i = 1; i < res.points.length; i++) {
        pdfPage.drawLine({
          start: { x: toPdfX(res.points[i - 1].x), y: toPdfY(res.points[i - 1].y) },
          end: { x: toPdfX(res.points[i].x), y: toPdfY(res.points[i].y) },
          color: strokeColor,
          thickness,
          dashArray,
        });
      }

      const pts = res.points;
      if (conn.arrowEnd && conn.arrowEnd !== 'none') {
        const tip = pts[pts.length - 1];
        const prev = res.isCurved && res.bezier ? res.bezier[2] : pts[pts.length - 2];
        drawPdfMarker(
          pdfPage,
          toPdfX,
          toPdfY,
          tip,
          Math.atan2(tip.y - prev.y, tip.x - prev.x),
          conn.arrowEnd,
          strokeColor,
          thickness
        );
      }
      if (conn.arrowStart && conn.arrowStart !== 'none') {
        const tip = pts[0];
        const next = res.isCurved && res.bezier ? res.bezier[1] : pts[1];
        drawPdfMarker(
          pdfPage,
          toPdfX,
          toPdfY,
          tip,
          Math.atan2(tip.y - next.y, tip.x - next.x),
          conn.arrowStart,
          strokeColor,
          thickness
        );
      }

      if (conn.labels) {
        for (const lbl of conn.labels) {
          if (!lbl.text) continue;
          const pos = getPointAtRatio(pts, lbl.t);
          deferredPdfLabels.push({
            text: lbl.text,
            x: pos.x,
            y: pos.y,
            withBg: lbl.background !== false,
          });
        }
      }
    }

    for (const item of deferredPdfLabels) {
      const lines = item.text.replace(/\r\n/g, '\n').split('\n');
      const lineH = 14;
      const maxW = Math.max(
        16,
        ...lines.map((ln) => fontRegular.widthOfTextAtSize(safePdfText(ln), 10))
      );
      const pillW = maxW + 10;
      const pillH = lines.length * lineH + 6;
      if (item.withBg) {
        pdfPage.drawRectangle({
          x: toPdfX(item.x - pillW / 2),
          y: toPdfY(item.y + pillH / 2),
          width: pillW,
          height: pillH,
          color: rgb(1, 1, 1),
        });
      }
      const firstY = item.y - ((lines.length - 1) * lineH) / 2;
      lines.forEach((ln, idx) => {
        const safe = safePdfText(ln);
        const w = fontRegular.widthOfTextAtSize(safe, 10);
        pdfPage.drawText(safe, {
          x: toPdfX(item.x - w / 2),
          y: toPdfY(firstY + idx * lineH + 3.5),
          size: 10,
          font: fontRegular,
          color: rgb(0.11, 0.12, 0.15),
        });
      });
    }

    // 4. Deferred floating textboxes above connectors
    for (const tb of deferredTextboxes) {
      await drawShapePdf(tb);
    }
  }

  return pdf.save();
}

export interface PrintTile {
  row: number;
  col: number;
  viewportRect: Rect;
}

/**
 * Computes multi-page print tile coordinates for large diagrams (PRD 4.11 Print Tiling).
 */
export function computePrintTiles(
  contentBounds: Rect,
  paperWidth: number,
  paperHeight: number,
  scale = 1
): { rows: number; cols: number; tiles: PrintTile[] } {
  const safeScale = Math.max(0.1, scale);
  const tileW = paperWidth / safeScale;
  const tileH = paperHeight / safeScale;
  const cols = Math.max(1, Math.ceil(contentBounds.w / tileW));
  const rows = Math.max(1, Math.ceil(contentBounds.h / tileH));
  const tiles: PrintTile[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles.push({
        row: r,
        col: c,
        viewportRect: {
          x: contentBounds.x + c * tileW,
          y: contentBounds.y + r * tileH,
          w: tileW,
          h: tileH,
        },
      });
    }
  }

  return { rows, cols, tiles };
}
