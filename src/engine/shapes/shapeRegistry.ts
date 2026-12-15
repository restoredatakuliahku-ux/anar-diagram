import {
  createDefaultPorts,
  type ContainerNode,
  type CustomShapeRecord,
  type DiagramMode,
  type NodeStyle,
  type Port,
  type ShapeNode,
} from '@/core/model/types';
import {
  computeUmlClassHeight,
  createDefaultUmlClassData,
} from '@/engine/domains/umlClass';
import {
  computeErdEntityHeight,
  createDefaultErdEntityData,
} from '@/engine/domains/erd';
import { createDefaultSwimlaneData } from '@/engine/domains/swimlane';
import {
  buildCustomShapeOutline,
  buildCustomShapeSubLayers,
  type CustomShapeFallbackData,
  type CustomShapeSubLayerIR,
} from '@/engine/shapes/customShapeStore';

export type ShapeCategory =
  | 'general'
  | 'flowchart'
  | 'activity'
  | 'uml'
  | 'erd'
  | 'network'
  | 'bpmn'
  | 'c4-cloud'
  | 'wireframe';

/**
 * Shared Geometry IR (ADR-0002):
 * Every shape emits SVG path `d` strings in local centered coordinates [-w/2..w/2, -h/2..h/2].
 * Both Canvas 2D (`new Path2D(d)`) and SVG/PDF exporters consume the exact same path geometry.
 */
export interface ShapePathIR {
  /** Main closed outline path (filled & stroked) */
  outline: string;
  /** Optional internal detail strokes (e.g., cylinder rim, subprocess bars, network glyph) */
  details?: string[];
  /** Optional multi-element custom shape sub-layers (Phase 20) */
  subLayers?: CustomShapeSubLayerIR[];
}

export interface ShapeDefinition {
  type: string;
  category: ShapeCategory;
  labelId: string;
  labelEn: string;
  defaultW: number;
  defaultH: number;
  defaultText: string;
  defaultStyle: NodeStyle;
  createPorts: () => Port[];
  buildIR: (w: number, h: number, cornerRadius?: number) => ShapePathIR;
  createInitialData?: () => Record<string, unknown>;
  /** True for user-authored custom shapes */
  isCustom?: boolean;
  /** Storage scope indicator for Library UI */
  customScope?: 'project' | 'app' | 'both';
  /** Underlying editable record (vertices, pathD, ports) */
  customRecord?: CustomShapeRecord;
}

function roundedRectPath(w: number, h: number, rRaw = 0): string {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.max(0, Math.min(rRaw, hw, hh));
  if (r <= 0.01) {
    return `M ${-hw} ${-hh} H ${hw} V ${hh} H ${-hw} Z`;
  }
  return [
    `M ${-hw + r} ${-hh}`,
    `H ${hw - r}`,
    `A ${r} ${r} 0 0 1 ${hw} ${-hh + r}`,
    `V ${hh - r}`,
    `A ${r} ${r} 0 0 1 ${hw - r} ${hh}`,
    `H ${-hw + r}`,
    `A ${r} ${r} 0 0 1 ${-hw} ${hh - r}`,
    `V ${-hh + r}`,
    `A ${r} ${r} 0 0 1 ${-hw + r} ${-hh}`,
    'Z',
  ].join(' ');
}

function ellipsePath(w: number, h: number): string {
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  return `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0 Z`;
}

function polygonPath(pts: [number, number][]): string {
  if (pts.length === 0) return '';
  return (
    pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') +
    ' Z'
  );
}

function regularStarPath(w: number, h: number, spikes = 5): string {
  const rxOut = w / 2;
  const ryOut = h / 2;
  const rxIn = rxOut * 0.44;
  const ryIn = ryOut * 0.44;
  const pts: [number, number][] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (i * Math.PI) / spikes - Math.PI / 2;
    const rx = i % 2 === 0 ? rxOut : rxIn;
    const ry = i % 2 === 0 ? ryOut : ryIn;
    pts.push([Math.cos(angle) * rx, Math.sin(angle) * ry]);
  }
  return polygonPath(pts);
}

function createEightPorts(): Port[] {
  return [
    ...createDefaultPorts(),
    { id: 'nw', nx: 0, ny: 0, direction: 'any', maxConnections: null },
    { id: 'ne', nx: 1, ny: 0, direction: 'any', maxConnections: null },
    { id: 'se', nx: 1, ny: 1, direction: 'any', maxConnections: null },
    { id: 'sw', nx: 0, ny: 1, direction: 'any', maxConnections: null },
  ];
}

const GENERAL_STYLE: NodeStyle = {
  fill: '#EEF0FF',
  fillType: 'solid',
  stroke: '#4F46E5',
  strokeWidth: 1.5,
  strokeDash: 'solid',
  opacity: 1,
  cornerRadius: 0,
};

const FLOWCHART_STYLE: NodeStyle = {
  fill: '#E0F2FE',
  fillType: 'solid',
  stroke: '#0EA5E9',
  strokeWidth: 1.5,
  strokeDash: 'solid',
  opacity: 1,
  cornerRadius: 6,
};

const NETWORK_STYLE: NodeStyle = {
  fill: '#ECFDF5',
  fillType: 'solid',
  stroke: '#10B981',
  strokeWidth: 1.5,
  strokeDash: 'solid',
  opacity: 1,
  cornerRadius: 8,
};

const UML_STYLE: NodeStyle = {
  fill: '#FFFFFF',
  fillType: 'solid',
  stroke: '#4F46E5',
  strokeWidth: 1.5,
  strokeDash: 'solid',
  opacity: 1,
  cornerRadius: 4,
};

const ERD_STYLE: NodeStyle = {
  fill: '#FFFFFF',
  fillType: 'solid',
  stroke: '#0EA5E9',
  strokeWidth: 1.5,
  strokeDash: 'solid',
  opacity: 1,
  cornerRadius: 4,
};

