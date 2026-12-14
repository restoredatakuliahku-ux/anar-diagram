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
import { layoutWrappedText } from '@/engine/text/textLayout';

export interface RasterExportOptions {
  format: 'png' | 'jpg';
  scale: 1 | 2 | 4;
  transparentBg?: boolean;
}

/**
 * Renders the active page to PNG (1x/2x/4x, optional transparent) or JPG via offscreen Canvas 2D.
 */
export async function exportPageToRasterBlob(
  doc: FlowForgeDocument,
  page: Page,
  options: RasterExportOptions
): Promise<Blob> {
  const width = Math.max(1, Math.round(page.size.width));
  const height = Math.max(1, Math.round(page.size.height));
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

  const pageDoc: FlowForgeDocument = { ...doc, activePageId: page.id };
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
    { offsetX: 0, offsetY: 0, zoom: 1 },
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
  const clean = hex.slice(1, 7);
  if (clean.length !== 6) return [0.31, 0.27, 0.9];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if ([r, g, b].some((n) => Number.isNaN(n))) return [0.31, 0.27, 0.9];
  return [r, g, b];
}

function safePdfText(input: string): string {
  // Standard Helvetica WinAnsi encoding covers ASCII + Latin-1; replace exotic glyphs cleanly
  return input
    .replace(/«/g, '<<')
    .replace(/»/g, '>>')
    .replace(/•/g, '-')
    .replace(/[^\x20-\xFF]/g, '?');
}

export interface PdfExportOptions {
  scope: 'active' | 'all';
}

/**
 * Generates a true multi-page or single-page Vector PDF via dynamically imported `pdf-lib` (PRD 3.1 & 4.11).
 * Dynamic import keeps initial cold-startup bundle lean (< 2s startup target).
 */
