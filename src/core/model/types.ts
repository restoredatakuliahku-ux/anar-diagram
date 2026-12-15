export const FFD_SCHEMA_VERSION = '1.0.0' as const;

export type DiagramMode =
  | 'general'
  | 'flowchart'
  | 'uml-activity'
  | 'uml-class'
  | 'uml-sequence'
  | 'uml-usecase'
  | 'erd'
  | 'network';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AssetEntry {
  hash: string;
  mimeType: string;
  path: string;
  byteSize: number;
  width?: number;
  height?: number;
}

export type CustomShapeScope = 'project' | 'app';

export interface CustomShapeVertex {
  x: number;
  y: number;
  smooth?: boolean;
}

export interface CustomShapeElement {
  id: string;
  kind: 'polygon' | 'ellipse' | 'line';
  label?: string;
  /** Normalized [-0.5..0.5] vertices for polygon or line */
  vertices?: CustomShapeVertex[];
  /** Normalized [-0.5..0.5] center & radii for ellipse */
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  closed?: boolean;
  /** 'inherit' | 'none' | '#HEX' */
  fill?: string;
  /** 'inherit' | 'none' | '#HEX' */
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: 'solid' | 'dashed' | 'dotted';
}

export interface CustomShapeRecord {
  id: string;
  name: string;
  scope: CustomShapeScope;
  defaultW: number;
  defaultH: number;
  fill: string;
  stroke: string;
  strokeWidth?: number;
  vertices?: CustomShapeVertex[];
  closed?: boolean;
  /** Phase 20: Multi-element composition (shapes + lines + ellipses) */
  elements?: CustomShapeElement[];
  pathD: string;
  pathBoxW?: number;
  pathBoxH?: number;
  ports: Port[];
  updatedAt: string;
}

export interface DiagramTheme {
  id: string;
  name: string;
  pageBackground: string;
  /** Optional custom surround/pasteboard color outside page bounds */
  canvasSurroundColor?: string;
  sketchMode?: boolean;
  defaultFontFamily: string;
  palette: string[];
}

export interface NodeStyle {
  fill?: string;
  fillType?: 'none' | 'solid' | 'linear-gradient' | 'radial-gradient' | 'image';
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: 'solid' | 'dashed' | 'dotted';
  opacity?: number;
  cornerRadius?: number;
  shadow?: boolean;
}

export interface StylePreset {
  id: string;
  name: string;
  style: NodeStyle;
}

export interface TextStyle {
  content?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textDecoration?: 'none' | 'underline' | 'line-through';
  color?: string;
  alignH?: 'left' | 'center' | 'right';
  alignV?: 'top' | 'middle' | 'bottom';
  rotateWithShape?: boolean;
}

export type PortDirection = 'N' | 'E' | 'S' | 'W' | 'any';

export interface Port {
  id: string;
  nx: number;
  ny: number;
  direction: PortDirection;
  maxConnections?: number | null;
}

export type ConnectorEndpoint =
  | { kind: 'port'; shapeId: string; portId: string }
  | { kind: 'floating'; shapeId: string }
  | { kind: 'free'; point: Point };

export interface ConnectorLabel {
  id: string;
  text: string;
  t: number;
  background?: boolean;
}

export interface ShapeNode {
  id: string;
  kind: 'shape';
  shapeType: string;
  parentId?: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  aspectLocked?: boolean;
  locked?: boolean;
  hidden?: boolean;
  style: NodeStyle;
  text?: TextStyle;
  ports: Port[];
  tooltip?: string;
  hyperlink?: string;
  pageLinkId?: string | null;
  altText?: string;
  data?: Record<string, unknown>;
}

export interface ConnectorNode {
  id: string;
  kind: 'connector';
  parentId?: string | null;
  from: ConnectorEndpoint;
  to: ConnectorEndpoint;
  routing: 'straight' | 'orthogonal' | 'curved' | 'free';
  waypoints: Point[];
  jumpStyle?: 'none' | 'arc' | 'gap';
  style: NodeStyle;
  arrowStart: string;
  arrowEnd: string;
  labels?: ConnectorLabel[];
  locked?: boolean;
  hidden?: boolean;
  altText?: string;
  data?: Record<string, unknown>;
}

