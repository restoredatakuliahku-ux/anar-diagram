import type { DocumentCommand } from '@/core/commands/command';
import type {
  ConnectorLabel,
  ConnectorNode,
  ContainerNode,
  DiagramMode,
  NodeStyle,
} from '@/core/model/types';
import { getContainerDescendantIds } from '@/core/model/sceneHelpers';
import {
  computeUmlClassHeight,
  type UmlClassData,
} from '@/engine/domains/umlClass';
import {
  computeErdEntityHeight,
  type ErdEntityData,
} from '@/engine/domains/erd';
import {
  computeRequiredLifelineBottomY,
  isSequenceLifeline,
  type SequenceMessageData,
  type SequenceMessageKind,
} from '@/engine/domains/umlSequence';
import {
  getSwimlaneData,
  syncSwimlaneLanesToContainerSize,
} from '@/engine/domains/swimlane';

export function createAddContainerCommand(
  container: ContainerNode
): DocumentCommand {
  return {
    type: 'container.add',
    label: 'Add container',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers[0];
      if (!layer || layer.locked) return;
      // Insert containers before shapes so children remain visually above
      layer.nodes.unshift(container);
    },
  };
}

export function createMoveContainerWithChildrenCommand(
  containerId: string,
  dx: number,
  dy: number,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'container.moveWithChildren',
    label: 'Move container',
    coalesceKey,
    apply(draft, baseDoc) {
      if (dx === 0 && dy === 0) return;
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      const descendants = new Set<string>([
        containerId,
        ...getContainerDescendantIds(baseDoc, containerId),
      ]);

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (!descendants.has(node.id) || node.locked) continue;
          if (node.kind === 'shape' || node.kind === 'container') {
            node.x += dx;
            node.y += dy;
          }
        }
      }
    },
  };
}

export interface ContainerPatch {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  title?: string;
  collapsed?: boolean;
  style?: Partial<NodeStyle>;
  data?: Record<string, unknown>;
}

export function createUpdateContainerCommand(
  containerId: string,
  patch: ContainerPatch,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'container.update',
    label: 'Update container',
    coalesceKey,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === containerId);
        if (node && node.kind === 'container' && !node.locked) {
          if (patch.x !== undefined) node.x = patch.x;
          if (patch.y !== undefined) node.y = patch.y;
          if (patch.w !== undefined) node.w = Math.max(80, patch.w);
          if (patch.h !== undefined) node.h = Math.max(60, patch.h);
          if (patch.title !== undefined) node.title = patch.title;
          if (patch.collapsed !== undefined) node.collapsed = patch.collapsed;
          if (patch.style !== undefined) {
            node.style = { ...node.style, ...patch.style };
          }
          if (patch.data !== undefined) {
            node.data = { ...(node.data ?? {}), ...patch.data };
          }
          // Keep Swimlane lane sizes synchronized whenever container W/H is resized
          if (
            node.containerType === 'swimlane' &&
            (patch.w !== undefined || patch.h !== undefined)
          ) {
            const swData = getSwimlaneData(node);
            if (swData && swData.lanes.length > 0) {
              const synced = syncSwimlaneLanesToContainerSize(swData, node.w, node.h);
              node.w = synced.w;
              node.h = synced.h;
              node.data = synced.data as unknown as Record<string, unknown>;
            }
          }
          return;
        }
      }
    },
  };
}

export function createReparentNodesCommand(
  nodeIds: string[],
  newParentId: string | null
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.reparent',
    label: newParentId ? 'Move into container' : 'Remove from container',
    apply(draft, baseDoc) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (!idSet.has(node.id) || node.locked) continue;
          if (node.id === newParentId) continue;
          // Prevent parenting a container into one of its own descendants
          if (node.kind === 'container' && newParentId) {
            const desc = getContainerDescendantIds(baseDoc, node.id);
            if (desc.includes(newParentId)) continue;
          }
          node.parentId = newParentId;
        }
      }
    },
  };
}

export function createUpdateUmlClassCommand(
  shapeId: string,
  nextData: UmlClassData
): DocumentCommand {
  const snapshot = structuredClone(nextData);
  return {
    type: 'umlClass.update',
    label: 'Edit UML Class',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && node.kind === 'shape' && !node.locked) {
          node.data = snapshot as unknown as Record<string, unknown>;
          node.text = { ...(node.text ?? {}), content: snapshot.className };
          node.h = computeUmlClassHeight(snapshot);
          return;
        }
      }
    },
  };
}

export function createUpdateErdEntityCommand(
  shapeId: string,
  nextData: ErdEntityData
): DocumentCommand {
  const snapshot = structuredClone(nextData);
  return {
    type: 'erdEntity.update',
    label: 'Edit ERD Entity',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && node.kind === 'shape' && !node.locked) {
          node.data = snapshot as unknown as Record<string, unknown>;
          node.text = { ...(node.text ?? {}), content: snapshot.tableName };
          node.h = computeErdEntityHeight(snapshot);
          return;
        }
      }
    },
  };
}

