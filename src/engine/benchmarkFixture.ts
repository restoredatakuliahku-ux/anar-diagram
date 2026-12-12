import {
  createBlankDocument,
  createDefaultPorts,
  DEFAULT_DIAGRAM_PALETTE,
  type ConnectorNode,
  type FlowForgeDocument,
  type ShapeNode,
} from '@/core/model/types';

export function createStressBenchmarkDocument(
  shapeCount = 2000,
  connectorCount = 3000
): FlowForgeDocument {
  const doc = createBlankDocument('Benchmark 2000x3000');
  const cols = Math.ceil(Math.sqrt(shapeCount));
  const spacingX = 180;
  const spacingY = 110;
  const shapeW = 120;
  const shapeH = 60;

  const shapes: ShapeNode[] = [];
  for (let i = 0; i < shapeCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const color = DEFAULT_DIAGRAM_PALETTE[i % DEFAULT_DIAGRAM_PALETTE.length];
    shapes.push({
      id: `s-${i}`,
      kind: 'shape',
      shapeType: i % 5 === 0 ? 'decision' : 'process',
      parentId: null,
      x: 40 + col * spacingX,
      y: 40 + row * spacingY,
      w: shapeW,
      h: shapeH,
      rotation: 0,
      style: {
        fill: `${color}26`,
        fillType: 'solid',
        stroke: color,
        strokeWidth: 1.5,
        strokeDash: 'solid',
        opacity: 1,
        cornerRadius: 8,
        shadow: false,
      },
      text: {
        content: `Node ${i + 1}`,
        fontFamily: 'Inter',
        fontSize: 12,
        color: '#1B1F27',
        alignH: 'center',
        alignV: 'middle',
      },
      ports: createDefaultPorts(),
    });
  }

  const connectors: ConnectorNode[] = [];
  for (let i = 0; i < connectorCount; i++) {
    const fromIdx = i % shapeCount;
    const toIdx =
      i < shapeCount
        ? (fromIdx + 1) % shapeCount
        : (fromIdx + cols) % shapeCount;
    connectors.push({
      id: `c-${i}`,
      kind: 'connector',
      parentId: null,
      from: { kind: 'port', shapeId: `s-${fromIdx}`, portId: i < shapeCount ? 'e' : 's' },
      to: { kind: 'port', shapeId: `s-${toIdx}`, portId: i < shapeCount ? 'w' : 'n' },
      routing: 'orthogonal',
      waypoints: [],
      jumpStyle: 'none',
      style: {
        stroke: '#64748B',
        strokeWidth: 1.25,
        strokeDash: 'solid',
        opacity: 0.9,
      },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    });
  }

  doc.pages[0].layers[0].nodes = [...shapes, ...connectors];
  return doc;
}
