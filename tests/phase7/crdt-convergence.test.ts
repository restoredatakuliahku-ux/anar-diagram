import { describe, expect, it } from 'vitest';
import {
  applyLocalDelete,
  applyLocalUpsert,
  createCrdtReplica,
  exportReplicaOperations,
  materializeReplicaNodes,
  mergeRemoteOperations,
} from '@/engine/collab/crdtSync';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import type { ConnectorNode, DiagramNode, ShapeNode } from '@/core/model/types';

describe('Phase 7 Gate — CRDT v2.0 Deterministic Multi-Peer Merge Foundation', () => {
  it('converges identically across 3 concurrent offline peers regardless of message delivery order, with zero duplicates and zero orphaned connectors', () => {
    const s1 = createShapeNodeFromDefinition('process', 's1', 100, 100);
    const s2 = createShapeNodeFromDefinition('decision', 's2', 320, 100);
    const c12: ConnectorNode = {
      id: 'c12',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's1', portId: 'e' },
      to: { kind: 'port', shapeId: 's2', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    };

    const initial: DiagramNode[] = [s1, s2, c12];

    const peerA = createCrdtReplica('peer-A', initial);
    const peerB = createCrdtReplica('peer-B', initial);
    const peerC = createCrdtReplica('peer-C', initial);

    // Offline divergent edits:
    // Peer A moves s1 and adds s3
    const s1A: ShapeNode = { ...structuredClone(s1), x: 180, y: 140 };
    const s3A = createShapeNodeFromDefinition('database', 's3', 520, 120);
    applyLocalUpsert(peerA, s1A);
    applyLocalUpsert(peerA, s3A);

    // Peer B concurrently edits s1 (same clock 1 -> tie-break peer-B > peer-A) and deletes s2
    const s1B: ShapeNode = { ...structuredClone(s1), x: 240, y: 200 };
    applyLocalUpsert(peerB, s1B);
    applyLocalDelete(peerB, 's2');

    // Peer C adds s4 and a connector from s1 -> s4, plus a connector targeting deleted s2
    const s4C = createShapeNodeFromDefinition('cloud', 's4', 100, 320);
    const c14: ConnectorNode = {
      id: 'c14',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's1', portId: 's' },
      to: { kind: 'port', shapeId: 's4', portId: 'n' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    };
    const c42OrphanCandidate: ConnectorNode = {
      id: 'c42',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's4', portId: 'e' },
      to: { kind: 'port', shapeId: 's2', portId: 's' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    };
    applyLocalUpsert(peerC, s4C);
    applyLocalUpsert(peerC, c14);
    applyLocalUpsert(peerC, c42OrphanCandidate);

    const opsA = exportReplicaOperations(peerA);
    const opsB = exportReplicaOperations(peerB);
    const opsC = exportReplicaOperations(peerC);

    // Deliver operations in DIFFERENT permutations (+ duplicate delivery for idempotency)
    mergeRemoteOperations(peerA, [...opsB, ...opsC, ...opsB]);
    mergeRemoteOperations(peerB, [...opsC, ...opsA]);
    mergeRemoteOperations(peerC, [...opsA, ...opsB, ...opsA]);

    const matA = materializeReplicaNodes(peerA);
    const matB = materializeReplicaNodes(peerB);
    const matC = materializeReplicaNodes(peerC);

    // 100% deterministic convergence across all 3 peers
    expect(matA).toEqual(matB);
    expect(matB).toEqual(matC);

    // Zero duplicate IDs
    const ids = matA.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Deleted s2 must be absent, and BOTH connectors referencing s2 (c12, c42) must be pruned!
    expect(ids).not.toContain('s2');
    expect(ids).not.toContain('c12');
    expect(ids).not.toContain('c42');

    // Surviving nodes: s1 (resolved deterministically to peer-B's x=240), s3, s4, c14
    expect(ids).toEqual(['c14', 's1', 's3', 's4']);
    const resolvedS1 = matA.find((n) => n.id === 's1') as ShapeNode;
    expect(resolvedS1.x).toBe(240);
  });
});
