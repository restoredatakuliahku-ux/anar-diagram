import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import { createBlankDocument } from '@/core/model/types';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';

function createValidator() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv.compile(schema);
}

describe('Phase 0 Gate — .ffd v1 JSON Schema validation', () => {
  it('accepts a blank FlowForge document', () => {
    const validate = createValidator();
    const doc = createBlankDocument('Skema Uji');
    const valid = validate(doc);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });

  it('accepts the 2,000 shapes + 3,000 connectors benchmark document', () => {
    const validate = createValidator();
    const doc = createStressBenchmarkDocument(2000, 3000);
    const valid = validate(doc);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });

  it('accepts containers, groups, floating/free connectors, and altText', () => {
    const validate = createValidator();
    const doc = createBlankDocument('Extended Nodes');
    doc.altText = 'Arsitektur contoh';
    doc.pages[0].layers[0].nodes.push(
      {
        id: 'cont-1',
        kind: 'container',
        containerType: 'network-subnet',
        parentId: null,
        x: 0,
        y: 0,
        w: 400,
        h: 300,
        title: 'Subnet A',
        style: { stroke: '#0EA5E9', strokeWidth: 1.5 },
        altText: 'Subnet produksi',
      },
      {
        id: 'grp-1',
        kind: 'group',
        parentId: 'cont-1',
        childIds: [],
      },
      {
        id: 'conn-free',
        kind: 'connector',
        from: { kind: 'floating', shapeId: 's-1' },
        to: { kind: 'free', point: { x: 250, y: 120 } },
        routing: 'curved',
        waypoints: [{ x: 100, y: 120 }],
        jumpStyle: 'arc',
        style: { stroke: '#4F46E5', strokeWidth: 2 },
        arrowStart: 'none',
        arrowEnd: 'crow-many',
      }
    );
    const valid = validate(doc);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });

  it('rejects documents with unsupported schemaVersion', () => {
    const validate = createValidator();
    const badDoc = { ...createBlankDocument(), schemaVersion: '9.9.9' };
    expect(validate(badDoc)).toBe(false);
  });
});
