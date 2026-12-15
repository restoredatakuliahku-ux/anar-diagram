import { describe, expect, it } from 'vitest';
import {
  buildShapePathIR,
  createShapeNodeFromDefinition,
  getShapesByCategory,
  searchShapes,
  SHAPE_DEFINITIONS,
} from '@/engine/shapes/shapeRegistry';
import {
  canConnectToPort,
  getFloatingEdgePoint,
  getPortWorldDirection,
  getPortWorldPosition,
  getQuickCreateHandles,
} from '@/engine/connectors/portGeometry';
import type { ConnectorNode } from '@/core/model/types';

describe('Phase 2 Gate — Shape Registry (Shared Path IR) & Port Geometry', () => {
  it('registers all 28 MVP base shapes across General, Flowchart, and Network with valid SVG paths', () => {
    expect(SHAPE_DEFINITIONS.length).toBeGreaterThanOrEqual(28);
    expect(getShapesByCategory('general')).toHaveLength(10);
    expect(getShapesByCategory('flowchart')).toHaveLength(9);
    expect(getShapesByCategory('network')).toHaveLength(12);

    for (const def of SHAPE_DEFINITIONS) {
      const node = createShapeNodeFromDefinition(def.type, `test-${def.type}`, 200, 150);
      const ir = buildShapePathIR(node);
      expect(ir.outline.startsWith('M ')).toBe(true);
      expect(node.ports.length).toBeGreaterThanOrEqual(4);
    }

    expect(searchShapes('router', 'en').map((d) => d.type)).toContain('router');
    expect(searchShapes('keputusan', 'id').map((d) => d.type)).toContain('decision');
  });

  it('transforms port positions and exit directions accurately under rotation and flip', () => {
    const node = createShapeNodeFromDefinition('process', 's1', 100, 100);
    // x=30, y=70, w=140, h=60 -> center=(100,100)
    node.rotation = 90;
    const eastPort = node.ports.find((p) => p.id === 'e')!;
    const pos = getPortWorldPosition(node, eastPort);
    // East port (170, 100) rotated +90 deg around (100, 100) -> (100, 170)
    expect(pos.x).toBeCloseTo(100, 3);
    expect(pos.y).toBeCloseTo(170, 3);
    expect(getPortWorldDirection(node, eastPort)).toBe('S');

    node.rotation = 0;
    node.flipX = true;
    expect(getPortWorldDirection(node, eastPort)).toBe('W');
  });

  it('computes accurate floating edge anchors on rect, ellipse, and diamond', () => {
    const rect = createShapeNodeFromDefinition('rect', 'r1', 100, 100);
    // w=130 -> hw=65
    const fpRect = getFloatingEdgePoint(rect, { x: 400, y: 100 });
    expect(fpRect.point.x).toBeCloseTo(165, 2);
    expect(fpRect.point.y).toBeCloseTo(100, 2);
    expect(fpRect.direction).toBe('E');

    const ell = createShapeNodeFromDefinition('ellipse', 'e1', 100, 100);
    // w=120, h=72 -> rx=60, ry=36
    const fpEll = getFloatingEdgePoint(ell, { x: 100, y: 300 });
    expect(fpEll.point.x).toBeCloseTo(100, 2);
    expect(fpEll.point.y).toBeCloseTo(136, 2);
    expect(fpEll.direction).toBe('S');

    const dia = createShapeNodeFromDefinition('diamond', 'd1', 100, 100);
    // w=120, h=88 -> hw=60, hh=44
    const fpDia = getFloatingEdgePoint(dia, { x: 160, y: 144 });
    // Along diagonal (dx/hw == dy/hh) -> midpoint of diamond edge (130, 122)
    expect(fpDia.point.x).toBeCloseTo(130, 2);
    expect(fpDia.point.y).toBeCloseTo(122, 2);
  });

  it('enforces port maxConnections and generates 4 quick-create arrow handles', () => {
    const node = createShapeNodeFromDefinition('process', 's1', 100, 100);
    node.ports[0].maxConnections = 1; // port 'n'

    const existingConn: ConnectorNode = {
      id: 'c1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's1', portId: 'n' },
      to: { kind: 'free', point: { x: 100, y: 0 } },
      routing: 'straight',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5 },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    };

    expect(canConnectToPort([existingConn], node, 'n')).toBe(false);
    expect(canConnectToPort([existingConn], node, 'n', 'c1')).toBe(true);
    expect(canConnectToPort([existingConn], node, 'e')).toBe(true);

    const handles = getQuickCreateHandles(node, 1);
    expect(handles.map((h) => h.direction)).toEqual(['N', 'E', 'S', 'W']);
  });
});
