import type { ConnectorNode, DiagramNode, ShapeNode } from '@/core/model/types';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import {
  computeUmlClassHeight,
  createDefaultUmlClassData,
  parseUmlMemberSyntax,
  type UmlClassData,
} from '@/engine/domains/umlClass';
import { computeAutoLayoutPositions } from '@/engine/layout/autoLayout';

export interface TextToDiagramResult {
  format: 'mermaid-flowchart' | 'mermaid-class' | 'plantuml-sequence' | 'plantuml-class';
  nodes: DiagramNode[];
  warnings: string[];
}

function parseMermaidNodeToken(raw: string): {
  id: string;
  label: string;
  shapeType: string;
} {
  const token = raw.trim();
  // A((Circle))
  const circle = token.match(/^([A-Za-z0-9_-]+)\s*\(\((.+)\)\)$/);
  if (circle) return { id: circle[1], label: circle[2].trim(), shapeType: 'ellipse' };
  // A([Terminator])
  const stadium = token.match(/^([A-Za-z0-9_-]+)\s*\(\[(.+)\]\)$/);
  if (stadium) return { id: stadium[1], label: stadium[2].trim(), shapeType: 'terminator' };
  // A[(Database)]
  const db = token.match(/^([A-Za-z0-9_-]+)\s*\[\((.+)\)\]$/);
  if (db) return { id: db[1], label: db[2].trim(), shapeType: 'database' };
  // A{Decision}
  const dia = token.match(/^([A-Za-z0-9_-]+)\s*\{(.+)\}$/);
  if (dia) return { id: dia[1], label: dia[2].trim(), shapeType: 'decision' };
  // A[Process]
  const box = token.match(/^([A-Za-z0-9_-]+)\s*\[(.+)\]$/);
  if (box) return { id: box[1], label: box[2].trim(), shapeType: 'process' };
  // A(Rounded)
  const rnd = token.match(/^([A-Za-z0-9_-]+)\s*\((.+)\)$/);
  if (rnd) return { id: rnd[1], label: rnd[2].trim(), shapeType: 'rounded' };

  const idOnly = token.replace(/[^A-Za-z0-9_-]/g, '') || `n_${Math.random().toString(36).slice(2, 6)}`;
  return { id: idOnly, label: idOnly, shapeType: 'process' };
}

/**
 * Parses Mermaid Flowchart/Class or PlantUML Sequence/Class text into editable FlowForge nodes.
 * Fuzz-safe: never throws on malformed lines; reports skipped lines in `warnings`.
 */