export async function exportDocumentToVectorPdf(
  doc: FlowForgeDocument,
  options: PdfExportOptions = { scope: 'active' }
): Promise<Uint8Array> {
  const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
  const toRgb = (hex?: string) => {
    const [r, g, b] = parseHexToRgbTuple(hex);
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
      x: tip.x + lx * cos - ly * sin,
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
    const pw = Math.max(200, page.size.width);
    const ph = Math.max(200, page.size.height);
    const pdfPage = pdf.addPage([pw, ph]);

    // Convert canvas Y (top-down) to PDF Y (bottom-up)
    const toPdfY = (y: number, h = 0) => ph - y - h;

    // Page background
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: pw,
      height: ph,
      color: toRgb(doc.theme.pageBackground || '#FFFFFF'),
    });

    const shapes: ShapeNode[] = [];
    const containers: ContainerNode[] = [];
    const connectors: ConnectorNode[] = [];
    const shapeMap = new Map<string, ShapeNode>();

    for (const layer of page.layers) {
      if (!layer.visible) continue;
      for (const n of layer.nodes) {
        if (n.hidden) continue;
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

    const routedWaypoints = computeExportRoutedWaypoints(shapes, connectors, shapeMap);

    // 1. Containers
    for (const c of containers) {
      pdfPage.drawRectangle({
        x: c.x,
        y: toPdfY(c.y, c.h),
        width: c.w,
        height: c.h,
        borderColor: toRgb(c.style.stroke ?? '#64748B'),
        borderWidth: c.style.strokeWidth ?? 1.2,
      });
      if (c.title) {
        pdfPage.drawText(safePdfText(c.title), {
          x: c.x + 8,
          y: toPdfY(c.y, 18),
          size: 11,
          font: fontBold,
          color: toRgb(c.style.stroke ?? '#1B1F27'),
        });
      }
    }

    // 2. Shapes via Shared Path IR + pixel-consistent ERD / UML tables
    for (const s of shapes) {
      const strokeHex = s.style.stroke && s.style.stroke !== 'transparent' ? s.style.stroke : undefined;
      const borderWidth = s.style.strokeWidth ?? 1.5;
      const borderColor = strokeHex && borderWidth > 0 ? toRgb(strokeHex) : undefined;
      const fillColor =
        s.style.fill && s.style.fillType !== 'none' && s.style.fill !== 'transparent'
          ? toRgb(s.style.fill)
          : undefined;
      const ir = buildShapePathIR(s);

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
              x: s.x + s.w / 2,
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
            x: s.x + s.w / 2,
            y: toPdfY(s.y + s.h / 2),
            color: fillColor,
            borderColor,
            borderWidth: borderColor ? borderWidth : 0,
          });
        } catch {
          pdfPage.drawRectangle({
            x: s.x,
            y: toPdfY(s.y, s.h),
            width: s.w,
            height: s.h,
            color: fillColor,
            borderColor,
            borderWidth: borderColor ? borderWidth : 0,
          });
        }
      }

      const umlClass = getUmlClassData(s);
      const erdData = getErdEntityData(s);

      if (umlClass) {
        const headerH = umlClass.stereotype === 'class' ? 36 : 48;
        const accentHex = strokeHex ?? '#4F46E5';
        const accentRgb = toRgb(accentHex);
        pdfPage.drawRectangle({
          x: s.x + 1,
          y: toPdfY(s.y + 1, headerH - 1),
          width: Math.max(0, s.w - 2),
          height: headerH - 1,
          color: blendTintRgb(accentHex, 0.12),
        });
        pdfPage.drawLine({
          start: { x: s.x, y: toPdfY(s.y + headerH) },
          end: { x: s.x + s.w, y: toPdfY(s.y + headerH) },
          color: accentRgb,
          thickness: 1,
        });
        const titleSafe = safePdfText(umlClass.className);
        const titleW = fontBold.widthOfTextAtSize(titleSafe, 12);
        if (umlClass.stereotype !== 'class') {
          const stereoSafe = safePdfText(`<<${umlClass.stereotype}>>`);
          const stereoW = fontMono.widthOfTextAtSize(stereoSafe, 9);
          pdfPage.drawText(stereoSafe, {
            x: s.x + (s.w - stereoW) / 2,
            y: toPdfY(s.y + 17),
            size: 9,
            font: fontMono,
            color: accentRgb,
          });
          pdfPage.drawText(titleSafe, {
            x: s.x + (s.w - titleW) / 2,
            y: toPdfY(s.y + 36),
            size: 12,
            font: fontBold,
            color: rgb(0.11, 0.12, 0.15),
          });
        } else {
          pdfPage.drawText(titleSafe, {
            x: s.x + (s.w - titleW) / 2,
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
              x: s.x + 8,
              y: toPdfY(cursorY + 17 + idx * 20),
              size: 9.5,
              font: fontMono,
              color: rgb(0.11, 0.12, 0.15),
            });
          });
          cursorY += Math.max(1, umlClass.attributes.length) * 20 + 10;
          if (umlClass.showMethods) {
            pdfPage.drawLine({
              start: { x: s.x, y: toPdfY(cursorY) },
              end: { x: s.x + s.w, y: toPdfY(cursorY) },
              color: accentRgb,
              thickness: 1,
            });
          }
        }
        if (umlClass.showMethods) {
          umlClass.methods.forEach((m, idx) => {
            pdfPage.drawText(safePdfText(formatUmlMember(m, true)), {
              x: s.x + 8,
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

        // Header tint & divider matching Canvas 2D / SVG
        pdfPage.drawRectangle({
          x: s.x + 1,
          y: toPdfY(s.y + 1, headerH - 1),
          width: Math.max(0, s.w - 2),
          height: headerH - 1,
          color: blendTintRgb(accentHex, 0.16),
        });
        pdfPage.drawLine({
          start: { x: s.x, y: toPdfY(s.y + headerH) },
          end: { x: s.x + s.w, y: toPdfY(s.y + headerH) },
          color: accentRgb,
          thickness: 1,
        });

        const tableSafe = safePdfText(erdData.tableName);
        const tableW = fontMonoBold.widthOfTextAtSize(tableSafe, 11.5);
        pdfPage.drawText(tableSafe, {
          x: s.x + (s.w - tableW) / 2,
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
              x: nameX,
              y: toPdfY(cy + 7),
              width: 22,
              height: 14,
              color: toRgb('#FEF3C7'),
            });
            const pkW = fontMonoBold.widthOfTextAtSize('PK', 7.5);
            pdfPage.drawText('PK', {
              x: nameX + (22 - pkW) / 2,
              y: toPdfY(cy + 2.8),
              size: 7.5,
              font: fontMonoBold,
              color: toRgb('#B45309'),
            });
            nameX += 26;
          } else if (col.isFk) {
            pdfPage.drawRectangle({
              x: nameX,
              y: toPdfY(cy + 7),
              width: 22,
              height: 14,
              color: toRgb('#E0F2FE'),
            });
            const fkW = fontMonoBold.widthOfTextAtSize('FK', 7.5);
            pdfPage.drawText('FK', {
              x: nameX + (22 - fkW) / 2,
              y: toPdfY(cy + 2.8),
              size: 7.5,
              font: fontMonoBold,
              color: toRgb('#0369A1'),
            });
            nameX += 26;
          }

          pdfPage.drawText(safePdfText(col.name), {
            x: nameX,
            y: toPdfY(cy + 3.5),
            size: 9.8,
            font: col.isPk ? fontMonoBold : fontMono,
            color: rgb(0.11, 0.12, 0.15),
          });

          const dtSafe = safePdfText(col.dataType);
          const dtW = fontMono.widthOfTextAtSize(dtSafe, 9);
          pdfPage.drawText(dtSafe, {
            x: s.x + s.w - 8 - dtW,
            y: toPdfY(cy + 3.2),
            size: 9,
            font: fontMono,
            color: toRgb('#64748B'),
          });
        });
      }

      // Draw detail strokes (e.g. erd-weak-entity inner border, cylinder rim, etc.)
      if (ir.details && borderColor) {
        for (const d of ir.details) {
          try {
            pdfPage.drawSvgPath(d, {
              x: s.x + s.w / 2,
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
        const txtColor = toRgb(s.text.color ?? '#1B1F27');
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
            x: xPos,
            y: toPdfY(worldCenterY) - fontSize * 0.34,
            size: fontSize,
            font,
            color: txtColor,
          });
        });
      }
    }

    // 3. Connectors (with obstacle-avoiding routing, dashArray, Crow's Foot/UML markers, & label knockout pills)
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
          start: { x: res.points[i - 1].x, y: toPdfY(res.points[i - 1].y) },
          end: { x: res.points[i].x, y: toPdfY(res.points[i].y) },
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
          x: item.x - pillW / 2,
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
          x: item.x - w / 2,
          y: toPdfY(firstY + idx * lineH + 3.5),
          size: 10,
          font: fontRegular,
          color: rgb(0.11, 0.12, 0.15),
        });
      });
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