export interface GroupNode {
  id: string;
  kind: 'group';
  parentId?: string | null;
  childIds: string[];
  rotation?: number;
  locked?: boolean;
  hidden?: boolean;
  altText?: string;
}

export interface ContainerNode {
  id: string;
  kind: 'container';
  containerType:
    | 'frame'
    | 'uml-package'
    | 'uml-boundary'
    | 'uml-fragment'
    | 'network-subnet'
    | 'swimlane';
  parentId?: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  collapsed?: boolean;
  locked?: boolean;
  hidden?: boolean;
  style: NodeStyle;
  altText?: string;
  data?: Record<string, unknown>;
}

export type DiagramNode = ShapeNode | ConnectorNode | GroupNode | ContainerNode;

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  color?: string;
  nodes: DiagramNode[];
}

export interface PageGuide {
  id: string;
  axis: 'x' | 'y';
  position: number;
}

export interface Page {
  id: string;
  name: string;
  altText?: string;
  size: {
    preset: 'A4' | 'A3' | 'Letter' | 'Custom';
    width: number;
    height: number;
    orientation: 'portrait' | 'landscape';
    showBounds: boolean;
  };
  grid: {
    visible: boolean;
    snap: boolean;
    size: number;
    type: 'dot' | 'line';
    color?: string;
  };
  guides?: PageGuide[];
  layers: Layer[];
}

export interface DocumentMeta {
  createdAt: string;
  updatedAt: string;
  author?: string;
  appVersion?: string;
  tags?: string[];
}

export interface FlowForgeDocument {
  schemaVersion: typeof FFD_SCHEMA_VERSION;
  id: string;
  title: string;
  diagramMode?: DiagramMode;
  altText?: string;
  activePageId?: string;
  pages: Page[];
  theme: DiagramTheme;
  stylePresets?: StylePreset[];
  customShapes?: CustomShapeRecord[];
  assets: Record<string, AssetEntry>;
  meta: DocumentMeta;
}

export const DEFAULT_DIAGRAM_PALETTE = [
  '#4F46E5',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#64748B',
  '#8B5CF6',
  '#14B8A6',
];

export function createDefaultPorts(): Port[] {
  return [
    { id: 'n', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
    { id: 'e', nx: 1, ny: 0.5, direction: 'E', maxConnections: null },
    { id: 's', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
    { id: 'w', nx: 0, ny: 0.5, direction: 'W', maxConnections: null },
  ];
}

export function createBlankDocument(title = 'Untitled Diagram'): FlowForgeDocument {
  const now = new Date().toISOString();
  const pageId = 'page-1';
  return {
    schemaVersion: FFD_SCHEMA_VERSION,
    id: `doc-${Date.now()}`,
    title,
    diagramMode: 'general',
    activePageId: pageId,
    pages: [
      {
        id: pageId,
        name: 'Halaman 1',
        size: {
          preset: 'A4',
          width: 1123,
          height: 794,
          orientation: 'landscape',
          showBounds: true,
        },
        grid: {
          visible: true,
          snap: true,
          size: 20,
          type: 'dot',
        },
        guides: [],
        layers: [
          {
            id: 'layer-1',
            name: 'Layer 1',
            visible: true,
            locked: false,
            color: '#4F46E5',
            nodes: [],
          },
        ],
      },
    ],
    theme: {
      id: 'clean',
      name: 'Clean',
      pageBackground: '#FFFFFF',
      sketchMode: false,
      defaultFontFamily: 'Inter',
      palette: [...DEFAULT_DIAGRAM_PALETTE],
    },
    stylePresets: [],
    assets: {},
    meta: {
      createdAt: now,
      updatedAt: now,
      appVersion: '1.5.0',
    },
  };
}