export const SHAPE_DEFINITIONS: ShapeDefinition[] = [
  // ==================== GENERAL (10) ====================
  {
    type: 'rect',
    category: 'general',
    labelId: 'Persegi',
    labelEn: 'Rectangle',
    defaultW: 130,
    defaultH: 64,
    defaultText: 'Box',
    defaultStyle: { ...GENERAL_STYLE, cornerRadius: 0 },
    createPorts: createEightPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 0) }),
  },
  {
    type: 'rounded',
    category: 'general',
    labelId: 'Persegi Tumpul',
    labelEn: 'Rounded Rect',
    defaultW: 130,
    defaultH: 64,
    defaultText: 'Rounded',
    defaultStyle: { ...GENERAL_STYLE, cornerRadius: 12 },
    createPorts: createEightPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 12) }),
  },
  {
    type: 'ellipse',
    category: 'general',
    labelId: 'Elips',
    labelEn: 'Ellipse',
    defaultW: 120,
    defaultH: 72,
    defaultText: 'Ellipse',
    defaultStyle: { ...GENERAL_STYLE, fill: '#DCFCE7', stroke: '#10B981' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'diamond',
    category: 'general',
    labelId: 'Belah Ketupat',
    labelEn: 'Diamond',
    defaultW: 120,
    defaultH: 88,
    defaultText: 'Diamond',
    defaultStyle: { ...GENERAL_STYLE, fill: '#FEF3C7', stroke: '#F59E0B' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
      ]),
    }),
  },
  {
    type: 'triangle',
    category: 'general',
    labelId: 'Segitiga',
    labelEn: 'Triangle',
    defaultW: 110,
    defaultH: 90,
    defaultText: 'Triangle',
    defaultStyle: { ...GENERAL_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ]),
    }),
  },
  {
    type: 'hexagon',
    category: 'general',
    labelId: 'Heksagon',
    labelEn: 'Hexagon',
    defaultW: 130,
    defaultH: 76,
    defaultText: 'Hexagon',
    defaultStyle: { ...GENERAL_STYLE, fill: '#F3E8FF', stroke: '#8B5CF6' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const dx = Math.min(w * 0.22, 24);
      return {
        outline: polygonPath([
          [-w / 2 + dx, -h / 2],
          [w / 2 - dx, -h / 2],
          [w / 2, 0],
          [w / 2 - dx, h / 2],
          [-w / 2 + dx, h / 2],
          [-w / 2, 0],
        ]),
      };
    },
  },
  {
    type: 'star',
    category: 'general',
    labelId: 'Bintang',
    labelEn: 'Star',
    defaultW: 96,
    defaultH: 96,
    defaultText: 'Star',
    defaultStyle: { ...GENERAL_STYLE, fill: '#FEF3C7', stroke: '#F59E0B' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: regularStarPath(w, h, 5) }),
  },
  {
    type: 'arrow-right',
    category: 'general',
    labelId: 'Panah',
    labelEn: 'Block Arrow',
    defaultW: 130,
    defaultH: 60,
    defaultText: 'Next',
    defaultStyle: { ...GENERAL_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const head = Math.min(w * 0.35, 36);
      const shaftH = hh * 0.48;
      return {
        outline: polygonPath([
          [-hw, -shaftH],
          [hw - head, -shaftH],
          [hw - head, -hh],
          [hw, 0],
          [hw - head, hh],
          [hw - head, shaftH],
          [-hw, shaftH],
        ]),
      };
    },
  },
  {
    type: 'callout',
    category: 'general',
    labelId: 'Callout',
    labelEn: 'Callout',
    defaultW: 140,
    defaultH: 82,
    defaultText: 'Note',
    defaultStyle: { ...GENERAL_STYLE, fill: '#FFF7ED', stroke: '#F59E0B' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const bodyBottom = hh - 16;
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw, -hh],
          [hw, bodyBottom],
          [-hw * 0.15, bodyBottom],
          [-hw * 0.45, hh],
          [-hw * 0.45, bodyBottom],
          [-hw, bodyBottom],
        ]),
      };
    },
  },
  {
    type: 'textbox',
    category: 'general',
    labelId: 'Teks',
    labelEn: 'Text',
    defaultW: 120,
    defaultH: 40,
    defaultText: 'Teks',
    defaultStyle: {
      fill: 'transparent',
      fillType: 'none',
      stroke: 'transparent',
      strokeWidth: 0,
      cornerRadius: 0,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: roundedRectPath(w, h, 0) }),
  },

  // ==================== FLOWCHART (9) ====================
  {
    type: 'process',
    category: 'flowchart',
    labelId: 'Proses',
    labelEn: 'Process',
    defaultW: 140,
    defaultH: 60,
    defaultText: 'Process',
    defaultStyle: { ...FLOWCHART_STYLE, cornerRadius: 8 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 8) }),
  },
  {
    type: 'decision',
    category: 'flowchart',
    labelId: 'Keputusan',
    labelEn: 'Decision',
    defaultW: 140,
    defaultH: 92,
    defaultText: 'Decision?',
    defaultStyle: { ...FLOWCHART_STYLE, fill: '#FEF3C7', stroke: '#F59E0B' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
      ]),
    }),
  },
  {
    type: 'terminator',
    category: 'flowchart',
    labelId: 'Start / End',
    labelEn: 'Terminator',
    defaultW: 136,
    defaultH: 52,
    defaultText: 'Start',
    defaultStyle: { ...FLOWCHART_STYLE, fill: '#EEF0FF', stroke: '#4F46E5', cornerRadius: 26 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: roundedRectPath(w, h, h / 2) }),
  },
  {
    type: 'data',
    category: 'flowchart',
    labelId: 'Data I/O',
    labelEn: 'Data (I/O)',
    defaultW: 140,
    defaultH: 60,
    defaultText: 'Input/Output',
    defaultStyle: { ...FLOWCHART_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const slant = Math.min(w * 0.16, 20);
      return {
        outline: polygonPath([
          [-w / 2 + slant, -h / 2],
          [w / 2, -h / 2],
          [w / 2 - slant, h / 2],
          [-w / 2, h / 2],
        ]),
      };
    },
  },
  {
    type: 'document',
    category: 'flowchart',
    labelId: 'Dokumen',
    labelEn: 'Document',
    defaultW: 136,
    defaultH: 76,
    defaultText: 'Document',
    defaultStyle: { ...FLOWCHART_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const waveY = hh - 10;
      return {
        outline: [
          `M ${-hw} ${-hh}`,
          `H ${hw}`,
          `V ${waveY}`,
          `Q ${hw / 2} ${hh + 8} 0 ${waveY}`,
          `Q ${-hw / 2} ${waveY - 12} ${-hw} ${waveY}`,
          'Z',
        ].join(' '),
      };
    },
  },
  {
    type: 'database',
    category: 'flowchart',
    labelId: 'Database',
    labelEn: 'Database',
    defaultW: 112,
    defaultH: 88,
    defaultText: 'DB',
    defaultStyle: { ...FLOWCHART_STYLE, fill: '#ECFDF5', stroke: '#10B981' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const ry = Math.min(h * 0.16, 14);
      const topY = -hh + ry;
      const botY = hh - ry;
      return {
        outline: [
          `M ${-hw} ${topY}`,
          `A ${hw} ${ry} 0 0 1 ${hw} ${topY}`,
          `V ${botY}`,
          `A ${hw} ${ry} 0 0 1 ${-hw} ${botY}`,
          'Z',
        ].join(' '),
        details: [`M ${-hw} ${topY} A ${hw} ${ry} 0 0 0 ${hw} ${topY}`],
      };
    },
  },
  {
    type: 'manual-input',
    category: 'flowchart',
    labelId: 'Input Manual',
    labelEn: 'Manual Input',
    defaultW: 136,
    defaultH: 64,
    defaultText: 'Manual Input',
    defaultStyle: { ...FLOWCHART_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: polygonPath([
          [-hw, -hh + 14],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ]),
      };
    },
  },
  {
    type: 'delay',
    category: 'flowchart',
    labelId: 'Delay',
    labelEn: 'Delay',
    defaultW: 130,
    defaultH: 60,
    defaultText: 'Delay',
    defaultStyle: { ...FLOWCHART_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const r = hh;
      const straightX = Math.max(-hw, hw - r);
      return {
        outline: [
          `M ${-hw} ${-hh}`,
          `H ${straightX}`,
          `A ${r} ${hh} 0 0 1 ${straightX} ${hh}`,
          `H ${-hw}`,
          'Z',
        ].join(' '),
      };
    },
  },
  {
    type: 'subprocess',
    category: 'flowchart',
    labelId: 'Subproses',
    labelEn: 'Subprocess',
    defaultW: 144,
    defaultH: 64,
    defaultText: 'Subprocess',
    defaultStyle: { ...FLOWCHART_STYLE, cornerRadius: 4 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      const inset = Math.min(14, w * 0.14);
      return {
        outline: roundedRectPath(w, h, r ?? 4),
        details: [
          `M ${-hw + inset} ${-hh} V ${hh}`,
          `M ${hw - inset} ${-hh} V ${hh}`,
        ],
      };
    },
  },

  // ==================== UML (9) ====================
  {
    type: 'uml-class',
    category: 'uml',
    labelId: 'UML Class',
    labelEn: 'UML Class',
    defaultW: 200,
    defaultH: computeUmlClassHeight(createDefaultUmlClassData('class')),
    defaultText: 'User',
    defaultStyle: { ...UML_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 4) }),
    createInitialData: () =>
      createDefaultUmlClassData('class') as unknown as Record<string, unknown>,
  },
  {
    type: 'uml-interface',
    category: 'uml',
    labelId: 'UML Interface',
    labelEn: 'UML Interface',
    defaultW: 200,
    defaultH: computeUmlClassHeight(createDefaultUmlClassData('interface')),
    defaultText: 'Repository',
    defaultStyle: { ...UML_STYLE, stroke: '#8B5CF6' },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 4) }),
    createInitialData: () =>
      createDefaultUmlClassData('interface') as unknown as Record<string, unknown>,
  },
  {
    type: 'uml-abstract',
    category: 'uml',
    labelId: 'Abstract Class',
    labelEn: 'Abstract Class',
    defaultW: 200,
    defaultH: computeUmlClassHeight(createDefaultUmlClassData('abstract', 'BaseEntity')),
    defaultText: 'BaseEntity',
    defaultStyle: { ...UML_STYLE, stroke: '#0EA5E9' },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 4) }),
    createInitialData: () =>
      createDefaultUmlClassData('abstract', 'BaseEntity') as unknown as Record<string, unknown>,
  },
  {
    type: 'uml-enum',
    category: 'uml',
    labelId: 'UML Enum',
    labelEn: 'UML Enum',
    defaultW: 170,
    defaultH: computeUmlClassHeight(createDefaultUmlClassData('enum')),
    defaultText: 'Status',
    defaultStyle: { ...UML_STYLE, stroke: '#10B981' },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 4) }),
    createInitialData: () =>
      createDefaultUmlClassData('enum') as unknown as Record<string, unknown>,
  },
  {
    type: 'uml-note',
    category: 'uml',
    labelId: 'UML Note',
    labelEn: 'UML Note',
    defaultW: 140,
    defaultH: 76,
    defaultText: 'Note',
    defaultStyle: { ...UML_STYLE, fill: '#FEFCE8', stroke: '#CA8A04', cornerRadius: 0 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const fold = 14;
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw - fold, -hh],
          [hw, -hh + fold],
          [hw, hh],
          [-hw, hh],
        ]),
        details: [`M ${hw - fold} ${-hh} V ${-hh + fold} H ${hw}`],
      };
    },
  },
  {
    type: 'uml-lifeline',
    category: 'uml',
    labelId: 'Sequence Lifeline',
    labelEn: 'Sequence Lifeline',
    defaultW: 130,
    defaultH: 320,
    defaultText: ':Service',
    defaultStyle: { ...UML_STYLE, fill: '#EEF0FF', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const headH = Math.min(44, h);
      const top = -h / 2;
      const hw = w / 2;
      return {
        outline: `M ${-hw} ${top} H ${hw} V ${top + headH} H ${-hw} Z`,
        details: [`M 0 ${top + headH} V ${h / 2}`],
      };
    },
  },
  {
    type: 'uml-actor-lifeline',
    category: 'uml',
    labelId: 'Actor Lifeline',
    labelEn: 'Actor Lifeline',
    defaultW: 96,
    defaultH: 320,
    defaultText: 'User',
    defaultStyle: { ...UML_STYLE, fill: '#EEF0FF', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (_w, h) => {
      const top = -h / 2;
      const r = 9;
      return {
        outline: `M ${-r} ${top + r} A ${r} ${r} 0 1 0 ${r} ${top + r} A ${r} ${r} 0 1 0 ${-r} ${top + r} Z`,
        details: [
          `M 0 ${top + r * 2} V ${top + 36}`,
          `M -14 ${top + 24} H 14`,
          `M 0 ${top + 36} L -11 ${top + 48}`,
          `M 0 ${top + 36} L 11 ${top + 48}`,
          `M 0 ${top + 56} V ${h / 2}`,
        ],
      };
    },
  },
  {
    type: 'uml-actor',
    category: 'uml',
    labelId: 'Use Case Actor',
    labelEn: 'Use Case Actor',
    defaultW: 64,
    defaultH: 96,
    defaultText: 'Actor',
    defaultStyle: { ...UML_STYLE, fill: '#FFFFFF' },
    createPorts: createDefaultPorts,
    buildIR: (_w, h) => {
      const top = -h / 2 + 4;
      const r = 11;
      return {
        outline: `M ${-r} ${top + r} A ${r} ${r} 0 1 0 ${r} ${top + r} A ${r} ${r} 0 1 0 ${-r} ${top + r} Z`,
        details: [
          `M 0 ${top + r * 2} V ${top + 50}`,
          `M -18 ${top + 32} H 18`,
          `M 0 ${top + 50} L -14 ${top + 72}`,
          `M 0 ${top + 50} L 14 ${top + 72}`,
        ],
      };
    },
  },
  {
    type: 'uml-usecase',
    category: 'uml',
    labelId: 'Use Case',
    labelEn: 'Use Case',
    defaultW: 150,
    defaultH: 66,
    defaultText: 'Login User',
    defaultStyle: { ...UML_STYLE, fill: '#EEF0FF' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },

  // ==================== ERD (4) ====================
  {
    type: 'erd-entity',
    category: 'erd',
    labelId: 'ERD Entity (Tabel)',
    labelEn: 'ERD Entity Table',
    defaultW: 210,
    defaultH: computeErdEntityHeight(createDefaultErdEntityData()),
    defaultText: 'users',
    defaultStyle: { ...ERD_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 4) }),
    createInitialData: () =>
      createDefaultErdEntityData() as unknown as Record<string, unknown>,
  },
  {
    type: 'erd-weak-entity',
    category: 'erd',
    labelId: 'Weak Entity (Chen)',
    labelEn: 'Weak Entity (Chen)',
    defaultW: 140,
    defaultH: 64,
    defaultText: 'OrderItem',
    defaultStyle: { ...ERD_STYLE, fill: '#E0F2FE', cornerRadius: 0 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: roundedRectPath(w, h, 0),
      details: [roundedRectPath(Math.max(8, w - 10), Math.max(8, h - 10), 0)],
    }),
  },
  {
    type: 'erd-attribute',
    category: 'erd',
    labelId: 'Atribut (Chen)',
    labelEn: 'Attribute (Chen)',
    defaultW: 120,
    defaultH: 54,
    defaultText: 'email',
    defaultStyle: { ...ERD_STYLE, fill: '#F0F9FF' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'erd-relationship',
    category: 'erd',
    labelId: 'Relasi (Chen)',
    labelEn: 'Relationship (Chen)',
    defaultW: 130,
    defaultH: 76,
    defaultText: 'owns',
    defaultStyle: { ...ERD_STYLE, fill: '#FEF3C7', stroke: '#F59E0B' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
      ]),
    }),
  },

  // ==================== NETWORK (9) ====================
  {
    type: 'router',
    category: 'network',
    labelId: 'Router',
    labelEn: 'Router',
    defaultW: 88,
    defaultH: 88,
    defaultText: 'Router',
    defaultStyle: { ...NETWORK_STYLE },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const r = Math.min(w, h) * 0.22;
      return {
        outline: ellipsePath(w, h),
        details: [
          `M ${-r} ${-r} L ${r} ${r}`,
          `M ${r} ${-r} L ${-r} ${r}`,
        ],
      };
    },
  },
  {
    type: 'switch',
    category: 'network',
    labelId: 'Switch',
    labelEn: 'Switch',
    defaultW: 120,
    defaultH: 56,
    defaultText: 'Switch',
    defaultStyle: { ...NETWORK_STYLE, cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({
      outline: roundedRectPath(w, h, r ?? 6),
      details: [
        `M ${-w * 0.25} ${-h * 0.16} H ${w * 0.25}`,
        `M ${-w * 0.25} ${h * 0.16} H ${w * 0.25}`,
      ],
    }),
  },
  {
    type: 'firewall',
    category: 'network',
    labelId: 'Firewall',
    labelEn: 'Firewall',
    defaultW: 112,
    defaultH: 72,
    defaultText: 'Firewall',
    defaultStyle: { ...NETWORK_STYLE, fill: '#FFE4E6', stroke: '#F43F5E', cornerRadius: 4 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: roundedRectPath(w, h, r ?? 4),
        details: [
          `M ${-hw} ${-hh / 3} H ${hw}`,
          `M ${-hw} ${hh / 3} H ${hw}`,
          `M 0 ${-hh} V ${-hh / 3}`,
          `M ${-hw / 2} ${-hh / 3} V ${hh / 3}`,
          `M ${hw / 2} ${-hh / 3} V ${hh / 3}`,
          `M 0 ${hh / 3} V ${hh}`,
        ],
      };
    },
  },
  {
    type: 'server',
    category: 'network',
    labelId: 'Server',
    labelEn: 'Server',
    defaultW: 96,
    defaultH: 96,
    defaultText: 'Server',
    defaultStyle: { ...NETWORK_STYLE, fill: '#F1F5F9', stroke: '#64748B', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: roundedRectPath(w, h, r ?? 6),
        details: [
          `M ${-hw + 8} ${-hh * 0.33} H ${hw - 8}`,
          `M ${-hw + 8} ${hh * 0.33} H ${hw - 8}`,
        ],
      };
    },
  },
  {
    type: 'pc',
    category: 'network',
    labelId: 'PC / Desktop',
    labelEn: 'PC / Desktop',
    defaultW: 108,
    defaultH: 82,
    defaultText: 'PC',
    defaultStyle: { ...NETWORK_STYLE, cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const standY = hh - 14;
      return {
        outline: roundedRectPath(w, h - 14, 6),
        details: [
          `M 0 ${standY - 7} V ${hh}`,
          `M ${-hw * 0.4} ${hh} H ${hw * 0.4}`,
        ],
      };
    },
  },
  {
    type: 'laptop',
    category: 'network',
    labelId: 'Laptop',
    labelEn: 'Laptop',
    defaultW: 116,
    defaultH: 74,
    defaultText: 'Laptop',
    defaultStyle: { ...NETWORK_STYLE, cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: roundedRectPath(w * 0.82, h - 12, 5),
        details: [`M ${-hw} ${hh - 4} H ${hw}`],
      };
    },
  },
  {
    type: 'cloud',
    category: 'network',
    labelId: 'Cloud',
    labelEn: 'Cloud',
    defaultW: 148,
    defaultH: 90,
    defaultText: 'Cloud',
    defaultStyle: { ...NETWORK_STYLE, fill: '#E0F2FE', stroke: '#0EA5E9' },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: [
          `M ${-hw * 0.55} ${hh * 0.65}`,
          `C ${-hw * 0.98} ${hh * 0.65} ${-hw * 0.98} ${-hh * 0.1} ${-hw * 0.52} ${-hh * 0.15}`,
          `C ${-hw * 0.45} ${-hh * 0.88} ${hw * 0.35} ${-hh * 0.92} ${hw * 0.45} ${-hh * 0.2}`,
          `C ${hw * 0.98} ${-hh * 0.2} ${hw * 0.98} ${hh * 0.65} ${hw * 0.52} ${hh * 0.65}`,
          'Z',
        ].join(' '),
      };
    },
  },
  {
    type: 'access-point',
    category: 'network',
    labelId: 'Access Point',
    labelEn: 'Access Point',
    defaultW: 96,
    defaultH: 76,
    defaultText: 'Wi-Fi AP',
    defaultStyle: { ...NETWORK_STYLE, fill: '#F0FDFA', stroke: '#14B8A6', cornerRadius: 10 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({
      outline: roundedRectPath(w, h, r ?? 10),
      details: [
        `M ${-w * 0.18} ${-h * 0.2} Q 0 ${-h * 0.42} ${w * 0.18} ${-h * 0.2}`,
      ],
    }),
  },
  {
    type: 'printer',
    category: 'network',
    labelId: 'Printer',
    labelEn: 'Printer',
    defaultW: 104,
    defaultH: 76,
    defaultText: 'Printer',
    defaultStyle: { ...NETWORK_STYLE, fill: '#F1F5F9', stroke: '#64748B', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: roundedRectPath(w, h * 0.62, r ?? 6),
        details: [
          `M ${-hw * 0.55} ${-hh * 0.31} V ${-hh * 0.8} H ${hw * 0.55} V ${-hh * 0.31}`,
          `M ${-hw * 0.55} ${hh * 0.31} V ${hh * 0.8} H ${hw * 0.55} V ${hh * 0.31}`,
        ],
      };
    },
  },
  {
    type: 'cctv',
    category: 'network',
    labelId: 'Camera CCTV',
    labelEn: 'CCTV Camera',
    defaultW: 112,
    defaultH: 76,
    defaultText: 'CCTV',
    defaultStyle: { ...NETWORK_STYLE, fill: '#F0F9FF', stroke: '#0284C7', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      // Clean surveillance camera body + angled visor + lens + wall mounting arm
      return {
        outline: polygonPath([
          [-hw * 0.72, -hh * 0.58],
          [hw * 0.68, -hh * 0.58],
          [hw * 0.88, -hh * 0.14],
          [hw * 0.52, hh * 0.24],
          [-hw * 0.72, hh * 0.24],
        ]),
        details: [
          // Protruding camera lens ring
          `M ${(hw * 0.52).toFixed(2)} ${(-hh * 0.36).toFixed(2)} L ${(hw * 0.86).toFixed(2)} ${(-hh * 0.14).toFixed(2)} L ${(hw * 0.62).toFixed(2)} ${(hh * 0.12).toFixed(2)}`,
          // Mounting arm & wall bracket plate
          `M ${(-hw * 0.22).toFixed(2)} ${(hh * 0.24).toFixed(2)} L ${(-hw * 0.42).toFixed(2)} ${(hh * 0.76).toFixed(2)} H ${(-hw * 0.86).toFixed(2)}`,
          `M ${(-hw * 0.86).toFixed(2)} ${(hh * 0.42).toFixed(2)} V ${(hh * 0.94).toFixed(2)}`,
          // Status LED dot
          `M ${(-hw * 0.5).toFixed(2)} ${(-hh * 0.32).toFixed(2)} H ${(-hw * 0.34).toFixed(2)}`,
        ],
      };
    },
  },
  {
    type: 'pabx',
    category: 'network',
    labelId: 'PABX',
    labelEn: 'PABX / PBX',
    defaultW: 120,
    defaultH: 78,
    defaultText: 'PABX',
    defaultStyle: { ...NETWORK_STYLE, fill: '#EEF2FF', stroke: '#4F46E5', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: roundedRectPath(w, h * 0.76, r ?? 6),
        details: [
          // Telephone handset silhouette resting across top of PBX box
          `M ${(-hw * 0.56).toFixed(2)} ${(-hh * 0.38).toFixed(2)} Q 0 ${(-hh * 0.96).toFixed(2)} ${(hw * 0.56).toFixed(2)} ${(-hh * 0.38).toFixed(2)}`,
          `M ${(-hw * 0.64).toFixed(2)} ${(-hh * 0.38).toFixed(2)} H ${(-hw * 0.34).toFixed(2)}`,
          `M ${(hw * 0.34).toFixed(2)} ${(-hh * 0.38).toFixed(2)} H ${(hw * 0.64).toFixed(2)}`,
          // Telecom trunk & extension port indicators along bottom bar
          `M ${(-hw * 0.72).toFixed(2)} ${(hh * 0.14).toFixed(2)} H ${(hw * 0.72).toFixed(2)}`,
          `M ${(-hw * 0.52).toFixed(2)} ${(hh * 0.32).toFixed(2)} H ${(-hw * 0.36).toFixed(2)} M ${(-hw * 0.18).toFixed(2)} ${(hh * 0.32).toFixed(2)} H ${(-hw * 0.02).toFixed(2)} M ${(hw * 0.16).toFixed(2)} ${(hh * 0.32).toFixed(2)} H ${(hw * 0.32).toFixed(2)} M ${(hw * 0.48).toFixed(2)} ${(hh * 0.32).toFixed(2)} H ${(hw * 0.64).toFixed(2)}`,
        ],
      };
    },
  },
  {
    type: 'machine',
    category: 'network',
    labelId: 'Machine',
    labelEn: 'Machine',
    defaultW: 112,
    defaultH: 84,
    defaultText: 'Machine',
    defaultStyle: { ...NETWORK_STYLE, fill: '#FEF3C7', stroke: '#D97706', cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      const hh = h / 2;
      const gR = Math.min(w, h) * 0.16;
      const gCy = -hh * 0.16;
      return {
        outline: roundedRectPath(w, h * 0.84, r ?? 6),
        details: [
          // Top control header bar & bottom feet
          `M ${(-hw + 4).toFixed(2)} ${(hh * 0.24).toFixed(2)} H ${(hw - 4).toFixed(2)}`,
          `M ${(-hw * 0.58).toFixed(2)} ${(hh * 0.42).toFixed(2)} V ${(hh * 0.62).toFixed(2)} M ${(hw * 0.58).toFixed(2)} ${(hh * 0.42).toFixed(2)} V ${(hh * 0.62).toFixed(2)}`,
          // Gear / cog emblem inside machine body
          `M ${(-gR).toFixed(2)} ${gCy.toFixed(2)} A ${gR.toFixed(2)} ${gR.toFixed(2)} 0 1 0 ${gR.toFixed(2)} ${gCy.toFixed(2)} A ${gR.toFixed(2)} ${gR.toFixed(2)} 0 1 0 ${(-gR).toFixed(2)} ${gCy.toFixed(2)}`,
          `M 0 ${(gCy - gR * 1.45).toFixed(2)} V ${(gCy - gR * 0.85).toFixed(2)} M 0 ${(gCy + gR * 0.85).toFixed(2)} V ${(gCy + gR * 1.45).toFixed(2)} M ${(-gR * 1.45).toFixed(2)} ${gCy.toFixed(2)} H ${(-gR * 0.85).toFixed(2)} M ${(gR * 0.85).toFixed(2)} ${gCy.toFixed(2)} H ${(gR * 1.45).toFixed(2)}`,
        ],
      };
    },
  },

  // ==================== BPMN 2.0 (v1.1) ====================
  {
    type: 'bpmn-start',
    category: 'bpmn',
    labelId: 'BPMN Start Event',
    labelEn: 'BPMN Start Event',
    defaultW: 52,
    defaultH: 52,
    defaultText: '',
    defaultStyle: { fill: '#DCFCE7', fillType: 'solid', stroke: '#16A34A', strokeWidth: 1.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'bpmn-end',
    category: 'bpmn',
    labelId: 'BPMN End Event',
    labelEn: 'BPMN End Event',
    defaultW: 52,
    defaultH: 52,
    defaultText: '',
    defaultStyle: { fill: '#FFE4E6', fillType: 'solid', stroke: '#DC2626', strokeWidth: 3.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'bpmn-task',
    category: 'bpmn',
    labelId: 'BPMN Task',
    labelEn: 'BPMN Task',
    defaultW: 148,
    defaultH: 68,
    defaultText: 'User Task',
    defaultStyle: { fill: '#EEF0FF', fillType: 'solid', stroke: '#4F46E5', strokeWidth: 1.5, cornerRadius: 10 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 10) }),
  },
  {
    type: 'bpmn-gateway',
    category: 'bpmn',
    labelId: 'BPMN Gateway',
    labelEn: 'BPMN Gateway',
    defaultW: 68,
    defaultH: 68,
    defaultText: '',
    defaultStyle: { fill: '#FEF3C7', fillType: 'solid', stroke: '#D97706', strokeWidth: 1.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
      ]),
      details: [
        `M ${-w * 0.16} ${-h * 0.16} L ${w * 0.16} ${h * 0.16}`,
        `M ${w * 0.16} ${-h * 0.16} L ${-w * 0.16} ${h * 0.16}`,
      ],
    }),
  },
  {
    type: 'bpmn-data',
    category: 'bpmn',
    labelId: 'BPMN Data Object',
    labelEn: 'BPMN Data Object',
    defaultW: 84,
    defaultH: 96,
    defaultText: 'Data',
    defaultStyle: { fill: '#FFFFFF', fillType: 'solid', stroke: '#64748B', strokeWidth: 1.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const f = 16;
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw - f, -hh],
          [hw, -hh + f],
          [hw, hh],
          [-hw, hh],
        ]),
        details: [`M ${hw - f} ${-hh} V ${-hh + f} H ${hw}`],
      };
    },
  },

  // ==================== UML EXTENDED (v1.1) ====================
  {
    type: 'uml-initial',
    category: 'uml',
    labelId: 'Activity Initial',
    labelEn: 'Activity Initial',
    defaultW: 32,
    defaultH: 32,
    defaultText: '',
    defaultStyle: { fill: '#1B1F27', fillType: 'solid', stroke: '#1B1F27', strokeWidth: 1.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'uml-final',
    category: 'uml',
    labelId: 'Activity Final',
    labelEn: 'Activity Final',
    defaultW: 36,
    defaultH: 36,
    defaultText: '',
    defaultStyle: { fill: '#FFFFFF', fillType: 'solid', stroke: '#1B1F27', strokeWidth: 2 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: ellipsePath(w, h),
      details: [ellipsePath(w * 0.52, h * 0.52)],
    }),
  },
  {
    type: 'uml-fork',
    category: 'uml',
    labelId: 'Fork / Join Bar',
    labelEn: 'Fork / Join Bar',
    defaultW: 140,
    defaultH: 14,
    defaultText: '',
    defaultStyle: { fill: '#1B1F27', fillType: 'solid', stroke: '#1B1F27', strokeWidth: 1, cornerRadius: 3 },
    createPorts: createEightPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 3) }),
  },
  {
    type: 'uml-component',
    category: 'uml',
    labelId: 'UML Component',
    labelEn: 'UML Component',
    defaultW: 160,
    defaultH: 80,
    defaultText: '«component»\nOrderAPI',
    defaultStyle: { ...UML_STYLE, fill: '#EEF0FF', cornerRadius: 4 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => {
      const hw = w / 2;
      return {
        outline: roundedRectPath(w, h, r ?? 4),
        details: [
          `M ${-hw - 8} -18 H ${-hw + 8} V -6 H ${-hw - 8} Z`,
          `M ${-hw - 8} 6 H ${-hw + 8} V 18 H ${-hw - 8} Z`,
        ],
      };
    },
  },

  // ==================== C4 MODEL & CLOUD (v1.1) ====================
  {
    type: 'c4-person',
    category: 'c4-cloud',
    labelId: 'C4 Person',
    labelEn: 'C4 Person',
    defaultW: 144,
    defaultH: 100,
    defaultText: 'Customer\n[Person]',
    defaultStyle: { fill: '#1E3A8A', fillType: 'solid', stroke: '#1D4ED8', strokeWidth: 1.5, cornerRadius: 12 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 12) }),
  },
  {
    type: 'c4-system',
    category: 'c4-cloud',
    labelId: 'C4 System',
    labelEn: 'C4 System',
    defaultW: 168,
    defaultH: 88,
    defaultText: 'Core Platform\n[Software System]',
    defaultStyle: { fill: '#DBEAFE', fillType: 'solid', stroke: '#2563EB', strokeWidth: 1.5, cornerRadius: 8 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 8) }),
  },
  {
    type: 'c4-container',
    category: 'c4-cloud',
    labelId: 'C4 Container',
    labelEn: 'C4 Container',
    defaultW: 168,
    defaultH: 88,
    defaultText: 'API Service\n[Container: Node/TS]',
    defaultStyle: { fill: '#E0F2FE', fillType: 'solid', stroke: '#0284C7', strokeWidth: 1.5, cornerRadius: 8 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 8) }),
  },
  {
    type: 'cloud-k8s',
    category: 'c4-cloud',
    labelId: 'Kubernetes Pod',
    labelEn: 'Kubernetes Pod',
    defaultW: 112,
    defaultH: 96,
    defaultText: 'K8s Pod',
    defaultStyle: { fill: '#EFF6FF', fillType: 'solid', stroke: '#3B82F6', strokeWidth: 1.5 },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const dx = w * 0.24;
      return {
        outline: polygonPath([
          [-w / 2 + dx, -h / 2],
          [w / 2 - dx, -h / 2],
          [w / 2, 0],
          [w / 2 - dx, h / 2],
          [-w / 2 + dx, h / 2],
          [-w / 2, 0],
        ]),
      };
    },
  },

  // ==================== WIREFRAME / UI (v1.2) ====================
  {
    type: 'ui-browser',
    category: 'wireframe',
    labelId: 'Browser Frame',
    labelEn: 'Browser Frame',
    defaultW: 260,
    defaultH: 170,
    defaultText: 'Web App Preview',
    defaultStyle: { fill: '#FFFFFF', fillType: 'solid', stroke: '#94A3B8', strokeWidth: 1.5, cornerRadius: 8 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({
      outline: roundedRectPath(w, h, r ?? 8),
      details: [`M ${-w / 2} ${-h / 2 + 24} H ${w / 2}`],
    }),
  },
  {
    type: 'ui-button',
    category: 'wireframe',
    labelId: 'UI Button',
    labelEn: 'UI Button',
    defaultW: 120,
    defaultH: 38,
    defaultText: 'Submit',
    defaultStyle: { fill: '#4F46E5', fillType: 'solid', stroke: '#4338CA', strokeWidth: 1.5, cornerRadius: 8 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 8) }),
  },
  {
    type: 'ui-input',
    category: 'wireframe',
    labelId: 'UI Input Field',
    labelEn: 'UI Input Field',
    defaultW: 180,
    defaultH: 38,
    defaultText: 'Enter email...',
    defaultStyle: { fill: '#F8FAFC', fillType: 'solid', stroke: '#CBD5E1', strokeWidth: 1.5, cornerRadius: 6 },
    createPorts: createDefaultPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 6) }),
  },

  // --- UML 2.5 ACTIVITY DIAGRAM (11 shapes) ---
  {
    type: 'act-initial',
    category: 'activity',
    labelId: 'Initial Node (Mulai)',
    labelEn: 'Initial Node',
    defaultW: 34,
    defaultH: 34,
    defaultText: '',
    defaultStyle: {
      fill: '#1E293B',
      fillType: 'solid',
      stroke: '#0F172A',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({ outline: ellipsePath(w, h) }),
  },
  {
    type: 'act-action',
    category: 'activity',
    labelId: 'Action / Aktivitas',
    labelEn: 'Action',
    defaultW: 150,
    defaultH: 54,
    defaultText: 'Action',
    defaultStyle: {
      fill: '#EFF6FF',
      fillType: 'solid',
      stroke: '#2563EB',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
      cornerRadius: 18,
    },
    createPorts: createEightPorts,
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 18) }),
  },
  {
    type: 'act-decision',
    category: 'activity',
    labelId: 'Decision / Merge',
    labelEn: 'Decision / Merge',
    defaultW: 54,
    defaultH: 54,
    defaultText: '',
    defaultStyle: {
      fill: '#FEF3C7',
      fillType: 'solid',
      stroke: '#D97706',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: polygonPath([
        [0, -h / 2],
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
      ]),
    }),
  },
  {
    type: 'act-fork-h',
    category: 'activity',
    labelId: 'Fork / Join (Horizontal)',
    labelEn: 'Fork / Join (H)',
    defaultW: 160,
    defaultH: 10,
    defaultText: '',
    defaultStyle: {
      fill: '#1E293B',
      fillType: 'solid',
      stroke: '#0F172A',
      strokeWidth: 1,
      strokeDash: 'solid',
      opacity: 1,
      cornerRadius: 3,
    },
    createPorts: () => [
      { id: 'n1', nx: 0.25, ny: 0, direction: 'N', maxConnections: null },
      { id: 'n', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
      { id: 'n2', nx: 0.75, ny: 0, direction: 'N', maxConnections: null },
      { id: 's1', nx: 0.25, ny: 1, direction: 'S', maxConnections: null },
      { id: 's', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
      { id: 's2', nx: 0.75, ny: 1, direction: 'S', maxConnections: null },
    ],
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 3) }),
  },
  {
    type: 'act-fork-v',
    category: 'activity',
    labelId: 'Fork / Join (Vertikal)',
    labelEn: 'Fork / Join (V)',
    defaultW: 10,
    defaultH: 140,
    defaultText: '',
    defaultStyle: {
      fill: '#1E293B',
      fillType: 'solid',
      stroke: '#0F172A',
      strokeWidth: 1,
      strokeDash: 'solid',
      opacity: 1,
      cornerRadius: 3,
    },
    createPorts: () => [
      { id: 'w1', nx: 0, ny: 0.25, direction: 'W', maxConnections: null },
      { id: 'w', nx: 0, ny: 0.5, direction: 'W', maxConnections: null },
      { id: 'w2', nx: 0, ny: 0.75, direction: 'W', maxConnections: null },
      { id: 'e1', nx: 1, ny: 0.25, direction: 'E', maxConnections: null },
      { id: 'e', nx: 1, ny: 0.5, direction: 'E', maxConnections: null },
      { id: 'e2', nx: 1, ny: 0.75, direction: 'E', maxConnections: null },
    ],
    buildIR: (w, h, r) => ({ outline: roundedRectPath(w, h, r ?? 3) }),
  },
  {
    type: 'act-send-signal',
    category: 'activity',
    labelId: 'Send Signal',
    labelEn: 'Send Signal',
    defaultW: 150,
    defaultH: 50,
    defaultText: 'Send Signal',
    defaultStyle: {
      fill: '#EEF2FF',
      fillType: 'solid',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const tip = Math.min(22, w * 0.22);
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw - tip, -hh],
          [hw, 0],
          [hw - tip, hh],
          [-hw, hh],
        ]),
      };
    },
  },
  {
    type: 'act-accept-event',
    category: 'activity',
    labelId: 'Accept Event',
    labelEn: 'Accept Event',
    defaultW: 150,
    defaultH: 50,
    defaultText: 'Accept Event',
    defaultStyle: {
      fill: '#F0FDF4',
      fillType: 'solid',
      stroke: '#16A34A',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      const notch = Math.min(22, w * 0.22);
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
          [-hw + notch, 0],
        ]),
      };
    },
  },
  {
    type: 'act-time-event',
    category: 'activity',
    labelId: 'Time Event',
    labelEn: 'Accept Time Event',
    defaultW: 48,
    defaultH: 56,
    defaultText: '',
    defaultStyle: {
      fill: '#FFF7ED',
      fillType: 'solid',
      stroke: '#EA580C',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const hw = w / 2;
      const hh = h / 2;
      return {
        outline: polygonPath([
          [-hw, -hh],
          [hw, -hh],
          [0, 0],
          [hw, hh],
          [-hw, hh],
          [0, 0],
        ]),
      };
    },
  },
  {
    type: 'act-flow-final',
    category: 'activity',
    labelId: 'Flow Final',
    labelEn: 'Flow Final',
    defaultW: 36,
    defaultH: 36,
    defaultText: '',
    defaultStyle: {
      fill: '#FFFFFF',
      fillType: 'solid',
      stroke: '#1E293B',
      strokeWidth: 1.8,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const dx = (w / 2) * 0.707;
      const dy = (h / 2) * 0.707;
      return {
        outline: ellipsePath(w, h),
        details: [
          `M ${(-dx).toFixed(2)} ${(-dy).toFixed(2)} L ${dx.toFixed(2)} ${dy.toFixed(2)}`,
          `M ${dx.toFixed(2)} ${(-dy).toFixed(2)} L ${(-dx).toFixed(2)} ${dy.toFixed(2)}`,
        ],
      };
    },
  },
  {
    type: 'act-final',
    category: 'activity',
    labelId: 'Activity Final (Selesai)',
    labelEn: 'Activity Final',
    defaultW: 38,
    defaultH: 38,
    defaultText: '',
    defaultStyle: {
      fill: '#FFFFFF',
      fillType: 'solid',
      stroke: '#1E293B',
      strokeWidth: 1.8,
      strokeDash: 'solid',
      opacity: 1,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => {
      const outer = ellipsePath(w, h);
      const inner = ellipsePath(w * 0.56, h * 0.56);
      return {
        outline: outer,
        subLayers: [
          {
            d: outer,
            closed: true,
            fill: 'inherit',
            stroke: 'inherit',
            strokeWidth: 1.8,
          },
          {
            d: inner,
            closed: true,
            fill: '#1E293B',
            stroke: 'none',
          },
        ],
      };
    },
  },
  {
    type: 'act-object',
    category: 'activity',
    labelId: 'Object / Data Node',
    labelEn: 'Object Node',
    defaultW: 132,
    defaultH: 50,
    defaultText: 'Object',
    defaultStyle: {
      fill: '#F8FAFC',
      fillType: 'solid',
      stroke: '#475569',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
      cornerRadius: 2,
    },
    createPorts: createDefaultPorts,
    buildIR: (w, h) => ({
      outline: roundedRectPath(w, h, 2),
      details: [`M ${(-w / 2).toFixed(2)} ${(-h / 2 + 12).toFixed(2)} H ${(w / 2).toFixed(2)}`],
    }),
  },
];