export function parseTextToDiagram(source: string, idPrefix = 'imp'): TextToDiagramResult {
  const warnings: string[] = [];
  const rawLines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('%%') && !l.startsWith("'"));

  if (rawLines.length === 0) {
    return {
      format: 'mermaid-flowchart',
      nodes: [],
      warnings: ['Input teks kosong.'],
    };
  }

  const first = rawLines[0].toLowerCase();

  // ==================== MERMAID CLASS DIAGRAM ====================
  if (first.startsWith('classdiagram')) {
    const classMap = new Map<string, { shape: ShapeNode; data: UmlClassData }>();
    const connectors: ConnectorNode[] = [];
    let activeClass: string | null = null;
    let relIdx = 0;

    const ensureClass = (name: string) => {
      let entry = classMap.get(name);
      if (!entry) {
        const shape = createShapeNodeFromDefinition('uml-class', `${idPrefix}-cls-${name}`, 120, 120);
        const data = createDefaultUmlClassData('class', name);
        data.attributes = [];
        data.methods = [];
        shape.data = data as unknown as Record<string, unknown>;
        shape.text = { ...shape.text, content: name };
        entry = { shape, data };
        classMap.set(name, entry);
      }
      return entry;
    };

    for (let i = 1; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (line === '}') {
        activeClass = null;
        continue;
      }
      const openBlock = line.match(/^class\s+([A-Za-z0-9_]+)\s*\{$/);
      if (openBlock) {
        ensureClass(openBlock[1]);
        activeClass = openBlock[1];
        continue;
      }
      if (activeClass) {
        const entry = ensureClass(activeClass);
        const isMethod = line.includes('(') && line.includes(')');
        const member = parseUmlMemberSyntax(line, `m-${i}`, isMethod);
        if (isMethod) entry.data.methods.push(member);
        else entry.data.attributes.push(member);
        continue;
      }

      const rel = line.match(
        /^([A-Za-z0-9_]+)\s*(--\|>|\.\.\|>|--\*|--o|-->|\.\.>)\s*([A-Za-z0-9_]+)(?:\s*:\s*(.+))?$/
      );
      if (rel) {
        const [, fromName, op, toName, lbl] = rel;
        const f = ensureClass(fromName);
        const t = ensureClass(toName);
        const isDashed = op.startsWith('..');
        const arrowEnd =
          op.includes('|>')
            ? 'uml-inheritance'
            : op === '--*'
              ? 'uml-composition'
              : op === '--o'
                ? 'uml-aggregation'
                : 'open';
        connectors.push({
          id: `${idPrefix}-rel-${relIdx++}`,
          kind: 'connector',
          from: { kind: 'port', shapeId: f.shape.id, portId: 'e' },
          to: { kind: 'port', shapeId: t.shape.id, portId: 'w' },
          routing: 'orthogonal',
          waypoints: [],
          jumpStyle: 'arc',
          style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: isDashed ? 'dashed' : 'solid' },
          arrowStart: 'none',
          arrowEnd,
          labels: lbl ? [{ id: 'l1', text: lbl.trim(), t: 0.5, background: true }] : [],
        });
        continue;
      }

      const simpleClass = line.match(/^class\s+([A-Za-z0-9_]+)$/);
      if (simpleClass) {
        ensureClass(simpleClass[1]);
        continue;
      }

      warnings.push(`Baris ${i + 1} tidak dikenali: "${line}"`);
    }

    const shapes: ShapeNode[] = [];
    for (const { shape, data } of classMap.values()) {
      shape.data = data as unknown as Record<string, unknown>;
      shape.h = computeUmlClassHeight(data);
      shapes.push(shape);
    }

    const pos = computeAutoLayoutPositions(shapes, connectors, {
      algorithm: 'hierarchical-lr',
    });
    for (const s of shapes) {
      const p = pos.get(s.id);
      if (p) {
        s.x = p.x;
        s.y = p.y;
      }
    }
    return { format: 'mermaid-class', nodes: [...shapes, ...connectors], warnings };
  }

  // ==================== PLANTUML (@startuml) ====================
  if (first.startsWith('@startuml') || rawLines.some((l) => /^(\w+)\s*-+>>?\s*(\w+)\s*:/.test(l))) {
    const lifelines = new Map<string, ShapeNode>();
    const messages: ConnectorNode[] = [];
    let orderY = 140;

    const ensureLifeline = (name: string, isActor = false) => {
      let s = lifelines.get(name);
      if (!s) {
        const idx = lifelines.size;
        s = createShapeNodeFromDefinition(
          isActor ? 'uml-actor-lifeline' : 'uml-lifeline',
          `${idPrefix}-life-${name}`,
          160 + idx * 230,
          220
        );
        s.y = 60;
        s.h = 340;
        s.text = { ...s.text, content: name };
        lifelines.set(name, s);
      }
      return s;
    };

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (line.startsWith('@startuml') || line.startsWith('@enduml')) continue;

      const actorMatch = line.match(/^(actor|participant)\s+"?([^"]+)"?/i);
      if (actorMatch) {
        ensureLifeline(actorMatch[2].trim(), actorMatch[1].toLowerCase() === 'actor');
        continue;
      }

      const msgMatch = line.match(/^([A-Za-z0-9_]+)\s*(-->|->|->>|-->>)\s*([A-Za-z0-9_]+)\s*:\s*(.+)$/);
      if (msgMatch) {
        const [, fromName, op, toName, text] = msgMatch;
        const s1 = ensureLifeline(fromName);
        const s2 = ensureLifeline(toName);
        const isReturn = op.startsWith('--');
        const isSelf = fromName === toName;
        messages.push({
          id: `${idPrefix}-msg-${messages.length}`,
          kind: 'connector',
          from: { kind: 'floating', shapeId: s1.id },
          to: { kind: 'floating', shapeId: s2.id },
          routing: 'straight',
          waypoints: [],
          style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: isReturn ? 'dashed' : 'solid' },
          arrowStart: 'none',
          arrowEnd: isReturn ? 'open' : 'arrow',
          labels: [{ id: 'l1', text: text.trim(), t: 0.5, background: true }],
          data: {
            domain: 'uml-sequence',
            messageKind: isSelf ? 'self' : isReturn ? 'return' : 'sync',
            orderY,
          },
        });
        orderY += isSelf ? 64 : 52;
        continue;
      }

      warnings.push(`Baris PlantUML ${i + 1} dilewati: "${line}"`);
    }

    const shapes = Array.from(lifelines.values());
    for (const s of shapes) {
      s.h = Math.max(320, orderY + 40 - s.y);
    }
    return { format: 'plantuml-sequence', nodes: [...shapes, ...messages], warnings };
  }

  // ==================== MERMAID FLOWCHART / GRAPH ====================
  const isLR = /\b(LR|RL)\b/i.test(rawLines[0]);
  const startIdx = /^(flowchart|graph)\b/i.test(rawLines[0]) ? 1 : 0;
  const shapeMap = new Map<string, ShapeNode>();
  const connectors: ConnectorNode[] = [];

  const ensureFlowNode = (rawToken: string) => {
    const parsed = parseMermaidNodeToken(rawToken);
    let node = shapeMap.get(parsed.id);
    if (!node) {
      node = createShapeNodeFromDefinition(
        parsed.shapeType,
        `${idPrefix}-${parsed.id}`,
        120,
        120
      );
      node.text = { ...node.text, content: parsed.label };
      shapeMap.set(parsed.id, node);
    } else if (parsed.label !== parsed.id) {
      node.text = { ...node.text, content: parsed.label };
    }
    return node;
  };

  for (let i = startIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    const edge = line.match(
      /^(.+?)\s*(-->|-\.->|---|==>)(?:\|([^|]+)\|)?\s*(.+)$/
    );
    if (edge) {
      const [, lhs, op, label, rhs] = edge;
      const s1 = ensureFlowNode(lhs);
      const s2 = ensureFlowNode(rhs);
      connectors.push({
        id: `${idPrefix}-e-${connectors.length}`,
        kind: 'connector',
        from: { kind: 'port', shapeId: s1.id, portId: isLR ? 'e' : 's' },
        to: { kind: 'port', shapeId: s2.id, portId: isLR ? 'w' : 'n' },
        routing: 'orthogonal',
        waypoints: [],
        jumpStyle: 'arc',
        style: {
          stroke: '#64748B',
          strokeWidth: op === '==>' ? 2.5 : 1.5,
          strokeDash: op === '-.->' ? 'dashed' : 'solid',
        },
        arrowStart: 'none',
        arrowEnd: op === '---' ? 'none' : 'arrow',
        labels: label ? [{ id: 'l1', text: label.trim(), t: 0.5, background: true }] : [],
      });
      continue;
    }

    if (/^[A-Za-z0-9_-]+[\[\(\{]/.test(line)) {
      ensureFlowNode(line);
      continue;
    }

    warnings.push(`Baris ${i + 1} dilewati: "${line}"`);
  }

  const shapes = Array.from(shapeMap.values());
  const pos = computeAutoLayoutPositions(shapes, connectors, {
    algorithm: isLR ? 'hierarchical-lr' : 'hierarchical-tb',
  });
  for (const s of shapes) {
    const p = pos.get(s.id);
    if (p) {
      s.x = p.x;
      s.y = p.y;
    }
  }

  return {
    format: 'mermaid-flowchart',
    nodes: [...shapes, ...connectors],
    warnings,
  };
}
