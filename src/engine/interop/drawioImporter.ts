import type { ConnectorNode, DiagramNode, ShapeNode } from '@/core/model/types';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';

export interface DrawioImportResult {
  nodes: DiagramNode[];
  warnings: string[];
}

function getAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  return m ? (m[1] ?? m[2]) : undefined;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDrawioStyle(styleStr = ''): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of styleStr.split(';')) {
    const p = part.trim();
    if (!p) continue;
    const eq = p.indexOf('=');
    if (eq >= 0) map[p.slice(0, eq)] = p.slice(eq + 1);
    else map[p] = '1';
  }
  return map;
}

/**
 * Imports standard draw.io / diagrams.net XML (`<mxGraphModel>` / `<mxCell>`) into editable FlowForge nodes.
 */
export function importDrawioXml(xml: string, idPrefix = 'drawio'): DrawioImportResult {
  const warnings: string[] = [];
  if (!xml.includes('<mxCell')) {
    return {
      nodes: [],
      warnings: ['Tidak ditemukan elemen <mxCell> (pastikan XML draw.io tidak terkompresi).'],
    };
  }

  const shapes: ShapeNode[] = [];
  const connectors: ConnectorNode[] = [];
  const idMap = new Map<string, string>();

  // Match self-closing or paired <mxCell ...>...</mxCell>
  const cellRe = /<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/gi;
  let match: RegExpExecArray | null;

  const rawEdges: Array<{
    id: string;
    source: string;
    target: string;
    label: string;
    style: Record<string, string>;
  }> = [];

  while ((match = cellRe.exec(xml)) !== null) {
    const attrs = match[1];
    const inner = match[2] ?? '';
    const cellId = getAttr(attrs, 'id');
    if (!cellId || cellId === '0' || cellId === '1') continue;

    const isVertex = getAttr(attrs, 'vertex') === '1';
    const isEdge = getAttr(attrs, 'edge') === '1';
    const label = decodeHtmlEntities(getAttr(attrs, 'value') ?? '');
    const style = parseDrawioStyle(getAttr(attrs, 'style'));

    if (isVertex) {
      const geoMatch = inner.match(/<mxGeometry\b([^>]*)/i);
      const geoAttrs = geoMatch?.[1] ?? '';
      const x = Number(getAttr(geoAttrs, 'x') ?? 80);
      const y = Number(getAttr(geoAttrs, 'y') ?? 80);
      const w = Math.max(40, Number(getAttr(geoAttrs, 'width') ?? 120));
      const h = Math.max(30, Number(getAttr(geoAttrs, 'height') ?? 60));

      let shapeType = 'rect';
      if (style.ellipse) shapeType = 'ellipse';
      else if (style.rhombus) shapeType = 'decision';
      else if (style.shape === 'cylinder3' || style.shape === 'cylinder') shapeType = 'database';
      else if (style.rounded === '1') shapeType = 'rounded';

      const newId = `${idPrefix}-${cellId}`;
      idMap.set(cellId, newId);

      const node = createShapeNodeFromDefinition(shapeType, newId, x + w / 2, y + h / 2);
      node.x = x;
      node.y = y;
      node.w = w;
      node.h = h;
      node.text = { ...node.text, content: label };
      if (style.fillColor && style.fillColor.startsWith('#')) {
        node.style.fill = style.fillColor;
      }
      if (style.strokeColor && style.strokeColor.startsWith('#')) {
        node.style.stroke = style.strokeColor;
      }
      shapes.push(node);
    } else if (isEdge) {
      const source = getAttr(attrs, 'source');
      const target = getAttr(attrs, 'target');
      if (source && target) {
        rawEdges.push({ id: cellId, source, target, label, style });
      } else {
        warnings.push(`Edge draw.io "${cellId}" tidak memiliki source/target lengkap.`);
      }
    }
  }

  for (const edge of rawEdges) {
    const fromId = idMap.get(edge.source);
    const toId = idMap.get(edge.target);
    if (!fromId || !toId) {
      warnings.push(`Edge "${edge.id}" merujuk ke node yang tidak ditemukan.`);
      continue;
    }
    connectors.push({
      id: `${idPrefix}-edge-${edge.id}`,
      kind: 'connector',
      from: { kind: 'floating', shapeId: fromId },
      to: { kind: 'floating', shapeId: toId },
      routing: edge.style.curved === '1' ? 'curved' : 'orthogonal',
      waypoints: [],
      jumpStyle: 'arc',
      style: {
        stroke: edge.style.strokeColor?.startsWith('#') ? edge.style.strokeColor : '#64748B',
        strokeWidth: 1.5,
        strokeDash: edge.style.dashed === '1' ? 'dashed' : 'solid',
      },
      arrowStart: 'none',
      arrowEnd: edge.style.endArrow === 'none' ? 'none' : 'arrow',
      labels: edge.label
        ? [{ id: 'l1', text: edge.label, t: 0.5, background: true }]
        : [],
    });
  }

  return { nodes: [...shapes, ...connectors], warnings };
}
