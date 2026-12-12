import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import { parseTextToDiagram } from '@/engine/interop/textToDiagram';
import { importDrawioXml } from '@/engine/interop/drawioImporter';
import {
  exportErdToSqlDdl,
  exportUmlToJava,
  exportUmlToTypeScript,
} from '@/engine/export/codeExporter';
import { createLinkCsvDataCommand, parseCsvText } from '@/engine/interop/csvLinker';
import {
  createBlankDocument,
  type ConnectorNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
} from '@/engine/shapes/shapeRegistry';
import {
  createDefaultUmlClassData,
  type UmlClassData,
} from '@/engine/domains/umlClass';
import {
  createDefaultErdEntityData,
  type ErdEntityData,
} from '@/engine/domains/erd';
import { packFfdArchive, unpackFfdArchive } from '@/engine/io/ffdCodec';

describe('Phase 7 Gate — Interop (Mermaid/PlantUML/.drawio/CSV), Codegen & .ffd v1.0.0 Backward Compatibility', () => {
  it('parses Mermaid Flowchart, Mermaid Class, and PlantUML Sequence into valid FlowForge nodes', () => {
    const flow = parseTextToDiagram(
      `flowchart LR
        A([Start]) --> B[Validate]
        B --> C{OK?}
        C -->|Yes| D[(Orders DB)]`,
      'mf'
    );
    expect(flow.format).toBe('mermaid-flowchart');
    expect(flow.nodes.filter((n) => n.kind === 'shape')).toHaveLength(4);
    expect(flow.nodes.filter((n) => n.kind === 'connector')).toHaveLength(3);

    const cls = parseTextToDiagram(
      `classDiagram
        class User {
          - id: UUID
          + login(email: string): boolean
        }
        class Admin {
          + audit(): void
        }
        Admin --|> User`,
      'mc'
    );
    expect(cls.format).toBe('mermaid-class');
    expect(cls.nodes.filter((n) => n.kind === 'shape')).toHaveLength(2);
    expect(cls.nodes.filter((n) => n.kind === 'connector')).toHaveLength(1);

    const seq = parseTextToDiagram(
      `@startuml
        Client -> API: POST /orders
        API --> Client: 201 Created
      @enduml`,
      'ps'
    );
    expect(seq.format).toBe('plantuml-sequence');
    expect(seq.nodes.filter((n) => n.kind === 'shape')).toHaveLength(2);
    expect(seq.nodes.filter((n) => n.kind === 'connector')).toHaveLength(2);
  });

  it('fuzz-tests malformed Mermaid/PlantUML inputs without throwing', () => {
    const malformedInputs = [
      '',
      '   \n  ',
      'flowchart TB\n!!!invalid syntax ???\nA ---> ',
      'classDiagram\nclass {\n  broken line\n}',
      '@startuml\n::::\n->->->\n@enduml',
    ];
    for (const input of malformedInputs) {
      expect(() => parseTextToDiagram(input, 'fuzz')).not.toThrow();
    }
    expect(parseTextToDiagram('', 'empty').warnings.length).toBeGreaterThan(0);
  });

  it('imports .drawio XML vertices and edges into editable shapes and connectors', () => {
    const sampleXml = `<mxGraphModel>
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <mxCell id="2" value="Gateway" style="rounded=1;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1">
          <mxGeometry x="80" y="100" width="140" height="60" as="geometry" />
        </mxCell>
        <mxCell id="3" value="Is Valid?" style="rhombus;fillColor=#fff2cc;" vertex="1" parent="1">
          <mxGeometry x="300" y="90" width="120" height="80" as="geometry" />
        </mxCell>
        <mxCell id="4" value="HTTPS" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="2" target="3">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>`;

    const imported = importDrawioXml(sampleXml, 'dio');
    const shapes = imported.nodes.filter((n): n is ShapeNode => n.kind === 'shape');
    const conns = imported.nodes.filter((n): n is ConnectorNode => n.kind === 'connector');
    expect(shapes).toHaveLength(2);
    expect(conns).toHaveLength(1);
    expect(shapes[0].text?.content).toBe('Gateway');
    expect(shapes[1].shapeType).toBe('decision');
    expect(conns[0].labels?.[0]?.text).toBe('HTTPS');
  });

  it('generates clean TypeScript, Java, and SQL DDL from UML Class & ERD models', () => {
    const doc = createBlankDocument('Codegen Model');

    const baseCls = createShapeNodeFromDefinition('uml-class', 'cls-base', 100, 100);
    const baseData: UmlClassData = {
      ...createDefaultUmlClassData('abstract', 'BaseEntity'),
      attributes: [{ id: 'a0', visibility: '#', name: 'id', type: 'string' }],
      methods: [],
    };
    baseCls.data = baseData as unknown as Record<string, unknown>;

    const userCls = createShapeNodeFromDefinition('uml-class', 'cls-user', 360, 100);
    const userData: UmlClassData = {
      ...createDefaultUmlClassData('class', 'User'),
      attributes: [{ id: 'a1', visibility: '-', name: 'email', type: 'string' }],
      methods: [{ id: 'm1', visibility: '+', name: 'verify', params: 'token: string', type: 'boolean' }],
    };
    userCls.data = userData as unknown as Record<string, unknown>;

    const inhConn: ConnectorNode = {
      id: 'rel-inh',
      kind: 'connector',
      from: { kind: 'port', shapeId: 'cls-user', portId: 'w' },
      to: { kind: 'port', shapeId: 'cls-base', portId: 'e' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'uml-inheritance',
    };

    const ordersTbl = createShapeNodeFromDefinition('erd-entity', 'erd-orders', 120, 320);
    const ordersData: ErdEntityData = {
      ...createDefaultErdEntityData('orders'),
      columns: [
        { id: 'c1', name: 'id', dataType: 'BIGINT', isPk: true, isFk: false, nullable: false },
        { id: 'c2', name: 'total_cents', dataType: 'INT', isPk: false, isFk: false, nullable: false },
      ],
    };
    ordersTbl.data = ordersData as unknown as Record<string, unknown>;

    doc.pages[0].layers[0].nodes.push(baseCls, userCls, inhConn, ordersTbl);

    const ts = exportUmlToTypeScript(doc);
    expect(ts).toContain('export abstract class BaseEntity');
    expect(ts).toContain('export class User extends BaseEntity');
    expect(ts).toContain('public verify(token: string): boolean');

    const java = exportUmlToJava(doc);
    expect(java).toContain('public abstract class BaseEntity');
    expect(java).toContain('public class User extends BaseEntity');

    const sql = exportErdToSqlDdl(doc);
    expect(sql).toContain('CREATE TABLE orders');
    expect(sql).toContain('id BIGINT NOT NULL');
    expect(sql).toContain('PRIMARY KEY (id)');
  });

  it('links CSV rows into matching shape metadata with 1-step Undo reversibility', () => {
    let doc = createBlankDocument('CSV Link Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const s1 = createShapeNodeFromDefinition('process', 'node-api', 120, 120);
    s1.text = { ...s1.text, content: 'Auth Service' };
    const seeded = executeCommand(doc, history, createAddNodesCommand([s1]), 1000);
    doc = seeded.document;
    history = seeded.history;

    const rows = parseCsvText('label,owner,sla_ms\nAuth Service,"Platform Team",35\n');
    expect(rows).toHaveLength(1);
    expect(rows[0].owner).toBe('Platform Team');

    const beforeLink = structuredClone(doc);
    const linked = executeCommand(doc, history, createLinkCsvDataCommand(rows), 2000);
    const updatedShape = linked.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(updatedShape.data?.owner).toBe('Platform Team');
    expect(updatedShape.data?.sla_ms).toBe('35');

    const undone = undoHistory(linked.document, linked.history);
    expect(undone.document).toEqual(beforeLink);
  });

  it('maintains 100% .ffd v1.0.0 schema & archive backward compatibility with Phase 7 nodes', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);

    const doc = createBlankDocument('v1.x Backward Compat');
    const bpmn = createShapeNodeFromDefinition('bpmn-task', 'b1', 160, 160);
    const c4 = createShapeNodeFromDefinition('c4-container', 'c1', 380, 160);
    const wf = createShapeNodeFromDefinition('wireframe-browser', 'w1', 620, 160);
    const swimlane = createContainerNodeFromDefinition('swimlane', 'sw1', 420, 420);
    doc.pages[0].layers[0].nodes.push(swimlane, bpmn, c4, wf);

    // Must validate against v1.0.0 JSON Schema cleanly
    expect(validate(doc)).toBe(true);
    expect(validate.errors).toBeNull();

    // Roundtrip pack/unpack .ffd archive identically
    const bytes = packFfdArchive(doc);
    const { document: unpacked } = unpackFfdArchive(bytes);
    expect(unpacked.schemaVersion).toBe('1.0.0');
    expect(unpacked.pages[0].layers[0].nodes).toHaveLength(4);
  });
});