const REGISTRY_MAP = new Map<string, ShapeDefinition>(
  SHAPE_DEFINITIONS.map((def) => [def.type, def])
);

const BUILTIN_SHAPE_TYPES = new Set<string>(SHAPE_DEFINITIONS.map((def) => def.type));
let registryRevision = 0;

export function getShapeRegistryRevision(): number {
  return registryRevision;
}

/**
 * Dynamically registers a user-authored Custom Shape into the live registry.
 */
export function registerCustomShape(def: ShapeDefinition): void {
  const normalized: ShapeDefinition = BUILTIN_SHAPE_TYPES.has(def.type)
    ? def
    : { ...def, isCustom: true };
  const existingIdx = SHAPE_DEFINITIONS.findIndex((d) => d.type === normalized.type);
  if (existingIdx >= 0) {
    SHAPE_DEFINITIONS[existingIdx] = normalized;
  } else {
    SHAPE_DEFINITIONS.push(normalized);
  }
  REGISTRY_MAP.set(normalized.type, normalized);
  registryRevision += 1;
}

/**
 * Removes a user-authored Custom Shape from the live registry (never deletes built-in shapes).
 */
export function unregisterCustomShape(shapeType: string): boolean {
  if (BUILTIN_SHAPE_TYPES.has(shapeType)) return false;
  const idx = SHAPE_DEFINITIONS.findIndex((d) => d.type === shapeType);
  if (idx < 0) return false;
  SHAPE_DEFINITIONS.splice(idx, 1);
  REGISTRY_MAP.delete(shapeType);
  registryRevision += 1;
  return true;
}

