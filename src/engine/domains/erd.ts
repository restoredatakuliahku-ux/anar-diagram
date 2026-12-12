import type { ShapeNode } from '@/core/model/types';

export interface ErdColumn {
  id: string;
  name: string;
  dataType: string;
  isPk?: boolean;
  isFk?: boolean;
  nullable?: boolean;
}

export interface ErdEntityData {
  domain: 'erd-entity';
  tableName: string;
  columns: ErdColumn[];
}

export const COMMON_SQL_TYPES = [
  'UUID',
  'INT',
  'BIGINT',
  'VARCHAR(255)',
  'TEXT',
  'BOOLEAN',
  'TIMESTAMP',
  'DATE',
  'DECIMAL(10,2)',
  'JSONB',
];

export interface ErdRelationPreset {
  id: 'one-to-one' | 'one-to-many' | 'zero-one-to-many' | 'many-to-many';
  label: string;
  arrowStart: string;
  arrowEnd: string;
}

export const ERD_RELATION_PRESETS: ErdRelationPreset[] = [
  { id: 'one-to-one', label: '1 : 1 (One to One)', arrowStart: 'crow-one', arrowEnd: 'crow-one' },
  { id: 'one-to-many', label: '1 : N (One to Many)', arrowStart: 'crow-one', arrowEnd: 'crow-many' },
  {
    id: 'zero-one-to-many',
    label: '0..1 : 0..N (Optional)',
    arrowStart: 'crow-zero-one',
    arrowEnd: 'crow-zero-many',
  },
  { id: 'many-to-many', label: 'N : M (Many to Many)', arrowStart: 'crow-many', arrowEnd: 'crow-many' },
];

export function createDefaultErdEntityData(tableName = 'users'): ErdEntityData {
  return {
    domain: 'erd-entity',
    tableName,
    columns: [
      { id: 'c1', name: 'id', dataType: 'UUID', isPk: true },
      { id: 'c2', name: 'org_id', dataType: 'UUID', isFk: true },
      { id: 'c3', name: 'email', dataType: 'VARCHAR(255)' },
      { id: 'c4', name: 'created_at', dataType: 'TIMESTAMP' },
    ],
  };
}

export function getErdEntityData(shape: ShapeNode): ErdEntityData | null {
  const d = shape.data as Partial<ErdEntityData> | undefined;
  if (d && d.domain === 'erd-entity') {
    return d as ErdEntityData;
  }
  return null;
}

export function computeErdEntityHeight(data: ErdEntityData): number {
  const headerH = 34;
  const rowH = 22;
  const pad = 8;
  return Math.max(68, headerH + Math.max(1, data.columns.length) * rowH + pad);
}
