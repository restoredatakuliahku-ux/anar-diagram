import type {
  ConnectorNode,
  ContainerNode,
  FlowForgeDocument,
  Page,
  Point,
  Rect,
  ShapeNode,
} from '@/core/model/types';
import { buildShapePathIR } from '@/engine/shapes/shapeRegistry';
import { getShapeAABB, mergeRects } from '@/engine/geometry/geometry';
import { resolveConnectorGeometry, getPointAtRatio } from '@/engine/connectors/connectorGeometry';
import { computeExportRoutedWaypoints } from '@/engine/export/exportRouting';
import { deriveGradientEndColor } from '@/engine/styling/stylePresets';
import {
  layoutWrappedText,
  measureTextWidthExact,
  normalizeFontFamily,
} from '@/engine/text/textLayout';
import { formatUmlMember, getUmlClassData } from '@/engine/domains/umlClass';
import { getErdEntityData } from '@/engine/domains/erd';
import { computeSequenceActivations, isSequenceLifeline, LIFELINE_HEAD_HEIGHT } from '@/engine/domains/umlSequence';
import {
  getSwimlaneData,
  resolveRenderedSwimlaneSizes,
} from '@/engine/domains/swimlane';
import {
  isImageShape,
  resolveShapeImageDataUrl,
  type ImageFitMode,
} from '@/engine/io/assetCache';