export function getCustomShapeDefinitions(): ShapeDefinition[] {
  return SHAPE_DEFINITIONS.filter((d) => Boolean(d.isCustom));
}

export function createDefinitionFromCustomRecord(
  record: CustomShapeRecord,
  scopeOverride?: 'project' | 'app' | 'both'
): ShapeDefinition {
  const fallback: CustomShapeFallbackData = {
    pathD: record.pathD,
    pathBoxW: record.pathBoxW ?? record.defaultW ?? 120,
    pathBoxH: record.pathBoxH ?? record.defaultH ?? 96,
    vertices: record.vertices ? record.vertices.map((v) => ({ ...v })) : undefined,
    closed: record.closed !== false,
    elements: record.elements ? structuredClone(record.elements) : undefined,
  };
  const savedPorts =
    record.ports && record.ports.length > 0
      ? record.ports.map((p) => ({ ...p }))
      : createDefaultPorts();

  return {
    type: record.id,
    category: 'general',
    labelId: record.name || 'Custom Shape',
    labelEn: record.name || 'Custom Shape',
    defaultW: Math.max(40, record.defaultW || 120),
    defaultH: Math.max(40, record.defaultH || 96),
    defaultText: record.name || 'Custom',
    defaultStyle: {
      fill: record.fill || '#EEF0FF',
      fillType: 'solid',
      stroke: record.stroke || '#4F46E5',
      strokeWidth: record.strokeWidth ?? 1.5,
      strokeDash: 'solid',
      opacity: 1,
      cornerRadius: 0,
    },
    createPorts: () => savedPorts.map((p) => ({ ...p })),
    buildIR: (w, h) => ({
      outline: buildCustomShapeOutline(fallback, w, h),
      subLayers: buildCustomShapeSubLayers(fallback, w, h),
    }),
    createInitialData: () => ({
      customShapeFallback: structuredClone(fallback),
    }),
    isCustom: true,
    customScope: scopeOverride ?? record.scope,
    customRecord: structuredClone(record),
  };
}

