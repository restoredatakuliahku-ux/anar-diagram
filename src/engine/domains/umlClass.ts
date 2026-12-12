import type { ConnectorNode, ShapeNode } from '@/core/model/types';

export type UmlVisibility = '+' | '-' | '#' | '~';
export type UmlStereotype = 'class' | 'interface' | 'abstract' | 'enum';

export interface UmlMember {
  id: string;
  visibility: UmlVisibility;
  name: string;
  type: string;
  params?: string;
  isStatic?: boolean;
  isAbstract?: boolean;
}

export interface UmlClassData {
  domain: 'uml-class';
  stereotype: UmlStereotype;
  className: string;
  attributes: UmlMember[];
  methods: UmlMember[];
  showAttributes: boolean;
  showMethods: boolean;
}

export const COMMON_UML_TYPES = [
  'string',
  'int',
  'number',
  'boolean',
  'void',
  'Date',
  'UUID',
  'List<T>',
  'Map<K, V>',
  'Set<T>',
  'Optional<T>',
  'Promise<T>',
  'byte[]',
];

export interface UmlRelationPreset {
  id:
    | 'association'
    | 'aggregation'
    | 'composition'
    | 'inheritance'
    | 'realization'
    | 'dependency'
    | 'include'
    | 'extend';
  label: string;
  arrowStart: string;
  arrowEnd: string;
  strokeDash: 'solid' | 'dashed';
  defaultLabel?: string;
}

export const UML_RELATION_PRESETS: UmlRelationPreset[] = [
  {
    id: 'association',
    label: 'Association',
    arrowStart: 'none',
    arrowEnd: 'open',
    strokeDash: 'solid',
  },
  {
    id: 'aggregation',
    label: 'Aggregation',
    arrowStart: 'uml-aggregation',
    arrowEnd: 'none',
    strokeDash: 'solid',
  },
  {
    id: 'composition',
    label: 'Composition',
    arrowStart: 'uml-composition',
    arrowEnd: 'none',
    strokeDash: 'solid',
  },
  {
    id: 'inheritance',
    label: 'Inheritance / Generalization',
    arrowStart: 'none',
    arrowEnd: 'uml-inheritance',
    strokeDash: 'solid',
  },
  {
    id: 'realization',
    label: 'Realization (Implements)',
    arrowStart: 'none',
    arrowEnd: 'uml-inheritance',
    strokeDash: 'dashed',
  },
  {
    id: 'dependency',
    label: 'Dependency',
    arrowStart: 'none',
    arrowEnd: 'open',
    strokeDash: 'dashed',
  },
  {
    id: 'include',
    label: 'Use Case «include»',
    arrowStart: 'none',
    arrowEnd: 'open',
    strokeDash: 'dashed',
    defaultLabel: '«include»',
  },
  {
    id: 'extend',
    label: 'Use Case «extend»',
    arrowStart: 'none',
    arrowEnd: 'open',
    strokeDash: 'dashed',
    defaultLabel: '«extend»',
  },
];

export function createDefaultUmlClassData(
  stereotype: UmlStereotype = 'class',
  className = 'User'
): UmlClassData {
  if (stereotype === 'interface') {
    return {
      domain: 'uml-class',
      stereotype: 'interface',
      className: className === 'User' ? 'Repository' : className,
      attributes: [],
      methods: [
        { id: 'm1', visibility: '+', name: 'findById', params: 'id: UUID', type: 'Optional<T>' },
        { id: 'm2', visibility: '+', name: 'save', params: 'entity: T', type: 'void' },
      ],
      showAttributes: false,
      showMethods: true,
    };
  }
  if (stereotype === 'enum') {
    return {
      domain: 'uml-class',
      stereotype: 'enum',
      className: className === 'User' ? 'Status' : className,
      attributes: [
        { id: 'a1', visibility: '+', name: 'ACTIVE', type: '' },
        { id: 'a2', visibility: '+', name: 'INACTIVE', type: '' },
      ],
      methods: [],
      showAttributes: true,
      showMethods: false,
    };
  }
  return {
    domain: 'uml-class',
    stereotype,
    className,
    attributes: [
      { id: 'a1', visibility: '-', name: 'id', type: 'UUID' },
      { id: 'a2', visibility: '-', name: 'email', type: 'string' },
    ],
    methods: [
      { id: 'm1', visibility: '+', name: 'getEmail', params: '', type: 'string' },
      { id: 'm2', visibility: '+', name: 'validate', params: '', type: 'boolean' },
    ],
    showAttributes: true,
    showMethods: true,
  };
}