export interface SvgExportOptions {
  area?: 'page' | 'selection';
  selectedIds?: string[];
  transparentBg?: boolean;
  padding?: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function dashArrayAttr(dash?: 'solid' | 'dashed' | 'dotted'): string {
  if (dash === 'dashed') return ' stroke-dasharray="6 4"';
  if (dash === 'dotted') return ' stroke-dasharray="2 3"';
  return '';
}

function renderMarkerSvg(
  tip: Point,
  angleRad: number,
  marker: string,
  color: string,
  strokeWidth: number
): string {
  if (!marker || marker === 'none') return '';
  const deg = (angleRad * 180) / Math.PI;
  const s = 10;
  let body = '';

  switch (marker) {
    case 'arrow':
      body = `<path d="M 0 0 L ${-s} ${-s * 0.45} L ${-s * 0.8} 0 L ${-s} ${s * 0.45} Z" fill="${color}"/>`;
      break;
    case 'open':
      body = `<path d="M ${-s} ${-s * 0.45} L 0 0 L ${-s} ${s * 0.45}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'uml-inheritance':
      body = `<path d="M 0 0 L ${-s * 1.1} ${-s * 0.55} L ${-s * 1.1} ${s * 0.55} Z" fill="#FFFFFF" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'diamond':
    case 'uml-aggregation':
      body = `<path d="M 0 0 L ${-s * 0.7} ${-s * 0.45} L ${-s * 1.4} 0 L ${-s * 0.7} ${s * 0.45} Z" fill="#FFFFFF" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'diamond-filled':
    case 'uml-composition':
      body = `<path d="M 0 0 L ${-s * 0.7} ${-s * 0.45} L ${-s * 1.4} 0 L ${-s * 0.7} ${s * 0.45} Z" fill="${color}" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'circle':
      body = `<circle cx="${-s * 0.45}" cy="0" r="${s * 0.42}" fill="#FFFFFF" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'crow-one':
      body = `<path d="M ${-s * 0.45} ${-s * 0.5} V ${s * 0.5} M ${-s * 0.85} ${-s * 0.5} V ${s * 0.5}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'crow-many':
      body = `<path d="M ${-s} 0 L 0 ${-s * 0.55} M ${-s} 0 L 0 ${s * 0.55} M ${-s} 0 L 0 0" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'crow-zero-one':
      body = `<path d="M ${-s * 0.4} ${-s * 0.5} V ${s * 0.5}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/><circle cx="${-s}" cy="0" r="${s * 0.35}" fill="#FFFFFF" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    case 'crow-zero-many':
      body = `<path d="M ${-s * 0.85} 0 L 0 ${-s * 0.55} M ${-s * 0.85} 0 L 0 ${s * 0.55}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/><circle cx="${-s * 1.25}" cy="0" r="${s * 0.35}" fill="#FFFFFF" stroke="${color}" stroke-width="${strokeWidth}"/>`;
      break;
    default:
      return '';
  }

  return `<g transform="translate(${tip.x.toFixed(2)},${tip.y.toFixed(2)}) rotate(${deg.toFixed(2)})">${body}</g>`;
}

function renderContainerSvg(c: ContainerNode): string {
  const stroke = c.style.stroke ?? '#64748B';
  const fill = c.style.fill ?? 'rgba(100,116,139,0.05)';
  const sw = c.style.strokeWidth ?? 1.5;
  const dash = dashArrayAttr(c.style.strokeDash);
  const titleEl = c.altText ? `<desc>${escapeXml(c.altText)}</desc>` : '';

  if (c.containerType === 'swimlane') {
    const swData = getSwimlaneData(c);
    if (swData) {
      const parts: string[] = [
        `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${sw}"/>`,
      ];
      const laneSizes = resolveRenderedSwimlaneSizes(c, swData);
      if (swData.orientation === 'horizontal') {
        parts.push(
          `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="28" fill="${stroke}" fill-opacity="0.1" stroke="${stroke}" stroke-width="${sw}"/>`,
          `<text x="${c.x + c.w / 2}" y="${c.y + 18}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="700" fill="#1B1F27">${escapeXml(c.title ?? 'Swimlane')}</text>`
        );
        let curY = c.y + 28;
        for (let i = 0; i < swData.lanes.length; i++) {
          const lane = swData.lanes[i];
          const lh = laneSizes[i] ?? Math.max(64, lane.size);
          parts.push(
            `<rect x="${c.x}" y="${curY}" width="${c.w}" height="${lh}" fill="${lane.tint ?? 'none'}" stroke="${stroke}" stroke-width="${sw}"/>`,
            `<rect x="${c.x}" y="${curY}" width="${swData.headerSize}" height="${lh}" fill="${stroke}" fill-opacity="0.06" stroke="${stroke}" stroke-width="${sw}"/>`,
            `<text x="${c.x + swData.headerSize / 2}" y="${curY + lh / 2}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="11.5" font-weight="600" fill="#1B1F27" transform="rotate(-90 ${c.x + swData.headerSize / 2} ${curY + lh / 2})">${escapeXml(lane.title)}</text>`
          );
          curY += lh;
        }
      } else {
        const hasTitle = Boolean(c.title && c.title.trim());
        const topOffset = hasTitle ? 28 : 0;
        if (hasTitle) {
          parts.push(
            `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="28" fill="${stroke}" fill-opacity="0.1" stroke="${stroke}" stroke-width="${sw}"/>`,
            `<text x="${c.x + c.w / 2}" y="${c.y + 18}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="700" fill="#1B1F27">${escapeXml(c.title!)}</text>`
          );
        }
        const bodyH = Math.max(60, c.h - topOffset);
        let curX = c.x;
        for (let i = 0; i < swData.lanes.length; i++) {
          const lane = swData.lanes[i];
          const lw = laneSizes[i] ?? Math.max(80, lane.size);
          parts.push(
            `<rect x="${curX}" y="${c.y + topOffset}" width="${lw}" height="${bodyH}" fill="${lane.tint ?? 'none'}" stroke="${stroke}" stroke-width="${sw}"/>`,
            `<rect x="${curX}" y="${c.y + topOffset}" width="${lw}" height="${swData.headerSize}" fill="${stroke}" fill-opacity="0.08" stroke="${stroke}" stroke-width="${sw}"/>`,
            `<text x="${curX + lw / 2}" y="${c.y + topOffset + swData.headerSize / 2 + 4}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="#1B1F27">${escapeXml(lane.title)}</text>`
          );
          curX += lw;
        }
      }
      return `<g data-container-id="${escapeXml(c.id)}">${titleEl}${parts.join('')}</g>`;
    }
  }

  if (c.containerType === 'uml-package') {
    const tabW = Math.min(c.w * 0.55, Math.max(96, (c.title?.length ?? 7) * 8 + 20));
    const tabH = 24;
    return `<g data-container-id="${escapeXml(c.id)}">${titleEl}
      <rect x="${c.x}" y="${c.y}" width="${tabW}" height="${tabH}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}/>
      <rect x="${c.x}" y="${c.y + tabH}" width="${c.w}" height="${Math.max(20, c.h - tabH)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}/>
      ${c.title ? `<text x="${c.x + 8}" y="${c.y + 15}" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="#1B1F27">${escapeXml(c.title)}</text>` : ''}
    </g>`;
  }

  if (c.containerType === 'uml-fragment') {
    const op = String((c.data?.operator as string | undefined) ?? c.title ?? 'alt');
    const guard = String((c.data?.guard as string | undefined) ?? '');
    const tabW = Math.max(52, op.length * 9 + 24);
    const tabH = 24;
    return `<g data-container-id="${escapeXml(c.id)}">${titleEl}
      <rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}/>
      <path d="M ${c.x} ${c.y} H ${c.x + tabW} V ${c.y + tabH - 8} L ${c.x + tabW - 8} ${c.y + tabH} H ${c.x} Z" fill="#FFFFFF" stroke="${stroke}" stroke-width="${sw}"/>
      <text x="${c.x + 8}" y="${c.y + 15}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700" fill="${stroke}">${escapeXml(op)}</text>
      ${guard ? `<text x="${c.x + tabW + 10}" y="${c.y + 15}" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">${escapeXml(guard)}</text>` : ''}
    </g>`;
  }

  const rx = Math.min(c.style.cornerRadius ?? 6, 16);
  const textAnchor = c.containerType === 'uml-boundary' ? 'middle' : 'start';
  const textX = c.containerType === 'uml-boundary' ? c.x + c.w / 2 : c.x + 10;
  return `<g data-container-id="${escapeXml(c.id)}">${titleEl}
    <rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}/>
    ${c.title ? `<text x="${textX}" y="${c.y + 18}" text-anchor="${textAnchor}" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="${stroke}">${escapeXml(c.title)}</text>` : ''}
  </g>`;
}

/**
 * Exports a page (or selection) to standalone WCAG-accessible Vector SVG using the exact Shared IR (ADR-0002).
 */
export function exportPageToSvg(
  doc: FlowForgeDocument,
  page: Page,
  options: SvgExportOptions = {}
): string {
  const area = options.area ?? 'page';
  const selSet = new Set(options.selectedIds ?? []);
  const pad = options.padding ?? 24;

  // When exporting Selection, auto-include children of selected containers & internal connectors
  if (area === 'selection' && selSet.size > 0) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const layer of page.layers) {
        if (!layer.visible) continue;
        for (const n of layer.nodes) {
          if (n.hidden) continue;
          if (n.parentId && selSet.has(n.parentId) && !selSet.has(n.id)) {
            selSet.add(n.id);
            changed = true;
          }
        }
      }
    }
    for (const layer of page.layers) {
      if (!layer.visible) continue;
      for (const n of layer.nodes) {
        if (n.hidden || n.kind !== 'connector' || selSet.has(n.id)) continue;
        const fromIn = n.from.kind !== 'free' && selSet.has(n.from.shapeId);
        const toIn = n.to.kind !== 'free' && selSet.has(n.to.shapeId);
        if (fromIn && toIn) selSet.add(n.id);
      }
    }
  }

  const shapes: ShapeNode[] = [];
  const connectors: ConnectorNode[] = [];
  const containers: ContainerNode[] = [];
  const shapeMap = new Map<string, ShapeNode>();

  for (const layer of page.layers) {
    if (!layer.visible) continue;
    for (const n of layer.nodes) {
      if (n.hidden) continue;
      if (area === 'selection' && selSet.size > 0 && !selSet.has(n.id)) continue;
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

  let viewBox: Rect = { x: 0, y: 0, w: page.size.width, h: page.size.height };
  if (area === 'selection' && (shapes.length > 0 || containers.length > 0)) {
    const boxes: Rect[] = [
      ...shapes.map((s) => getShapeAABB(s)),
      ...containers.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
    ];
    const merged = mergeRects(boxes);
    if (merged) {
      viewBox = {
        x: merged.x - pad,
        y: merged.y - pad,
        w: Math.max(100, merged.w + pad * 2),
        h: Math.max(80, merged.h + pad * 2),
      };
    }
  }

  const routedWaypoints = computeExportRoutedWaypoints(shapes, connectors, shapeMap);

  const defs: string[] = [];
  const body: string[] = [];

  // Background
  if (!options.transparentBg) {
    body.push(
      `<rect x="${viewBox.x}" y="${viewBox.y}" width="${viewBox.w}" height="${viewBox.h}" fill="${escapeXml(doc.theme.pageBackground || '#FFFFFF')}"/>`
    );
  }

  // 1. Containers
  const sortedContainers = [...containers].sort((a, b) => b.w * b.h - a.w * a.h);
  for (const c of sortedContainers) {
    body.push(renderContainerSvg(c));
  }

  // 2. Shapes via Shared Path IR + UML Class + ERD Table (defer `textbox` above connectors)
  const deferredTextboxesSvg: string[] = [];
  for (const s of shapes) {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    const ir = buildShapePathIR(s);

    const isImg = isImageShape(s);
    const imgDataUrl = isImg ? resolveShapeImageDataUrl(s) : null;

    let fillAttr = 'none';
    if (
      s.style.fill &&
      s.style.fillType !== 'none' &&
      s.style.fillType !== 'image' &&
      s.style.fill !== 'transparent'
    ) {
      if (s.style.fillType === 'linear-gradient') {
        const gid = `grad-${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        defs.push(
          `<linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${s.style.fill}"/><stop offset="100%" stop-color="${deriveGradientEndColor(s.style.fill)}"/></linearGradient>`
        );
        fillAttr = `url(#${gid})`;
      } else if (s.style.fillType === 'radial-gradient') {
        const gid = `grad-${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        defs.push(
          `<radialGradient id="${gid}"><stop offset="0%" stop-color="${deriveGradientEndColor(s.style.fill)}"/><stop offset="100%" stop-color="${s.style.fill}"/></radialGradient>`
        );
        fillAttr = `url(#${gid})`;
      } else {
        fillAttr = s.style.fill;
      }
    }

    const stroke =
      s.style.stroke && s.style.stroke !== 'transparent' ? s.style.stroke : 'none';
    const sw = s.style.strokeWidth ?? 1.5;
    const opacityAttr =
      s.style.opacity !== undefined && s.style.opacity < 1
        ? ` opacity="${s.style.opacity}"`
        : '';

    const transforms = [`translate(${cx.toFixed(2)},${cy.toFixed(2)})`];
    if (s.rotation) transforms.push(`rotate(${s.rotation})`);
    if (s.flipX || s.flipY) transforms.push(`scale(${s.flipX ? -1 : 1},${s.flipY ? -1 : 1})`);

    const inner: string[] = [];
    if (s.altText) inner.push(`<desc>${escapeXml(s.altText)}</desc>`);

    if (imgDataUrl) {
      const safeClipId = `clip-${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      defs.push(`<clipPath id="${safeClipId}"><path d="${ir.outline}"/></clipPath>`);
      const fit =
        ((s.data as Record<string, unknown> | undefined)?.imageFit as ImageFitMode) ??
        'contain';
      const par =
        fit === 'cover'
          ? 'xMidYMid slice'
          : fit === 'stretch'
            ? 'none'
            : 'xMidYMid meet';
      if (fillAttr !== 'none') {
        inner.push(`<path d="${ir.outline}" fill="${fillAttr}" stroke="none"/>`);
      }
      inner.push(
        `<image href="${escapeXml(imgDataUrl)}" x="${(-s.w / 2).toFixed(2)}" y="${(-s.h / 2).toFixed(2)}" width="${s.w.toFixed(2)}" height="${s.h.toFixed(2)}" preserveAspectRatio="${par}" clip-path="url(#${safeClipId})"/>`
      );
      if (stroke !== 'none' && sw > 0) {
        inner.push(
          `<path d="${ir.outline}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dashArrayAttr(s.style.strokeDash)}/>`
        );
      }
      const imgData = s.data as Record<string, unknown> | undefined;
      const caption =
        (typeof imgData?.caption === 'string' && imgData.caption.trim()) ||
        (typeof imgData?.fileName === 'string' ? imgData.fileName : '');
      if (imgData?.showCaption && caption) {
        inner.push(
          `<text x="0" y="${(s.h / 2 + 16).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" fill="#475569">${escapeXml(caption)}</text>`
        );
      }
    } else if (ir.subLayers && ir.subLayers.length > 0) {
      for (const sl of ir.subLayers) {
        const slFill =
          sl.fill === 'none' || !sl.closed
            ? 'none'
            : sl.fill && sl.fill !== 'inherit'
              ? sl.fill
              : fillAttr;
        const slStroke =
          sl.stroke === 'none'
            ? 'none'
            : sl.stroke && sl.stroke !== 'inherit'
              ? sl.stroke
              : stroke;
        const slSw = sl.strokeWidth ?? sw;
        inner.push(
          `<path d="${sl.d}" fill="${slFill}" stroke="${slStroke}" stroke-width="${slSw}" stroke-linecap="round" stroke-linejoin="round"${dashArrayAttr(sl.strokeDash ?? s.style.strokeDash)}/>`
        );
      }
    } else {
      inner.push(
        `<path d="${ir.outline}" fill="${fillAttr}" stroke="${stroke}" stroke-width="${sw}"${dashArrayAttr(s.style.strokeDash)}/>`
      );
    }

    if (ir.details) {
      const detailDash = isSequenceLifeline(s) ? ' stroke-dasharray="5 5"' : '';
      for (const d of ir.details) {
        inner.push(
          `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${detailDash}/>`
        );
      }
    }

    const umlClass = getUmlClassData(s);
    const erdData = getErdEntityData(s);
    const hw = s.w / 2;
    const hh = s.h / 2;
    const safeNodeId = s.id.replace(/[^a-zA-Z0-9_-]/g, '_');

    if (umlClass) {
      const clipId = `clip-uml-${safeNodeId}`;
      defs.push(`<clipPath id="${clipId}"><path d="${ir.outline}"/></clipPath>`);
      const headerH = umlClass.stereotype === 'class' ? 36 : 48;
      const umlInner: string[] = [];
      umlInner.push(
        `<rect x="${-hw}" y="${-hh}" width="${s.w}" height="${headerH}" fill="${stroke}" fill-opacity="0.1"/>`
      );
      umlInner.push(
        `<line x1="${-hw}" y1="${-hh + headerH}" x2="${hw}" y2="${-hh + headerH}" stroke="${stroke}" stroke-width="1"/>`
      );
      if (umlClass.stereotype !== 'class') {
        umlInner.push(
          `<text x="0" y="${-hh + 14}" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="10" fill="${stroke}">«${escapeXml(umlClass.stereotype)}»</text>`
        );
        umlInner.push(
          `<text x="0" y="${-hh + 33}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="13" font-weight="700" font-style="${umlClass.stereotype === 'abstract' ? 'italic' : 'normal'}" fill="#1B1F27">${escapeXml(umlClass.className)}</text>`
        );
      } else {
        umlInner.push(
          `<text x="0" y="${-hh + headerH / 2}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#1B1F27">${escapeXml(umlClass.className)}</text>`
        );
      }

      let cyPos = -hh + headerH;
      if (umlClass.showAttributes) {
        umlClass.attributes.forEach((a, i) => {
          umlInner.push(
            `<text x="${-hw + 8}" y="${cyPos + 15 + i * 20}" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="11.5" fill="#1B1F27">${escapeXml(formatUmlMember(a, false))}</text>`
          );
        });
        cyPos += Math.max(1, umlClass.attributes.length) * 20 + 10;
        if (umlClass.showMethods) {
          umlInner.push(
            `<line x1="${-hw}" y1="${cyPos}" x2="${hw}" y2="${cyPos}" stroke="${stroke}" stroke-width="1"/>`
          );
        }
      }
      if (umlClass.showMethods) {
        umlClass.methods.forEach((m, i) => {
          umlInner.push(
            `<text x="${-hw + 8}" y="${cyPos + 15 + i * 20}" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="11.5" fill="#1B1F27">${escapeXml(formatUmlMember(m, true))}</text>`
          );
        });
      }
      inner.push(`<g clip-path="url(#${clipId})">${umlInner.join('')}</g>`);
      if (stroke !== 'none' && sw > 0) {
        inner.push(
          `<path d="${ir.outline}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dashArrayAttr(s.style.strokeDash)}/>`
        );
      }
    } else if (erdData) {
      const clipId = `clip-erd-${safeNodeId}`;
      defs.push(`<clipPath id="${clipId}"><path d="${ir.outline}"/></clipPath>`);
      const headerH = 34;
      const rowH = 22;
      const erdStroke = stroke !== 'none' ? stroke : '#0EA5E9';
      const erdInner: string[] = [];

      erdInner.push(
        `<rect x="${-hw}" y="${-hh}" width="${s.w}" height="${headerH}" fill="${erdStroke}" fill-opacity="0.12"/>`
      );
      erdInner.push(
        `<line x1="${-hw}" y1="${-hh + headerH}" x2="${hw}" y2="${-hh + headerH}" stroke="${erdStroke}" stroke-width="1"/>`
      );
      erdInner.push(
        `<text x="0" y="${(-hh + headerH / 2).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700" fill="#1B1F27">${escapeXml(erdData.tableName)}</text>`
      );

      erdData.columns.forEach((col, i) => {
        const cy = -hh + headerH + 4 + i * rowH + rowH / 2;
        let nameX = -hw + 8;

        if (col.isPk) {
          erdInner.push(
            `<rect x="${nameX.toFixed(1)}" y="${(cy - 7).toFixed(1)}" width="22" height="14" rx="2" fill="#FEF3C7"/>`
          );
          erdInner.push(
            `<text x="${(nameX + 11).toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="9" font-weight="700" fill="#B45309">PK</text>`
          );
          nameX += 26;
        } else if (col.isFk) {
          erdInner.push(
            `<rect x="${nameX.toFixed(1)}" y="${(cy - 7).toFixed(1)}" width="22" height="14" rx="2" fill="#E0F2FE"/>`
          );
          erdInner.push(
            `<text x="${(nameX + 11).toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="9" font-weight="700" fill="#0369A1">FK</text>`
          );
          nameX += 26;
        }

        erdInner.push(
          `<text x="${nameX.toFixed(1)}" y="${cy.toFixed(1)}" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="${col.isPk ? '600' : '400'}" fill="#1B1F27">${escapeXml(col.name)}</text>`
        );
        erdInner.push(
          `<text x="${(hw - 8).toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="end" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#64748B">${escapeXml(col.dataType)}</text>`
        );
      });

      inner.push(`<g clip-path="url(#${clipId})">${erdInner.join('')}</g>`);
      // Re-stroke outline & weak-entity double border crisply over clipped header tint
      if (stroke !== 'none' && sw > 0) {
        inner.push(
          `<path d="${ir.outline}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dashArrayAttr(s.style.strokeDash)}/>`
        );
        if (ir.details) {
          for (const d of ir.details) {
            inner.push(
              `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"/>`
            );
          }
        }
      }
    } else if (s.text?.content) {
      const fontSize = s.text.fontSize ?? 13;
      const fontFamily = normalizeFontFamily(s.text.fontFamily, Boolean(doc.theme.sketchMode));
      const fontWeight = s.text.fontWeight === 'bold' ? '700' : '400';
      const fontStyle = s.text.fontStyle ?? 'normal';
      const fillTxt = s.text.color ?? '#1B1F27';
      const textDec =
        s.text.textDecoration && s.text.textDecoration !== 'none'
          ? ` text-decoration="${s.text.textDecoration}"`
          : '';
      const counterRot =
        s.rotation && s.text.rotateWithShape === false
          ? ` transform="rotate(${-s.rotation})"`
          : '';

      if (s.shapeType === 'uml-lifeline') {
        inner.push(
          `<text x="0" y="${-hh + LIFELINE_HEAD_HEIGHT / 2 + 4}" text-anchor="middle" font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fillTxt}">${escapeXml(s.text.content)}</text>`
        );
      } else {
        const padX = 10;
        const padY = 8;
        const maxW = Math.max(16, s.w - padX * 2);
        const layout = layoutWrappedText(s.text.content, maxW, s.text, (str) =>
          measureTextWidthExact(str, s.text, Boolean(doc.theme.sketchMode))
        );
        const alignH = s.text.alignH ?? 'center';
        const alignV = s.text.alignV ?? 'middle';
        const anchor = alignH === 'left' ? 'start' : alignH === 'right' ? 'end' : 'middle';
        const xPos = alignH === 'left' ? -hw + padX : alignH === 'right' ? hw - padX : 0;

        let firstCenterY: number;
        if (alignV === 'top') {
          firstCenterY = -hh + padY + layout.lineHeight / 2;
        } else if (alignV === 'bottom') {
          firstCenterY = hh - padY - layout.totalHeight + layout.lineHeight / 2;
        } else {
          firstCenterY = -layout.totalHeight / 2 + layout.lineHeight / 2;
        }

        const tspans = layout.lines
          .map(
            (ln, idx) =>
              `<tspan x="${xPos}" y="${(firstCenterY + idx * layout.lineHeight).toFixed(1)}" dominant-baseline="central">${escapeXml(ln.text)}</tspan>`
          )
          .join('');
        inner.push(
          `<text text-anchor="${anchor}" font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" fill="${fillTxt}"${textDec}${counterRot}>${tspans}</text>`
        );
      }
    }

    const shapeGroup = `<g data-shape-id="${escapeXml(s.id)}" transform="${transforms.join(' ')}"${opacityAttr}>${inner.join('')}</g>`;
    if (s.shapeType === 'textbox') {
      deferredTextboxesSvg.push(shapeGroup);
    } else {
      body.push(shapeGroup);
    }
  }

  // 2b. Sequence Activation Bars
  if (shapes.some((s) => isSequenceLifeline(s))) {
    const bars = computeSequenceActivations(shapes, connectors);
    for (const bar of bars) {
      body.push(
        `<rect x="${bar.x}" y="${bar.startY}" width="${bar.width}" height="${bar.endY - bar.startY}" fill="#EEF0FF" stroke="#4F46E5" stroke-width="1.25"/>`
      );
    }
  }

  // 3. Connectors (Pass 3a: lines & markers, Pass 3b: ALL connector labels on top)
  const deferredConnectorLabelsSvg: string[] = [];
  for (const conn of connectors) {
    const res = resolveConnectorGeometry(conn, shapeMap, routedWaypoints);
    if (!res || res.points.length < 2) continue;

    const stroke = conn.style.stroke ?? '#64748B';
    const sw = conn.style.strokeWidth ?? 1.5;
    const connOpacityAttr =
      conn.style.opacity !== undefined && conn.style.opacity < 1
        ? ` opacity="${conn.style.opacity}"`
        : '';
    let d: string;
    if (res.isCurved && res.bezier) {
      const [p0, cp1, cp2, p3] = res.bezier;
      d = `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} C ${cp1.x.toFixed(2)} ${cp1.y.toFixed(2)} ${cp2.x.toFixed(2)} ${cp2.y.toFixed(2)} ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`;
    } else {
      d = res.points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
        .join(' ');
    }

    const parts = [
      `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashArrayAttr(conn.style.strokeDash)}/>`,
    ];

    const pts = res.points;
    if (conn.arrowEnd && conn.arrowEnd !== 'none') {
      const tip = pts[pts.length - 1];
      const prev = res.isCurved && res.bezier ? res.bezier[2] : pts[pts.length - 2];
      parts.push(
        renderMarkerSvg(tip, Math.atan2(tip.y - prev.y, tip.x - prev.x), conn.arrowEnd, stroke, sw)
      );
    }
    if (conn.arrowStart && conn.arrowStart !== 'none') {
      const tip = pts[0];
      const next = res.isCurved && res.bezier ? res.bezier[1] : pts[1];
      parts.push(
        renderMarkerSvg(tip, Math.atan2(tip.y - next.y, tip.x - next.x), conn.arrowStart, stroke, sw)
      );
    }

    if (conn.labels) {
      for (const lbl of conn.labels) {
        if (!lbl.text) continue;
        const pos = getPointAtRatio(pts, lbl.t);
        const lines = lbl.text.replace(/\r\n/g, '\n').split('\n');
        const lineH = 16;
        const maxW = Math.max(
          ...lines.map((l) =>
            measureTextWidthExact(l, { fontSize: 12, fontFamily: 'Inter' })
          )
        );
        const pillW = maxW + 12;
        const pillH = lines.length * lineH + 6;
        const labelParts: string[] = [];
        if (lbl.background !== false) {
          labelParts.push(
            `<rect x="${(pos.x - pillW / 2).toFixed(1)}" y="${(pos.y - pillH / 2).toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH.toFixed(1)}" rx="4" fill="#FFFFFF"/>`
          );
        }
        const firstY = pos.y - ((lines.length - 1) * lineH) / 2;
        const tspans = lines
          .map(
            (line, idx) =>
              `<tspan x="${pos.x.toFixed(1)}" y="${(firstY + idx * lineH).toFixed(1)}" dominant-baseline="central">${escapeXml(line)}</tspan>`
          )
          .join('');
        labelParts.push(
          `<text text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" fill="#1B1F27">${tspans}</text>`
        );
        deferredConnectorLabelsSvg.push(labelParts.join(''));
      }
    }

    body.push(
      `<g data-connector-id="${escapeXml(conn.id)}"${connOpacityAttr}>${parts.join('')}</g>`
    );
  }

  for (const lblSvg of deferredConnectorLabelsSvg) {
    body.push(lblSvg);
  }
  for (const tbSvg of deferredTextboxesSvg) {
    body.push(tbSvg);
  }

  const docTitle = `${doc.title} — ${page.name}`;
  const docDesc = page.altText ?? doc.altText ?? `Diagram created with FlowForge`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(viewBox.w)}" height="${Math.round(viewBox.h)}" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}" role="img">`,
    `<title>${escapeXml(docTitle)}</title>`,
    `<desc>${escapeXml(docDesc)}</desc>`,
    defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '',
    body.join('\n'),
    '</svg>',
  ]
    .filter(Boolean)
    .join('\n');
}
