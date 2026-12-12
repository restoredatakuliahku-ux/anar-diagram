import type { DiagramNode } from '@/core/model/types';

export interface CrdtStamp {
  clock: number;
  clientId: string;
}

export interface CrdtNodeOperation {
  nodeId: string;
  stamp: CrdtStamp;
  deleted: boolean;
  node?: DiagramNode;
}

export interface CrdtReplica {
  readonly clientId: string;
  clock: number;
  readonly entries: Map<string, CrdtNodeOperation>;
}

/**
 * Deterministic total order on Lamport timestamps with clientId tie-breaker.
 * Guarantees commutativity, associativity, and idempotency across arbitrary network delivery orders.
 */
export function compareStamps(a: CrdtStamp, b: CrdtStamp): number {
  if (a.clock !== b.clock) return a.clock - b.clock;
  if (a.clientId < b.clientId) return -1;
  if (a.clientId > b.clientId) return 1;
  return 0;
}

export function createCrdtReplica(
  clientId: string,
  initialNodes: DiagramNode[] = []
): CrdtReplica {
  const entries = new Map<string, CrdtNodeOperation>();
  for (const node of initialNodes) {
    entries.set(node.id, {
      nodeId: node.id,
      stamp: { clock: 0, clientId: '00-init' },
      deleted: false,
      node: structuredClone(node),
    });
  }
  return { clientId, clock: 0, entries };
}

export function applyLocalUpsert(
  replica: CrdtReplica,
  node: DiagramNode
): CrdtNodeOperation {
  replica.clock += 1;
  const op: CrdtNodeOperation = {
    nodeId: node.id,
    stamp: { clock: replica.clock, clientId: replica.clientId },
    deleted: false,
    node: structuredClone(node),
  };
  replica.entries.set(node.id, op);
  return op;
}

export function applyLocalDelete(
  replica: CrdtReplica,
  nodeId: string
): CrdtNodeOperation {
  replica.clock += 1;
  const op: CrdtNodeOperation = {
    nodeId,
    stamp: { clock: replica.clock, clientId: replica.clientId },
    deleted: true,
  };
  replica.entries.set(nodeId, op);
  return op;
}

/**
 * Merges a batch of remote operations into `replica` using LWW-Element-Map semantics.
 */
export function mergeRemoteOperations(
  replica: CrdtReplica,
  ops: CrdtNodeOperation[]
): void {
  for (const op of ops) {
    if (op.stamp.clock > replica.clock) {
      replica.clock = op.stamp.clock;
    }
    const existing = replica.entries.get(op.nodeId);
    if (!existing || compareStamps(op.stamp, existing.stamp) > 0) {
      replica.entries.set(op.nodeId, {
        nodeId: op.nodeId,
        stamp: { ...op.stamp },
        deleted: op.deleted,
        node: op.node ? structuredClone(op.node) : undefined,
      });
    }
  }
}

export function exportReplicaOperations(replica: CrdtReplica): CrdtNodeOperation[] {
  return Array.from(replica.entries.values()).map((op) => ({
    nodeId: op.nodeId,
    stamp: { ...op.stamp },
    deleted: op.deleted,
    node: op.node ? structuredClone(op.node) : undefined,
  }));
}

/**
 * Materializes the live node list deterministically (sorted by nodeId),
 * pruning any connector whose referenced shape was concurrently deleted by another peer
 * so there are ZERO orphaned connectors and ZERO duplicate nodes.
 */
export function materializeReplicaNodes(replica: CrdtReplica): DiagramNode[] {
  const liveShapes = new Set<string>();
  const rawLive: DiagramNode[] = [];

  for (const entry of replica.entries.values()) {
    if (entry.deleted || !entry.node) continue;
    rawLive.push(entry.node);
    if (entry.node.kind === 'shape') {
      liveShapes.add(entry.node.id);
    }
  }

  const valid = rawLive.filter((node) => {
    if (node.kind === 'connector') {
      const fromMissing =
        node.from.kind !== 'free' && !liveShapes.has(node.from.shapeId);
      const toMissing =
        node.to.kind !== 'free' && !liveShapes.has(node.to.shapeId);
      return !fromMissing && !toMissing;
    }
    return true;
  });

  valid.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return valid.map((n) => structuredClone(n));
}