export interface SequenceMessagePatch {
  messageKind?: SequenceMessageKind;
  orderY?: number;
  label?: string;
}

/**
 * Updates a Sequence Diagram message (kind/orderY/label) AND auto-extends all lifelines
 * on the active page in a single composite reversible undo step (PRD 4.3.1).
 */
export function createUpdateSequenceMessageCommand(
  connectorId: string,
  patch: SequenceMessagePatch,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'umlSequence.message.update',
    label: 'Update Sequence Message',
    coalesceKey,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      const allConnectors: ConnectorNode[] = [];
      for (const layer of page.layers) {
        for (const node of layer.nodes) {
          if (node.kind === 'connector') {
            if (node.id === connectorId && !node.locked && !layer.locked) {
              const prev = (node.data ?? {}) as Partial<SequenceMessageData>;
              const nextKind = patch.messageKind ?? prev.messageKind ?? 'sync';
              const nextOrderY = patch.orderY ?? prev.orderY ?? 180;
              node.data = {
                domain: 'uml-sequence',
                messageKind: nextKind,
                orderY: nextOrderY,
              };
              node.routing = 'straight';
              node.style.strokeDash = nextKind === 'return' ? 'dashed' : 'solid';
              node.arrowEnd =
                nextKind === 'sync' || nextKind === 'self' ? 'arrow' : 'open';
              if (patch.label !== undefined) {
                node.labels = patch.label
                  ? [{ id: 'msg-lbl', text: patch.label, t: 0.5, background: true }]
                  : [];
              }
            }
            allConnectors.push(node);
          }
        }
      }

      // Auto-extend lifelines below lowest message
      const requiredBottom = computeRequiredLifelineBottomY(allConnectors, 320);
      for (const layer of page.layers) {
        for (const node of layer.nodes) {
          if (node.kind === 'shape' && isSequenceLifeline(node)) {
            const neededH = Math.max(node.h, requiredBottom - node.y);
            if (neededH > node.h) {
              node.h = neededH;
            }
          }
        }
      }
    },
  };
}

export function createApplyRelationPresetCommand(
  connectorId: string,
  preset: {
    arrowStart: string;
    arrowEnd: string;
    strokeDash?: 'solid' | 'dashed' | 'dotted';
    centerLabel?: string;
    fromMultiplicity?: string;
    toMultiplicity?: string;
  },
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'connector.applyPreset',
    label: 'Apply relation preset',
    coalesceKey,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === connectorId);
        if (node && node.kind === 'connector' && !node.locked) {
          node.arrowStart = preset.arrowStart;
          node.arrowEnd = preset.arrowEnd;
          if (preset.strokeDash) node.style.strokeDash = preset.strokeDash;

          if (
            preset.fromMultiplicity !== undefined ||
            preset.centerLabel !== undefined ||
            preset.toMultiplicity !== undefined
          ) {
            const existing = node.labels ?? [];
            const prevFrom = existing.find((l) => l.t <= 0.25);
            const prevCenter = existing.find((l) => l.t > 0.25 && l.t < 0.75);
            const prevTo = existing.find((l) => l.t >= 0.75);

            const nextFromText =
              preset.fromMultiplicity !== undefined
                ? preset.fromMultiplicity.trim()
                : prevFrom?.text ?? '';
            const nextCenterText =
              preset.centerLabel !== undefined
                ? preset.centerLabel.replace(/\r\n/g, '\n').trim()
                : prevCenter?.text ?? '';
            const nextToText =
              preset.toMultiplicity !== undefined
                ? preset.toMultiplicity.trim()
                : prevTo?.text ?? '';

            const labels: ConnectorLabel[] = [];
            if (nextFromText) {
              labels.push({
                id: prevFrom?.id ?? 'mult-from',
                text: nextFromText,
                t: prevFrom?.t ?? 0.14,
                background: prevFrom?.background ?? true,
              });
            }
            if (nextCenterText) {
              labels.push({
                id: prevCenter?.id ?? 'lbl-center',
                text: nextCenterText,
                t: prevCenter?.t ?? 0.5,
                background: prevCenter?.background ?? true,
              });
            }
            if (nextToText) {
              labels.push({
                id: prevTo?.id ?? 'mult-to',
                text: nextToText,
                t: prevTo?.t ?? 0.86,
                background: prevTo?.background ?? true,
              });
            }
            node.labels = labels;
          }
          return;
        }
      }
    },
  };
}

export function createSetDiagramModeCommand(mode: DiagramMode): DocumentCommand {
  return {
    type: 'document.setDiagramMode',
    label: `Switch diagram mode (${mode})`,
    apply(draft) {
      draft.diagramMode = mode;
    },
  };
}
