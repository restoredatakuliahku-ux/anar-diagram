import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBlankDocument,
  type ConnectorNode,
  type FlowForgeDocument,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import {
  createUpdateConnectorCommand,
  getConnectorCenterLabel,
  upsertConnectorCenterLabel,
} from '@/core/commands/connectorCommands';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import { getClosestRatioOnPolyline } from '@/engine/connectors/connectorGeometry';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { useEditorStore } from '@/core/store/useEditorStore';
import { CanvasWorkspace } from '@/components/CanvasWorkspace';
import {
  renderContentLayer,
  renderOverlayLayer,
} from '@/engine/renderer/multiLayerRenderer';
import { exportPageToSvg } from '@/engine/export/svgExporter';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';

function makeTwoShapeConnectorDoc(): FlowForgeDocument {
  const doc = createBlankDocument('Connector Label Test');
  const s1 = createShapeNodeFromDefinition('process', 's1', 160, 200);
  const s2 = createShapeNodeFromDefinition('process', 's2', 480, 200);
  const conn: ConnectorNode = {
    id: 'conn-1',
    kind: 'connector',
    from: { kind: 'port', shapeId: 's1', portId: 'e' },
    to: { kind: 'port', shapeId: 's2', portId: 'w' },
    routing: 'straight',
    waypoints: [],
    style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
    arrowStart: 'none',
    arrowEnd: 'arrow',
    labels: [],
  };
  doc.pages[0].layers[0].nodes.push(s1, s2, conn);
  return doc;
}