/**
 * Synchronizes the live shape registry with both Project-scoped (`doc.customShapes`)
 * and Global App-scoped custom shapes, removing stale custom definitions from previous documents.
 */
export function syncCustomShapesToRegistry(
  projectShapes: CustomShapeRecord[] = [],
  globalShapes: CustomShapeRecord[] = []
): ShapeDefinition[] {
  // Remove previous dynamic custom shapes that came from sync
  for (let i = SHAPE_DEFINITIONS.length - 1; i >= 0; i--) {
    const def = SHAPE_DEFINITIONS[i];
    if (def.isCustom && !BUILTIN_SHAPE_TYPES.has(def.type)) {
      SHAPE_DEFINITIONS.splice(i, 1);
      REGISTRY_MAP.delete(def.type);
    }
  }

  const projectMap = new Map<string, CustomShapeRecord>();
  for (const r of projectShapes) projectMap.set(r.id, r);
  const globalMap = new Map<string, CustomShapeRecord>();
  for (const r of globalShapes) globalMap.set(r.id, r);

  const allIds = new Set<string>([...globalMap.keys(), ...projectMap.keys()]);
  const registered: ShapeDefinition[] = [];

  for (const id of allIds) {
    const inProj = projectMap.get(id);
    const inGlob = globalMap.get(id);
    const primary = inProj ?? inGlob!;
    const scope: 'project' | 'app' | 'both' =
      inProj && inGlob ? 'both' : inProj ? 'project' : 'app';
    const def = createDefinitionFromCustomRecord(primary, scope);
    SHAPE_DEFINITIONS.push(def);
    REGISTRY_MAP.set(def.type, def);
    registered.push(def);
  }

  registryRevision += 1;
  return registered;
}

