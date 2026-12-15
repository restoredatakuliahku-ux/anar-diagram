import type { DocumentCommand } from '@/core/commands/command';
import type {
  ConnectorEndpoint,
  ConnectorLabel,
  ConnectorNode,
  NodeStyle,
  PageGuide,
  Point,
  ShapeNode,
} from '@/core/model/types';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import { oppositePortId } from '@/engine/connectors/portGeometry';

export interface ConnectorPatch {
  from?: ConnectorEndpoint;
  to?: ConnectorEndpoint;
  routing?: ConnectorNode['routing'];
  waypoints?: Point[];
  jumpStyle?: ConnectorNode['jumpStyle'];
  style?: Partial<NodeStyle>;
  arrowStart?: string;
  arrowEnd?: string;
  labels?: ConnectorLabel[];
}

/**
 * Finds the primary center label of a connector (t strictly between 0.25 and 0.75).
 */
export function getConnectorCenterLabel(
  labels?: ConnectorLabel[]
): ConnectorLabel | undefined {
  if (!labels || labels.length === 0) return undefined;
  return labels.find((l) => l.t > 0.25 && l.t < 0.75);
}

/**
 * Updates or removes a connector's center label while preserving endpoint multiplicity labels
 * (t <= 0.25 or t >= 0.75) and existing center label position `t`.
 */
export function upsertConnectorCenterLabel(
  existingLabels: ConnectorLabel[] | undefined,
  rawText: string,
  customT?: number
): ConnectorLabel[] {
  const existing = existingLabels ?? [];
  const edgeLabels = existing.filter((l) => l.t <= 0.25 || l.t >= 0.75);
  const currentCenter = getConnectorCenterLabel(existing);
  const trimmed = rawText.replace(/\r\n/g, '\n').trim();

  if (!trimmed) {
    return edgeLabels;
  }

  const nextT =
    customT !== undefined
      ? Math.max(0.26, Math.min(0.74, customT))
      : currentCenter?.t ?? 0.5;

  const updatedCenter: ConnectorLabel = {
    id: currentCenter?.id ?? 'lbl-center',
    text: trimmed,
    t: nextT,
    background: currentCenter?.background ?? true,
  };

  return [...edgeLabels, updatedCenter];
}

export function createAddConnectorCommand(
  connector: ConnectorNode,
  label = 'Add connector'
): DocumentCommand {
  return {
    type: 'connector.add',
    label,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers[0];
      if (!layer || layer.locked) return;
      layer.nodes.push(connector);
    },
  };
}

export function createUpdateConnectorCommand(
  connectorId: string,
  patch: ConnectorPatch,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'connector.update',
    label: 'Update connector',
    coalesceKey,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === connectorId);
        if (node && node.kind === 'connector' && !node.locked) {
          if (patch.from !== undefined) node.from = patch.from;
          if (patch.to !== undefined) node.to = patch.to;
          if (patch.routing !== undefined) {
            const routingChanged = node.routing !== patch.routing;
            node.routing = patch.routing;
            // Switching explicitly to straight/curved/orthogonal should visibly take effect immediately
            if (routingChanged && patch.waypoints === undefined && patch.routing !== 'free') {
              node.waypoints = [];
            }
          }
          if (patch.waypoints !== undefined) node.waypoints = patch.waypoints;
          if (patch.jumpStyle !== undefined) node.jumpStyle = patch.jumpStyle;
          if (patch.arrowStart !== undefined) node.arrowStart = patch.arrowStart;
          if (patch.arrowEnd !== undefined) node.arrowEnd = patch.arrowEnd;
          if (patch.labels !== undefined) node.labels = patch.labels;
          if (patch.style !== undefined) {
            node.style = { ...node.style, ...patch.style };
          }
          return;
        }
      }
    },
  };
}

/**
 * Batch-updates multiple connectors (e.g. inside a Group or Multi-Selection) in one Undo step.
 */