/**
 * Parses UML member text like `+ name: string` or `# save(id: int): boolean`.
 */
export function parseUmlMemberSyntax(
  raw: string,
  id: string,
  isMethod = false
): UmlMember {
  const trimmed = raw.trim();
  let visibility: UmlVisibility = '+';
  let body = trimmed;

  if (
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('~')
  ) {
    visibility = trimmed[0] as UmlVisibility;
    body = trimmed.slice(1).trim();
  }

  if (isMethod) {
    const match = body.match(/^([^(:\s]+)\s*\(([^)]*)\)\s*(?::\s*(.+))?$/);
    if (match) {
      return {
        id,
        visibility,
        name: match[1].trim(),
        params: match[2].trim(),
        type: (match[3] ?? 'void').trim(),
      };
    }
  }

  const colonIdx = body.indexOf(':');
  if (colonIdx >= 0) {
    return {
      id,
      visibility,
      name: body.slice(0, colonIdx).trim(),
      params: isMethod ? '' : undefined,
      type: body.slice(colonIdx + 1).trim(),
    };
  }

  return {
    id,
    visibility,
    name: body || (isMethod ? 'doWork' : 'field'),
    params: isMethod ? '' : undefined,
    type: isMethod ? 'void' : 'string',
  };
}

export function formatUmlMember(member: UmlMember, isMethod = false): string {
  if (isMethod) {
    const ret = member.type ? `: ${member.type}` : '';
    return `${member.visibility} ${member.name}(${member.params ?? ''})${ret}`;
  }
  const typePart = member.type ? `: ${member.type}` : '';
  return `${member.visibility} ${member.name}${typePart}`;
}

export function getUmlClassData(shape: ShapeNode): UmlClassData | null {
  const d = shape.data as Partial<UmlClassData> | undefined;
  if (d && d.domain === 'uml-class') {
    return d as UmlClassData;
  }
  return null;
}

/**
 * Computes exact height needed for a 3-compartment UML Class box so Canvas & SVG stay consistent.
 */
export function computeUmlClassHeight(data: UmlClassData): number {
  const headerH = data.stereotype === 'class' ? 36 : 48;
  const rowH = 20;
  const pad = 10;
  let total = headerH;
  if (data.showAttributes) {
    total += Math.max(1, data.attributes.length) * rowH + pad;
  }
  if (data.showMethods) {
    total += Math.max(1, data.methods.length) * rowH + pad;
  }
  return Math.max(64, total);
}

export interface UmlValidationIssue {
  code:
    | 'self-inheritance'
    | 'interface-cannot-extend-class'
    | 'class-must-realize-interface'
    | 'enum-cannot-inherit';
  message: string;
}

/**
 * Validates UML 2.5 class diagram relationships (PRD 4.3.1).
 */
export function validateUmlRelation(
  connector: ConnectorNode,
  shapeMap: Map<string, ShapeNode>
): UmlValidationIssue | null {
  if (connector.from.kind === 'free' || connector.to.kind === 'free') return null;

  const fromShape = shapeMap.get(connector.from.shapeId);
  const toShape = shapeMap.get(connector.to.shapeId);
  if (!fromShape || !toShape) return null;

  const fromClass = getUmlClassData(fromShape);
  const toClass = getUmlClassData(toShape);
  if (!fromClass || !toClass) return null;

  const isInheritance =
    connector.arrowEnd === 'uml-inheritance' &&
    (connector.style.strokeDash ?? 'solid') === 'solid';
  const isRealization =
    connector.arrowEnd === 'uml-inheritance' &&
    connector.style.strokeDash === 'dashed';

  if ((isInheritance || isRealization) && fromShape.id === toShape.id) {
    return {
      code: 'self-inheritance',
      message: 'UML Error: Kelas tidak boleh mewarisi dirinya sendiri.',
    };
  }

  if (isInheritance) {
    if (fromClass.stereotype === 'enum') {
      return {
        code: 'enum-cannot-inherit',
        message: 'UML Error: Enum tidak dapat mewarisi kelas lain.',
      };
    }
    if (fromClass.stereotype === 'interface' && toClass.stereotype !== 'interface') {
      return {
        code: 'interface-cannot-extend-class',
        message: 'UML Error: Interface tidak boleh mewarisi (extends) Class konkret.',
      };
    }
    if (fromClass.stereotype !== 'interface' && toClass.stereotype === 'interface') {
      return {
        code: 'class-must-realize-interface',
        message:
          'UML Warning: Gunakan relasi Realization (garis putus-putus) dari Class ke Interface.',
      };
    }
  }

  return null;
}