export function getShapeDefinition(shapeType: string): ShapeDefinition {
  return REGISTRY_MAP.get(shapeType) ?? REGISTRY_MAP.get('rect')!;
}

export function buildShapePathIR(
  shape: Pick<ShapeNode, 'shapeType' | 'w' | 'h' | 'style'> & {
    data?: Record<string, unknown>;
  }
): ShapePathIR {
  const registered = REGISTRY_MAP.get(shape.shapeType);
  if (registered) {
    return registered.buildIR(shape.w, shape.h, shape.style.cornerRadius);
  }
  // Safe fallback: if a custom shape was deleted from Library, existing canvas nodes stay intact!
  const fallback = shape.data?.customShapeFallback as CustomShapeFallbackData | undefined;
  if (
    fallback &&
    (fallback.pathD ||
      (fallback.vertices && fallback.vertices.length >= 2) ||
      (fallback.elements && fallback.elements.length > 0))
  ) {
    return {
      outline: buildCustomShapeOutline(fallback, shape.w, shape.h),
      subLayers: buildCustomShapeSubLayers(fallback, shape.w, shape.h),
    };
  }
  return REGISTRY_MAP.get('rect')!.buildIR(shape.w, shape.h, shape.style.cornerRadius);
}

export function getShapesByCategory(category: ShapeCategory): ShapeDefinition[] {
  return SHAPE_DEFINITIONS.filter((d) => d.category === category);
}

