import type { ConnectorNode, Point, ShapeNode } from '@/core/model/types';

export type SequenceMessageKind = 'sync' | 'async' | 'return' | 'self';

export interface SequenceMessageData {
  domain: 'uml-sequence';
  messageKind: SequenceMessageKind;
  orderY: number;
}

export interface ActivationBar {
  lifelineId: string;
  x: number;
  startY: number;
  endY: number;
  width: number;
}

export const LIFELINE_HEAD_HEIGHT = 44;
export const ACTIVATION_BAR_WIDTH = 12;

export function isSequenceLifeline(shape: ShapeNode): boolean {
  return (
    shape.shapeType === 'uml-lifeline' ||
    shape.shapeType === 'uml-actor-lifeline'
  );
}

export function getSequenceMessageData(
  connector: ConnectorNode
): SequenceMessageData | null {
  const d = connector.data as Partial<SequenceMessageData> | undefined;
  if (d && d.domain === 'uml-sequence' && typeof d.orderY === 'number') {
    return d as SequenceMessageData;
  }
  return null;
}

export function getLifelineStemX(shape: ShapeNode): number {
  return shape.x + shape.w / 2;
}

/**
 * Computes ordered sequence messages (sorted top-to-bottom by `orderY`).
 */
export function getOrderedSequenceMessages(
  connectors: ConnectorNode[]
): Array<{ connector: ConnectorNode; data: SequenceMessageData }> {
  const list: Array<{ connector: ConnectorNode; data: SequenceMessageData }> = [];
  for (const c of connectors) {
    const data = getSequenceMessageData(c);
    if (data) list.push({ connector: c, data });
  }
  list.sort((a, b) => a.data.orderY - b.data.orderY);
  return list;
}

/**
 * Computes exact polyline points for a Sequence Diagram message snapped to lifeline stems.
 */
export function computeSequenceMessagePoints(
  connector: ConnectorNode,
  data: SequenceMessageData,
  shapeMap: Map<string, ShapeNode>
): Point[] | null {
  if (connector.from.kind === 'free' || connector.to.kind === 'free') return null;
  const fromShape = shapeMap.get(connector.from.shapeId);
  const toShape = shapeMap.get(connector.to.shapeId);
  if (!fromShape || !toShape) return null;

  const x1 = getLifelineStemX(fromShape);
  const x2 = getLifelineStemX(toShape);
  const y = data.orderY;

  if (data.messageKind === 'self' || fromShape.id === toShape.id) {
    const loopW = 46;
    const loopH = 26;
    return [
      { x: x1, y },
      { x: x1 + loopW, y },
      { x: x1 + loopW, y: y + loopH },
      { x: x1, y: y + loopH },
    ];
  }

  return [
    { x: x1, y },
    { x: x2, y },
  ];
}

/**
 * Automatically derives dynamic activation bars on lifelines based on incoming
 * sync/async/self messages and their matching return messages (PRD 4.3.1).
 */
export function computeSequenceActivations(
  shapes: ShapeNode[],
  connectors: ConnectorNode[]
): ActivationBar[] {
  const lifelines = new Map<string, ShapeNode>();
  for (const s of shapes) {
    if (isSequenceLifeline(s)) lifelines.set(s.id, s);
  }
  if (lifelines.size === 0) return [];

  const ordered = getOrderedSequenceMessages(connectors);
  const openStack = new Map<string, number[]>();
  const bars: ActivationBar[] = [];

  for (const { connector, data } of ordered) {
    if (connector.from.kind === 'free' || connector.to.kind === 'free') continue;
    const fromId = connector.from.shapeId;
    const toId = connector.to.shapeId;
    const targetLife = lifelines.get(toId);
    const sourceLife = lifelines.get(fromId);
    if (!targetLife || !sourceLife) continue;

    if (data.messageKind === 'self' || fromId === toId) {
      bars.push({
        lifelineId: targetLife.id,
        x: getLifelineStemX(targetLife) - ACTIVATION_BAR_WIDTH / 2,
        startY: data.orderY - 4,
        endY: data.orderY + 32,
        width: ACTIVATION_BAR_WIDTH,
      });
      continue;
    }

    if (data.messageKind === 'sync' || data.messageKind === 'async') {
      const stack = openStack.get(toId) ?? [];
      stack.push(data.orderY);
      openStack.set(toId, stack);
    } else if (data.messageKind === 'return') {
      const stack = openStack.get(fromId);
      if (stack && stack.length > 0) {
        const startY = stack.pop()!;
        bars.push({
          lifelineId: sourceLife.id,
          x: getLifelineStemX(sourceLife) - ACTIVATION_BAR_WIDTH / 2,
          startY,
          endY: Math.max(startY + 24, data.orderY),
          width: ACTIVATION_BAR_WIDTH,
        });
      }
    }
  }

  // Close any remaining active calls with a default activation bar span
  for (const [lifeId, stack] of openStack) {
    const life = lifelines.get(lifeId);
    if (!life) continue;
    for (const startY of stack) {
      bars.push({
        lifelineId: life.id,
        x: getLifelineStemX(life) - ACTIVATION_BAR_WIDTH / 2,
        startY,
        endY: startY + 42,
        width: ACTIVATION_BAR_WIDTH,
      });
    }
  }

  return bars;
}

/**
 * Computes required minimum bottom Y for lifelines so they auto-extend below the lowest message.
 */
export function computeRequiredLifelineBottomY(
  connectors: ConnectorNode[],
  minBottom = 360
): number {
  let maxY = minBottom;
  for (const c of connectors) {
    const data = getSequenceMessageData(c);
    if (!data) continue;
    const extra = data.messageKind === 'self' ? 70 : 50;
    if (data.orderY + extra > maxY) {
      maxY = data.orderY + extra;
    }
  }
  return maxY;
}
