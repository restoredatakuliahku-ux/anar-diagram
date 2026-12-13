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
  renderContentLayer(
    ctx,
    width,
    height,
    scale,
    scene,
    { offsetX: 0, offsetY: 0, zoom: 1 },
    undefined,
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

    // 2. Shapes
    for (const s of shapes) {
      const borderColor = toRgb(s.style.stroke ?? '#4F46E5');
      const fillColor =
        s.style.fill && s.style.fillType !== 'none' && s.style.fill !== 'transparent'
          ? toRgb(s.style.fill)
          : undefined;

      if (s.shapeType === 'ellipse' || s.shapeType === 'uml-usecase' || s.shapeType === 'router') {
        pdfPage.drawEllipse({
          x: s.x + s.w / 2,
          y: toPdfY(s.y + s.h / 2),
          xScale: s.w / 2,
          yScale: s.h / 2,
          color: fillColor,
          borderColor,
          borderWidth: s.style.strokeWidth ?? 1.5,
        });
      } else {
        pdfPage.drawRectangle({
          x: s.x,
          y: toPdfY(s.y, s.h),
          width: s.w,
          height: s.h,
          color: fillColor,
          borderColor:
            s.style.strokeWidth === 0 ? undefined : borderColor,
          borderWidth: s.style.strokeWidth ?? 1.5,
        });
      }

      const umlClass = getUmlClassData(s);
      const erdData = getErdEntityData(s);

      if (umlClass) {
        pdfPage.drawText(safePdfText(umlClass.className), {
          x: s.x + 8,
          y: toPdfY(s.y, 22),
          size: 12,
          font: fontBold,
          color: rgb(0.11, 0.12, 0.15),
        });
        let rowY = s.y + 44;
        if (umlClass.showAttributes) {
          for (const a of umlClass.attributes) {
            pdfPage.drawText(safePdfText(formatUmlMember(a, false)), {
              x: s.x + 8,
              y: toPdfY(rowY),
              size: 9.5,
              font: fontMono,
              color: rgb(0.11, 0.12, 0.15),
            });
            rowY += 18;
          }
        }
        if (umlClass.showMethods) {
          for (const m of umlClass.methods) {
            pdfPage.drawText(safePdfText(formatUmlMember(m, true)), {
              x: s.x + 8,
              y: toPdfY(rowY),
              size: 9.5,
              font: fontMono,
              color: rgb(0.11, 0.12, 0.15),
            });
            rowY += 18;
          }
        }
      } else if (erdData) {
        pdfPage.drawText(safePdfText(erdData.tableName), {
          x: s.x + 8,
          y: toPdfY(s.y, 22),
          size: 12,
          font: fontBold,
          color: rgb(0.11, 0.12, 0.15),
        });
        let rowY = s.y + 48;
        for (const col of erdData.columns) {
          const line = `${col.isPk ? '[PK] ' : col.isFk ? '[FK] ' : ''}${col.name}: ${col.dataType}`;
          pdfPage.drawText(safePdfText(line), {
            x: s.x + 8,
            y: toPdfY(rowY),
            size: 9.5,
            font: fontMono,
            color: rgb(0.11, 0.12, 0.15),
          });
          rowY += 20;
        }
      } else if (s.text?.content) {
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

    // 3. Connectors
    for (const conn of connectors) {
      const res = resolveConnectorGeometry(conn, shapeMap);
      if (!res || res.points.length < 2) continue;
      const strokeColor = toRgb(conn.style.stroke ?? '#64748B');
      const thickness = conn.style.strokeWidth ?? 1.5;

      for (let i = 1; i < res.points.length; i++) {
        pdfPage.drawLine({
          start: { x: res.points[i - 1].x, y: toPdfY(res.points[i - 1].y) },
          end: { x: res.points[i].x, y: toPdfY(res.points[i].y) },
          color: strokeColor,
          thickness,
        });
      }

      if (conn.labels) {
        for (const lbl of conn.labels) {
          if (!lbl.text) continue;
          const pos = getPointAtRatio(res.points, lbl.t);
          pdfPage.drawText(safePdfText(lbl.text), {
            x: pos.x,
            y: toPdfY(pos.y),
            size: 10,
            font: fontRegular,
            color: rgb(0.11, 0.12, 0.15),
          });
        }
      }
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