export function searchShapes(query: string, lang: 'id' | 'en' = 'id'): ShapeDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SHAPE_DEFINITIONS];
  return SHAPE_DEFINITIONS.filter(
    (d) =>
      d.type.toLowerCase().includes(q) ||
      d.labelId.toLowerCase().includes(q) ||
      d.labelEn.toLowerCase().includes(q) ||
      (lang === 'id' ? d.labelId : d.labelEn).toLowerCase().includes(q)
  );
}

export function createShapeNodeFromDefinition(
  shapeType: string,
  id: string,
  centerX: number,
  centerY: number
): ShapeNode {
  const def = getShapeDefinition(shapeType);
  return {
    id,
    kind: 'shape',
    shapeType: def.type,
    parentId: null,
    x: Math.round(centerX - def.defaultW / 2),
    y: Math.round(centerY - def.defaultH / 2),
    w: def.defaultW,
    h: def.defaultH,
    rotation: 0,
    style: { ...def.defaultStyle },
    text: {
      content: def.defaultText,
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 13,
      color: '#1B1F27',
      alignH: 'center',
      alignV: 'middle',
    },
    ports: def.createPorts(),
    data: def.createInitialData ? def.createInitialData() : undefined,
  };
}

export interface ContainerDefinition {
  /** Unique library key (defaults to containerType; allows horizontal/vertical swimlane presets) */
  presetId: string;
  containerType: ContainerNode['containerType'];
  labelId: string;
  labelEn: string;
  defaultW: number;
  defaultH: number;
  defaultTitle: string;
  defaultStyle: NodeStyle;
  defaultData?: Record<string, unknown>;
  /** Optional category placement so UML Boundary & Activity Swimlanes appear directly inside their libraries */
  categories?: ShapeCategory[];
  searchKeywords?: string;
}