export function createUpdateConnectorsCommand(
  connectorIds: string[],
  patch: ConnectorPatch,
  coalesceKey?: string
): DocumentCommand {
  const idSet = new Set(connectorIds);
  return {
    type: 'connectors.batchUpdate',
    label: 'Update connectors',
    coalesceKey,
    apply(draft) {
      if (idSet.size === 0) return;
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'connector' || node.locked || !idSet.has(node.id)) {
            continue;
          }
          if (patch.from !== undefined) node.from = patch.from;
          if (patch.to !== undefined) node.to = patch.to;
          if (patch.routing !== undefined) {
            const routingChanged = node.routing !== patch.routing;
            node.routing = patch.routing;
            if (routingChanged && patch.waypoints === undefined && patch.routing !== 'free') {
              node.waypoints = [];
            }
          }
          if (patch.waypoints !== undefined) node.waypoints = patch.waypoints;
          if (patch.jumpStyle !== undefined) node.jumpStyle = patch.jumpStyle;
          if (patch.arrowStart !== undefined) node.arrowStart = patch.arrowStart;
          if (patch.arrowEnd !== undefined) node.arrowEnd = patch.arrowEnd;
          if (patch.labels !== undefined) node.labels = patch.labels;
          if (patch.style !== undefined) {
            node.style = { ...node.style, ...patch.style };
          }
        }
      }
    },
  };
}

export function createSwapConnectorArrowsCommand(
  connectorId: string
): DocumentCommand {
  return {
    type: 'connector.swapArrows',
    label: 'Swap connector arrows',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === connectorId);
        if (node && node.kind === 'connector' && !node.locked) {
          const prevStart = node.arrowStart;
          node.arrowStart = node.arrowEnd;
          node.arrowEnd = prevStart;
          return;
        }
      }
    },
  };
}

/**
 * Quick-create (PRD 4.4 & 4.13): creates a new shape offset in `direction` from `sourceShape`
 * and connects them with an orthogonal connector in a single reversible undo entry.
 */
export function createQuickCreateConnectedShapeCommand(
  sourceShape: ShapeNode,
  direction: 'N' | 'E' | 'S' | 'W',
  newShapeId: string,
  newConnectorId: string,
  gap = 84
): DocumentCommand {
  const cx = sourceShape.x + sourceShape.w / 2;
  const cy = sourceShape.y + sourceShape.h / 2;
  let targetCx = cx;
  let targetCy = cy;
  if (direction === 'E') targetCx = sourceShape.x + sourceShape.w + gap + sourceShape.w / 2;
  else if (direction === 'W') targetCx = sourceShape.x - gap - sourceShape.w / 2;
  else if (direction === 'S') targetCy = sourceShape.y + sourceShape.h + gap + sourceShape.h / 2;
  else if (direction === 'N') targetCy = sourceShape.y - gap - sourceShape.h / 2;

  const newShape = createShapeNodeFromDefinition(
    sourceShape.shapeType === 'terminator' ? 'process' : sourceShape.shapeType,
    newShapeId,
    targetCx,
    targetCy
  );
  newShape.w = sourceShape.w;
  newShape.h = sourceShape.h;
  newShape.x = Math.round(targetCx - newShape.w / 2);
  newShape.y = Math.round(targetCy - newShape.h / 2);

  const fromPortId = direction.toLowerCase();
  const toPortId = oppositePortId(direction);

  const newConnector: ConnectorNode = {
    id: newConnectorId,
    kind: 'connector',
    parentId: null,
    from: { kind: 'port', shapeId: sourceShape.id, portId: fromPortId },
    to: { kind: 'port', shapeId: newShapeId, portId: toPortId },
    routing: 'orthogonal',
    waypoints: [],
    jumpStyle: 'arc',
    style: {
      stroke: '#64748B',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      opacity: 1,
    },
    arrowStart: 'none',
    arrowEnd: 'arrow',
    labels: [],
  };

  return {
    type: 'quickCreate.connectedShape',
    label: 'Quick-create connected shape',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers[0];
      if (!layer || layer.locked) return;
      layer.nodes.push(newShape, newConnector);
    },
  };
}

export function createAddPageGuideCommand(guide: PageGuide): DocumentCommand {
  return {
    type: 'page.guide.add',
    label: 'Add ruler guide',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      if (!page.guides) page.guides = [];
      page.guides.push(guide);
    },
  };
}

export function createRemovePageGuideCommand(guideId: string): DocumentCommand {
  return {
    type: 'page.guide.remove',
    label: 'Remove ruler guide',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page?.guides) return;
      page.guides = page.guides.filter((g) => g.id !== guideId);
    },
  };
}
