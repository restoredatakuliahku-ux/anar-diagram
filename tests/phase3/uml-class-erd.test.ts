import { describe, expect, it } from 'vitest';
import {
  computeUmlClassHeight,
  createDefaultUmlClassData,
  formatUmlMember,
  getUmlClassData,
  parseUmlMemberSyntax,
  validateUmlRelation,
} from '@/engine/domains/umlClass';
import {
  computeErdEntityHeight,
  createDefaultErdEntityData,
  getErdEntityData,
} from '@/engine/domains/erd';
import {
  createShapeNodeFromDefinition,
  getShapesByCategory,
  SHAPE_DEFINITIONS,
} from '@/engine/shapes/shapeRegistry';
import {
  createBlankDocument,
  type ConnectorNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import {
  createApplyRelationPresetCommand,
  createUpdateErdEntityCommand,
  createUpdateUmlClassCommand,
} from '@/core/commands/domainCommands';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createAddConnectorCommand } from '@/core/commands/connectorCommands';

describe('Phase 3 Gate — UML Class, Use Case, and ERD Domain Engines', () => {
  it('registers all 9+ UML shapes and 4 ERD shapes (41+ total shapes)', () => {
    expect(getShapesByCategory('uml').length).toBeGreaterThanOrEqual(9);
    expect(getShapesByCategory('erd')).toHaveLength(4);
    expect(SHAPE_DEFINITIONS.length).toBeGreaterThanOrEqual(41);
  });

  it('parses and formats UML member syntax (+ name: Type & # method(args): ReturnType)', () => {
    const attr = parseUmlMemberSyntax('- userId: UUID', 'a1', false);
    expect(attr).toEqual({
      id: 'a1',
      visibility: '-',
      name: 'userId',
      params: undefined,
      type: 'UUID',
    });
    expect(formatUmlMember(attr, false)).toBe('- userId: UUID');

    const method = parseUmlMemberSyntax('# save(user: User): boolean', 'm1', true);
    expect(method).toEqual({
      id: 'm1',
      visibility: '#',
      name: 'save',
      params: 'user: User',
      type: 'boolean',
    });
    expect(formatUmlMember(method, true)).toBe('# save(user: User): boolean');
  });

  it('validates UML 2.5 class relationships accurately', () => {
    const cls = createShapeNodeFromDefinition('uml-class', 'cls-1', 100, 100);
    const iface = createShapeNodeFromDefinition('uml-interface', 'iface-1', 380, 100);
    const en = createShapeNodeFromDefinition('uml-enum', 'enum-1', 100, 320);
    const abs = createShapeNodeFromDefinition('uml-abstract', 'abs-1', 380, 320);

    const map = new Map<string, ShapeNode>([
      [cls.id, cls],
      [iface.id, iface],
      [en.id, en],
      [abs.id, abs],
    ]);

    const makeRel = (
      fromId: string,
      toId: string,
      dash: 'solid' | 'dashed'
    ): ConnectorNode => ({
      id: 'r1',
      kind: 'connector',
      from: { kind: 'port', shapeId: fromId, portId: 'e' },
      to: { kind: 'port', shapeId: toId, portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: dash },
      arrowStart: 'none',
      arrowEnd: 'uml-inheritance',
    });

    // Valid: Class inherits Abstract Class
    expect(validateUmlRelation(makeRel('cls-1', 'abs-1', 'solid'), map)).toBeNull();
    // Valid: Class realizes (dashed) Interface
    expect(validateUmlRelation(makeRel('cls-1', 'iface-1', 'dashed'), map)).toBeNull();

    // Invalid: Class extends (solid) Interface
    expect(validateUmlRelation(makeRel('cls-1', 'iface-1', 'solid'), map)?.code).toBe(
      'class-must-realize-interface'
    );
    // Invalid: Interface extends concrete Class
    expect(validateUmlRelation(makeRel('iface-1', 'cls-1', 'solid'), map)?.code).toBe(
      'interface-cannot-extend-class'
    );
    // Invalid: Enum inherits Class
    expect(validateUmlRelation(makeRel('enum-1', 'cls-1', 'solid'), map)?.code).toBe(
      'enum-cannot-inherit'
    );
    // Invalid: Self-inheritance
    expect(validateUmlRelation(makeRel('cls-1', 'cls-1', 'solid'), map)?.code).toBe(
      'self-inheritance'
    );
  });

  it('edits UML Class inline members, ERD Entity columns, and relation presets with 1-step undo/redo', () => {
    let doc = createBlankDocument('UML & ERD');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const umlNode = createShapeNodeFromDefinition('uml-class', 'u1', 160, 160);
    const erdNode = createShapeNodeFromDefinition('erd-entity', 'e1', 460, 160);
    let res = executeCommand(doc, history, createAddNodesCommand([umlNode, erdNode]), 1000);

    // Add 5 attributes + 3 methods to UML Class -> height auto-expands
    const nextUml = createDefaultUmlClassData('class', 'Order');
    nextUml.attributes = [
      { id: 'a1', visibility: '-', name: 'id', type: 'UUID' },
      { id: 'a2', visibility: '-', name: 'total', type: 'number' },
      { id: 'a3', visibility: '-', name: 'status', type: 'Status' },
      { id: 'a4', visibility: '-', name: 'items', type: 'List<Item>' },
      { id: 'a5', visibility: '-', name: 'createdAt', type: 'Date' },
    ];
    nextUml.methods = [
      { id: 'm1', visibility: '+', name: 'pay', params: '', type: 'boolean' },
      { id: 'm2', visibility: '+', name: 'cancel', params: '', type: 'void' },
      { id: 'm3', visibility: '+', name: 'getTotal', params: '', type: 'number' },
    ];

    const umlUpdated = executeCommand(
      res.document,
      res.history,
      createUpdateUmlClassCommand('u1', nextUml),
      2000
    );
    const u1After = umlUpdated.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(u1After.h).toBe(computeUmlClassHeight(nextUml));
    expect(getUmlClassData(u1After)?.attributes).toHaveLength(5);

    const umlUndone = undoHistory(umlUpdated.document, umlUpdated.history);
    const u1Reverted = umlUndone.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(getUmlClassData(u1Reverted)?.className).toBe('User');

    // ERD Entity update + auto-height + undo/redo
    const nextErd = createDefaultErdEntityData('orders');
    nextErd.columns.push({ id: 'c5', name: 'total_cents', dataType: 'BIGINT' });
    const erdUpdated = executeCommand(
      umlUpdated.document,
      umlUpdated.history,
      createUpdateErdEntityCommand('e1', nextErd),
      3000
    );
    const e1After = erdUpdated.document.pages[0].layers[0].nodes[1] as ShapeNode;
    expect(e1After.h).toBe(computeErdEntityHeight(nextErd));
    expect(getErdEntityData(e1After)?.columns).toHaveLength(5);

    const erdUndone = undoHistory(erdUpdated.document, erdUpdated.history);
    expect(
      getErdEntityData(erdUndone.document.pages[0].layers[0].nodes[1] as ShapeNode)?.columns
    ).toHaveLength(4);
    const erdRedone = redoHistory(erdUndone.document, erdUndone.history);
    expect(
      getErdEntityData(erdRedone.document.pages[0].layers[0].nodes[1] as ShapeNode)?.columns
    ).toHaveLength(5);

    // Apply UML relation preset + multiplicities
    res = executeCommand(
      erdRedone.document,
      erdRedone.history,
      createAddConnectorCommand({
        id: 'rel-1',
        kind: 'connector',
        from: { kind: 'port', shapeId: 'u1', portId: 'e' },
        to: { kind: 'port', shapeId: 'e1', portId: 'w' },
        routing: 'orthogonal',
        waypoints: [],
        style: { stroke: '#64748B', strokeWidth: 1.5 },
        arrowStart: 'none',
        arrowEnd: 'none',
      }),
      4000
    );
    const presetApplied = executeCommand(
      res.document,
      res.history,
      createApplyRelationPresetCommand('rel-1', {
        arrowStart: 'uml-composition',
        arrowEnd: 'none',
        strokeDash: 'solid',
        fromMultiplicity: '1',
        centerLabel: 'has',
        toMultiplicity: '0..*',
      }),
      5000
    );
    const rel = presetApplied.document.pages[0].layers[0].nodes[2] as ConnectorNode;
    expect(rel.arrowStart).toBe('uml-composition');
    expect(rel.labels).toHaveLength(3);
  });
});