describe('Phase 8 Gate — Connector Labeling, Midpoint Decoupling & Layer 3 Pill Rendering', () => {
  it('preserves endpoint multiplicity labels & custom center ratio t when updating or clearing center label', () => {
    const initial = [
      { id: 'm-from', text: '1', t: 0.12, background: true },
      { id: 'lbl-c', text: 'owns', t: 0.62, background: true },
      { id: 'm-to', text: '0..*', t: 0.88, background: true },
    ];

    // Rename center label -> preserves multiplicities and t=0.62
    const updated = upsertConnectorCenterLabel(initial, 'manages');
    expect(updated).toHaveLength(3);
    expect(updated.find((l) => l.id === 'm-from')?.text).toBe('1');
    expect(updated.find((l) => l.id === 'm-to')?.text).toBe('0..*');
    const center = getConnectorCenterLabel(updated);
    expect(center?.text).toBe('manages');
    expect(center?.t).toBe(0.62);

    // Clear center label -> keeps multiplicities intact!
    const cleared = upsertConnectorCenterLabel(updated, '   ');
    expect(cleared).toHaveLength(2);
    expect(getConnectorCenterLabel(cleared)).toBeUndefined();
    expect(cleared.map((l) => l.text)).toEqual(['1', '0..*']);

    // Command Pattern Undo/Redo reversibility
    const doc = makeTwoShapeConnectorDoc();
    const history: HistoryState = { past: [], future: [], maxSteps: 200 };
    const applied = executeCommand(
      doc,
      history,
      createUpdateConnectorCommand('conn-1', {
        labels: upsertConnectorCenterLabel([], 'Approved'),
      }),
      1000
    );
    const connAfter = applied.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'conn-1'
    ) as ConnectorNode;
    expect(getConnectorCenterLabel(connAfter.labels)?.text).toBe('Approved');

    const undone = undoHistory(applied.document, applied.history);
    const connUndone = undone.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'conn-1'
    ) as ConnectorNode;
    expect(connUndone.labels).toHaveLength(0);

    const redone = redoHistory(undone.document, undone.history);
    const connRedone = redone.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'conn-1'
    ) as ConnectorNode;
    expect(getConnectorCenterLabel(connRedone.labels)?.text).toBe('Approved');
  });

  it('projects points accurately along a polyline via getClosestRatioOnPolyline', () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(getClosestRatioOnPolyline({ x: 50, y: 10 }, poly)).toBeCloseTo(0.25, 2);
    expect(getClosestRatioOnPolyline({ x: 100, y: 0 }, poly)).toBeCloseTo(0.5, 2);
    expect(getClosestRatioOnPolyline({ x: 95, y: 50 }, poly)).toBeCloseTo(0.75, 2);
  });

  describe('Interactive CanvasWorkspace inline connector label editing', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
      // Stub ResizeObserver & canvas 2d context for JSDOM
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);

      useDocumentStore.getState().replaceDocument(makeTwoShapeConnectorDoc());
      useEditorStore.setState({
        selectedIds: ['conn-1'],
        editingNodeId: null,
        viewport: { offsetX: 0, offsetY: 0, zoom: 1 },
      });
    });

    afterEach(() => {
      act(() => {
        root.unmount();
      });
      container.remove();
      vi.restoreAllMocks();
    });

    it('commits connector label on Enter without double-commit, and cancels cleanly on Escape without saving', () => {
      act(() => {
        root.render(React.createElement(CanvasWorkspace, { isDark: false }));
      });

      // Open inline editor (simulating double-click or Enter/F2 shortcut)
      act(() => {
        useEditorStore.getState().setEditingNodeId('conn-1');
      });

      const textarea = container.querySelector(
        'textarea[aria-label="Edit connector label"]'
      ) as HTMLTextAreaElement | null;
      expect(textarea).not.toBeNull();

      // Type a 2-line label ("Disetujui\nOleh Manager") and press Enter
      const nativeValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      )?.set;
      act(() => {
        nativeValueSetter?.call(textarea, 'Disetujui\nOleh Manager');
        textarea!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      // Shift+Enter should NOT close editor
      act(() => {
        textarea!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(useEditorStore.getState().editingNodeId).toBe('conn-1');

      // Enter without Shift commits immediately
      act(() => {
        textarea!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        );
      });

      // Editor closed, 2-line label committed in exactly 1 history entry
      expect(useEditorStore.getState().editingNodeId).toBeNull();
      const docAfterEnter = useDocumentStore.getState().document;
      const connAfterEnter = docAfterEnter.pages[0].layers[0].nodes.find(
        (n) => n.id === 'conn-1'
      ) as ConnectorNode;
      expect(getConnectorCenterLabel(connAfterEnter.labels)?.text).toBe(
        'Disetujui\nOleh Manager'
      );
      expect(useDocumentStore.getState().history.past).toHaveLength(1);

      // SVG export renders both lines as <tspan> with full knockout <rect>
      const svg = exportPageToSvg(docAfterEnter, docAfterEnter.pages[0]);
      expect(svg).toContain('<tspan');
      expect(svg).toContain('Disetujui');
      expect(svg).toContain('Oleh Manager');

      // Re-open editor, change text, then press Escape -> must NOT save!
      act(() => {
        useEditorStore.getState().setEditingNodeId('conn-1');
      });
      const textarea2 = container.querySelector(
        'textarea[aria-label="Edit connector label"]'
      ) as HTMLTextAreaElement | null;
      expect(textarea2?.value).toBe('Disetujui\nOleh Manager');

      act(() => {
        nativeValueSetter?.call(textarea2, 'Batal Ubah');
        textarea2!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => {
        textarea2!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });

      expect(useEditorStore.getState().editingNodeId).toBeNull();
      const connAfterEsc = useDocumentStore
        .getState()
        .document.pages[0].layers[0].nodes.find((n) => n.id === 'conn-1') as ConnectorNode;
      expect(getConnectorCenterLabel(connAfterEsc.labels)?.text).toBe(
        'Disetujui\nOleh Manager'
      );
      expect(useDocumentStore.getState().history.past).toHaveLength(1);
    });
  });

  it('re-renders selected connector label pill on Layer 3 above the selection stroke', () => {
    const doc = makeTwoShapeConnectorDoc();
    const conn = doc.pages[0].layers[0].nodes.find(
      (n) => n.id === 'conn-1'
    ) as ConnectorNode;
    conn.labels = [{ id: 'lbl-1', text: 'Approve\nLine 2', t: 0.5, background: true }];

    const scene = buildFlattenedScene(doc);
    const fillTextCalls: string[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      measureText: (txt: string) => ({ width: txt.length * 7 }),
      fillText: (txt: string) => fillTextCalls.push(txt),
    } as unknown as CanvasRenderingContext2D;

    renderOverlayLayer(
      mockCtx,
      800,
      600,
      1,
      scene,
      { offsetX: 0, offsetY: 0, zoom: 1 },
      {
        selectedIds: ['conn-1'],
        hoveredId: null,
        activeTool: 'select',
        marquee: null,
        draftConnector: null,
        activeGuides: [],
        activeSpacings: [],
        editingNodeId: null,
        validateDangling: true,
      },
      false
    );

    expect(fillTextCalls).toContain('Approve');
    expect(fillTextCalls).toContain('Line 2');

    // Also verify hovered (unselected) connector keeps its label clean above the Layer 3 hover stroke
    const hoverFillCalls: string[] = [];
    const hoverCtx = {
      ...mockCtx,
      fillText: (txt: string) => hoverFillCalls.push(txt),
    } as unknown as CanvasRenderingContext2D;

    renderOverlayLayer(
      hoverCtx,
      800,
      600,
      1,
      scene,
      { offsetX: 0, offsetY: 0, zoom: 1 },
      {
        selectedIds: [],
        hoveredId: 'conn-1',
        activeTool: 'select',
        marquee: null,
        draftConnector: null,
        activeGuides: [],
        activeSpacings: [],
        editingNodeId: null,
        validateDangling: true,
      },
      false
    );

    expect(hoverFillCalls).toContain('Approve');
    expect(hoverFillCalls).toContain('Line 2');
  });

  it('renders transparent textbox shapes placed over a connector ABOVE the line with white text knockout', () => {
    const prevPath2D = (globalThis as unknown as { Path2D?: unknown }).Path2D;
    (globalThis as unknown as { Path2D: unknown }).Path2D = class {
      d: string;
      constructor(d = '') {
        this.d = d;
      }
    };
    try {
      const doc = makeTwoShapeConnectorDoc();
      const tb = createShapeNodeFromDefinition('textbox', 'tb-over-line', 320, 200);
      tb.text = { ...tb.text, content: 'Label Baris 1\nBaris 2' };
      doc.pages[0].layers[0].nodes.push(tb);

      const scene = buildFlattenedScene(doc);
      const events: string[] = [];
      const mockCtx = {
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        rotate: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        closePath: vi.fn(),
        arc: vi.fn(),
        fill: () => events.push('fill'),
        stroke: () => events.push('stroke'),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        setLineDash: vi.fn(),
        measureText: (txt: string) => ({ width: txt.length * 7 }),
        fillText: (txt: string) => events.push(`text:${txt}`),
      } as unknown as CanvasRenderingContext2D;

      renderContentLayer(
        mockCtx,
        800,
        600,
        1,
        scene,
        { offsetX: 0, offsetY: 0, zoom: 1 }
      );

      const idxLine1 = events.indexOf('text:Label Baris 1');
      const idxLine2 = events.indexOf('text:Baris 2');
      expect(idxLine1).toBeGreaterThan(-1);
      expect(idxLine2).toBeGreaterThan(idxLine1);
      // Unified white knockout block must be painted right before rendering the multi-line textbox
      expect(events[idxLine1 - 1]).toBe('fill');
    } finally {
      (globalThis as unknown as { Path2D?: unknown }).Path2D = prevPath2D;
    }
  });
});