export const CONTAINER_DEFINITIONS: ContainerDefinition[] = [
  {
    presetId: 'uml-boundary',
    containerType: 'uml-boundary',
    labelId: 'Use Case Boundary',
    labelEn: 'Use Case Boundary',
    defaultW: 340,
    defaultH: 300,
    defaultTitle: 'System Boundary',
    defaultStyle: {
      fill: 'rgba(14, 165, 233, 0.04)',
      fillType: 'solid',
      stroke: '#0EA5E9',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 6,
    },
    categories: ['uml'],
    searchKeywords: 'usecase use case system boundary kotak batas',
  },
  {
    presetId: 'swimlane-horizontal',
    containerType: 'swimlane',
    labelId: 'Swimlane Horizontal',
    labelEn: 'Horizontal Swimlane',
    defaultW: 720,
    defaultH: 388,
    defaultTitle: 'Aktivitas Proses',
    defaultStyle: {
      fill: '#FFFFFF',
      fillType: 'solid',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 4,
    },
    defaultData: createDefaultSwimlaneData('horizontal') as unknown as Record<string, unknown>,
    categories: ['activity'],
    searchKeywords: 'swimlane horizontal baris lane partition activity',
  },
  {
    presetId: 'swimlane-vertical',
    containerType: 'swimlane',
    labelId: 'Swimlane Vertikal',
    labelEn: 'Vertical Swimlane',
    defaultW: 480,
    defaultH: 480,
    defaultTitle: 'Aktivitas Proses',
    defaultStyle: {
      fill: '#FFFFFF',
      fillType: 'solid',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 4,
    },
    defaultData: createDefaultSwimlaneData('vertical') as unknown as Record<string, unknown>,
    categories: ['activity'],
    searchKeywords: 'swimlane vertical vertikal kolom lane partition activity',
  },
  {
    presetId: 'uml-package',
    containerType: 'uml-package',
    labelId: 'UML Package',
    labelEn: 'UML Package',
    defaultW: 360,
    defaultH: 240,
    defaultTitle: 'com.nodo.core',
    defaultStyle: {
      fill: 'rgba(79, 70, 229, 0.05)',
      fillType: 'solid',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 4,
    },
    searchKeywords: 'uml package folder container',
  },
  {
    presetId: 'uml-fragment',
    containerType: 'uml-fragment',
    labelId: 'Sequence Fragment',
    labelEn: 'Sequence Fragment',
    defaultW: 380,
    defaultH: 170,
    defaultTitle: 'alt',
    defaultStyle: {
      fill: 'rgba(139, 92, 246, 0.04)',
      fillType: 'solid',
      stroke: '#8B5CF6',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 2,
    },
    defaultData: { operator: 'alt', guard: '[isValid]' },
    searchKeywords: 'uml sequence fragment alt loop opt',
  },
  {
    presetId: 'network-subnet',
    containerType: 'network-subnet',
    labelId: 'Subnet / VLAN',
    labelEn: 'Subnet / VLAN',
    defaultW: 380,
    defaultH: 220,
    defaultTitle: 'VLAN 10 · 10.0.1.0/24',
    defaultStyle: {
      fill: 'rgba(16, 185, 129, 0.05)',
      fillType: 'solid',
      stroke: '#10B981',
      strokeWidth: 1.5,
      strokeDash: 'dashed',
      cornerRadius: 8,
    },
    defaultData: { cidr: '10.0.1.0/24', vlan: 'VLAN 10' },
    searchKeywords: 'network subnet vlan jaringan cidr',
  },
  {
    presetId: 'frame',
    containerType: 'frame',
    labelId: 'Frame Container',
    labelEn: 'Frame Container',
    defaultW: 360,
    defaultH: 240,
    defaultTitle: 'Section',
    defaultStyle: {
      fill: 'rgba(100, 116, 139, 0.05)',
      fillType: 'solid',
      stroke: '#64748B',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 8,
    },
    searchKeywords: 'frame section container box',
  },
];

export function createContainerNodeFromDefinition(
  presetOrType: string,
  id: string,
  centerX: number,
  centerY: number
): ContainerNode {
  const def =
    CONTAINER_DEFINITIONS.find((c) => c.presetId === presetOrType) ??
    CONTAINER_DEFINITIONS.find((c) => c.containerType === presetOrType) ??
    CONTAINER_DEFINITIONS[0];
  return {
    id,
    kind: 'container',
    containerType: def.containerType,
    parentId: null,
    x: Math.round(centerX - def.defaultW / 2),
    y: Math.round(centerY - def.defaultH / 2),
    w: def.defaultW,
    h: def.defaultH,
    title: def.defaultTitle,
    collapsed: false,
    style: { ...def.defaultStyle },
    data: def.defaultData ? structuredClone(def.defaultData) : undefined,
  };
}

export interface DiagramModeConfig {
  mode: DiagramMode;
  labelId: string;
  labelEn: string;
  priorityCategories: ShapeCategory[];
  defaultConnector: {
    routing: 'straight' | 'orthogonal' | 'curved';
    arrowStart: string;
    arrowEnd: string;
    strokeDash: 'solid' | 'dashed';
    defaultLabel?: string;
    sequenceMessageKind?: 'sync';
  };
}

export const DIAGRAM_MODE_CONFIGS: DiagramModeConfig[] = [
  {
    mode: 'general',
    labelId: 'Umum',
    labelEn: 'General',
    priorityCategories: [
      'general',
      'flowchart',
      'activity',
      'uml',
      'erd',
      'network',
      'bpmn',
      'c4-cloud',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'none',
      arrowEnd: 'arrow',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'flowchart',
    labelId: 'Flowchart',
    labelEn: 'Flowchart',
    priorityCategories: [
      'flowchart',
      'activity',
      'bpmn',
      'general',
      'uml',
      'erd',
      'network',
      'c4-cloud',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'none',
      arrowEnd: 'arrow',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'uml-activity',
    labelId: 'Activity Diagram',
    labelEn: 'Activity Diagram',
    priorityCategories: [
      'activity',
      'flowchart',
      'uml',
      'bpmn',
      'general',
      'erd',
      'c4-cloud',
      'network',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'none',
      arrowEnd: 'arrow',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'uml-class',
    labelId: 'UML Class',
    labelEn: 'UML Class',
    priorityCategories: [
      'uml',
      'activity',
      'general',
      'erd',
      'c4-cloud',
      'flowchart',
      'bpmn',
      'network',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'none',
      arrowEnd: 'uml-inheritance',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'uml-sequence',
    labelId: 'UML Sequence',
    labelEn: 'UML Sequence',
    priorityCategories: [
      'uml',
      'activity',
      'general',
      'flowchart',
      'bpmn',
      'erd',
      'c4-cloud',
      'network',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'straight',
      arrowStart: 'none',
      arrowEnd: 'arrow',
      strokeDash: 'solid',
      defaultLabel: 'request()',
      sequenceMessageKind: 'sync',
    },
  },
  {
    mode: 'uml-usecase',
    labelId: 'UML Use Case',
    labelEn: 'UML Use Case',
    priorityCategories: [
      'uml',
      'activity',
      'wireframe',
      'general',
      'flowchart',
      'bpmn',
      'erd',
      'c4-cloud',
      'network',
    ],
    defaultConnector: {
      routing: 'straight',
      arrowStart: 'none',
      arrowEnd: 'none',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'erd',
    labelId: 'ERD (Database)',
    labelEn: 'ERD (Database)',
    priorityCategories: [
      'erd',
      'general',
      'uml',
      'activity',
      'c4-cloud',
      'flowchart',
      'bpmn',
      'network',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'crow-one',
      arrowEnd: 'crow-many',
      strokeDash: 'solid',
    },
  },
  {
    mode: 'network',
    labelId: 'Jaringan',
    labelEn: 'Network',
    priorityCategories: [
      'network',
      'c4-cloud',
      'general',
      'flowchart',
      'activity',
      'bpmn',
      'uml',
      'erd',
      'wireframe',
    ],
    defaultConnector: {
      routing: 'orthogonal',
      arrowStart: 'none',
      arrowEnd: 'none',
      strokeDash: 'solid',
      defaultLabel: '1 Gbps',
    },
  },
];

export function getDiagramModeConfig(mode?: DiagramMode): DiagramModeConfig {
  return (
    DIAGRAM_MODE_CONFIGS.find((c) => c.mode === mode) ?? DIAGRAM_MODE_CONFIGS[0]
  );
}
