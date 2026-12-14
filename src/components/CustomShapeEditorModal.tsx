import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Diamond,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  Layers,
  Lock,
  Maximize2,
  Minus,
  MousePointer2,
  MoveRight,
  Pencil,
  PenTool,
  Plus,
  Redo2,
  Save,
  Shapes,
  Sliders,
  Sparkles,
  Square,
  Star,
  Target,
  Trash2,
  Triangle,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type {
  CustomShapeElement,
  CustomShapeRecord,
  CustomShapeVertex,
  Point,
  Port,
} from '@/core/model/types';
import { BufferedNumberInput } from '@/components/BufferedNumberInput';
import {
  buildCustomShapeOutline,
  buildElementSvgPath,
  createCustomShapeSlug,
  createDefaultCustomPorts,
  createElementFromDragBounds,
  createElementFromPreset,
  createUniqueCustomShapeId,
  flipCustomElements,
  inferPortDirection,
  normalizeCustomElementsToBounds,
  simplifyFreehandPoints,
  translateCustomElement,
  type StudioDrawShapeKind,
} from '@/engine/shapes/customShapeStore';
import { parseCustomSvgShape } from '@/engine/io/importSanitizer';
import { useEditorStore } from '@/core/store/useEditorStore';

export type CustomShapeSaveTarget = 'project' | 'app' | 'both';
type StudioTool =
  | 'edit'
  | StudioDrawShapeKind
  | 'pen'
  | 'freehand'
  | 'ports';

interface CanvasSnapshot {
  elements: CustomShapeElement[];
  selectedElementId: string | null;
  rawPathOverride: string | null;
}

type StudioDrag =
  | { kind: 'vertex'; elementId: string; vertexIdx: number }
  | { kind: 'ellipse-handle'; elementId: string; axis: 'n' | 's' | 'e' | 'w' }
  | {
      kind: 'move-element';
      elementId: string;
      startNorm: Point;
      initialElement: CustomShapeElement;
    }
  | {
      kind: 'draw-shape';
      shapeKind: StudioDrawShapeKind;
      startNorm: Point;
      currentNorm: Point;
      shiftKey: boolean;
    };

export interface CustomShapeEditorModalProps {
  open: boolean;
  editingRecord?: CustomShapeRecord | null;
  editingScope?: CustomShapeSaveTarget;
  existingShapeIds?: string[];
  existingShapeNames?: string[];
  onClose: () => void;
  onSaveCustomShape: (
    record: CustomShapeRecord,
    targetScope: CustomShapeSaveTarget,
    insertOnCanvas: boolean
  ) => void;
  onDeleteCustomShape?: (shapeId: string, scope: CustomShapeSaveTarget) => void;
}

const STUDIO_BOX_W = 120;
const STUDIO_BOX_H = 100;
const STUDIO_ASPECT = STUDIO_BOX_W / STUDIO_BOX_H;

let studioElSeq = 1;
function nextElId(prefix = 'el'): string {
  return `${prefix}-${Date.now().toString(36)}-${studioElSeq++}`;
}

function snapNorm(val: number, enabled: boolean): number {
  const clamped = Math.max(-0.48, Math.min(0.48, val));
  if (!enabled) return Number(clamped.toFixed(3));
  return Number((Math.round(clamped * 20) / 20).toFixed(3));
}

function cloneElements(list: CustomShapeElement[]): CustomShapeElement[] {
  return list.map((el) => ({
    ...el,
    vertices: el.vertices ? el.vertices.map((v) => ({ ...v })) : undefined,
  }));
}

function isDrawShapeTool(tool: StudioTool): tool is StudioDrawShapeKind {
  return (
    tool === 'rect' ||
    tool === 'ellipse' ||
    tool === 'triangle' ||
    tool === 'diamond' ||
    tool === 'star' ||
    tool === 'arrow-right' ||
    tool === 'line'
  );
}

const DRAW_TOOL_META: Array<{
  id: StudioDrawShapeKind;
  label: string;
  icon: React.FC<{ className?: string }>;
  rotateIcon?: boolean;
}> = [
  { id: 'rect', label: 'Persegi', icon: Square },
  { id: 'ellipse', label: 'Lingkaran', icon: Circle },
  { id: 'triangle', label: 'Segitiga', icon: Triangle },
  { id: 'diamond', label: 'Diamond', icon: Diamond },
  { id: 'star', label: 'Bintang', icon: Star },
  { id: 'arrow-right', label: 'Panah', icon: MoveRight },
  { id: 'line', label: 'Garis', icon: Minus, rotateIcon: true },
];

const TOOL_LABELS: Record<StudioTool, string> = {
  edit: 'Pilih & Edit',
  rect: 'Persegi',
  ellipse: 'Lingkaran',
  triangle: 'Segitiga',
  diamond: 'Diamond',
  star: 'Bintang',
  'arrow-right': 'Panah',
  line: 'Garis',
  pen: 'Pen Poligon',
  freehand: 'Gambar Bebas',
  ports: 'Port Koneksi',
};

export const CustomShapeEditorModal: React.FC<CustomShapeEditorModalProps> = ({
  open,
  editingRecord,
  editingScope = 'project',
  existingShapeIds = [],
  existingShapeNames = [],
  onClose,
  onSaveCustomShape,
  onDeleteCustomShape,
}) => {
  const showToast = useEditorStore((s) => s.showToast);

  const [name, setName] = useState('Shape Baru');
  const [fill, setFill] = useState('#EEF0FF');
  const [stroke, setStroke] = useState('#4F46E5');
  const [defaultW, setDefaultW] = useState(120);
  const [defaultH, setDefaultH] = useState(96);
  const [saveTarget, setSaveTarget] = useState<CustomShapeSaveTarget>('project');
  const [rightTab, setRightTab] = useState<'properties' | 'layers'>('properties');

  const [tool, setTool] = useState<StudioTool>('edit');
  const [snapGrid, setSnapGrid] = useState(true);
  const [elements, setElements] = useState<CustomShapeElement[]>(() => [
    createElementFromPreset('rect', 'el-init-1', 0.86, 0, 0),
  ]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>('el-init-1');
  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
  const [rawPathOverride, setRawPathOverride] = useState<string | null>(null);
  const [pathBoxW, setPathBoxW] = useState(STUDIO_BOX_W);
  const [pathBoxH, setPathBoxH] = useState(STUDIO_BOX_H);
  const [ports, setPorts] = useState<Port[]>(createDefaultCustomPorts);

  const [studioDrag, setStudioDrag] = useState<StudioDrag | null>(null);
  const [penDraftId, setPenDraftId] = useState<string | null>(null);
  const [freehandDraft, setFreehandDraft] = useState<Point[] | null>(null);
  const [showAdvancedPath, setShowAdvancedPath] = useState(false);

  const [undoStack, setUndoStack] = useState<CanvasSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CanvasSnapshot[]>([]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const svgFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setUndoStack([]);
    setRedoStack([]);
    setSelectedVertexIdx(null);
    setStudioDrag(null);
    setPenDraftId(null);
    setFreehandDraft(null);
    setShowAdvancedPath(false);
    setRightTab('properties');

    if (editingRecord) {
      setName(editingRecord.name);
      setFill(editingRecord.fill || '#EEF0FF');
      setStroke(editingRecord.stroke || '#4F46E5');
      setDefaultW(editingRecord.defaultW || 120);
      setDefaultH(editingRecord.defaultH || 96);
      setSaveTarget(editingScope);
      setPorts(
        editingRecord.ports?.length
          ? editingRecord.ports.map((p) => ({ ...p }))
          : createDefaultCustomPorts()
      );
      if (editingRecord.elements && editingRecord.elements.length > 0) {
        const loaded = cloneElements(editingRecord.elements);
        setElements(loaded);
        setSelectedElementId(loaded[0].id);
        setRawPathOverride(null);
        setPathBoxW(STUDIO_BOX_W);
        setPathBoxH(STUDIO_BOX_H);
        setTool('edit');
      } else if (editingRecord.vertices && editingRecord.vertices.length >= 2) {
        const singleEl: CustomShapeElement = {
          id: nextElId('poly'),
          kind: 'polygon',
          label: editingRecord.name || 'Bentuk Utama',
          vertices: editingRecord.vertices.map((v) => ({ ...v })),
          closed: editingRecord.closed !== false,
          fill: editingRecord.closed !== false ? 'inherit' : 'none',
          stroke: 'inherit',
          strokeDash: 'solid',
        };
        setElements([singleEl]);
        setSelectedElementId(singleEl.id);
        setRawPathOverride(null);
        setPathBoxW(STUDIO_BOX_W);
        setPathBoxH(STUDIO_BOX_H);
        setTool('edit');
      } else {
        setElements([]);
        setSelectedElementId(null);
        setRawPathOverride(editingRecord.pathD);
        setPathBoxW(editingRecord.pathBoxW ?? editingRecord.defaultW ?? STUDIO_BOX_W);
        setPathBoxH(editingRecord.pathBoxH ?? editingRecord.defaultH ?? STUDIO_BOX_H);
        setTool('ports');
      }
    } else {
      const initialEl = createElementFromPreset('rect', nextElId('rect'), 0.82, 0, 0);
      const usedNames = new Set(existingShapeNames.map((n) => n.trim().toLowerCase()));
      let suggestedName = 'Shape Baru';
      if (usedNames.has(suggestedName.toLowerCase())) {
        let num = 2;
        while (usedNames.has(`shape baru ${num}`)) num += 1;
        suggestedName = `Shape Baru ${num}`;
      }
      setName(suggestedName);
      setFill('#EEF0FF');
      setStroke('#4F46E5');
      setDefaultW(120);
      setDefaultH(96);
      setSaveTarget('project');
      setElements([initialEl]);
      setSelectedElementId(initialEl.id);
      setRawPathOverride(null);
      setPathBoxW(STUDIO_BOX_W);
      setPathBoxH(STUDIO_BOX_H);
      setPorts(createDefaultCustomPorts());
      setTool('edit');
    }
  }, [open, editingRecord, editingScope]);

  // Modal-scoped keyboard shortcuts (Esc, Delete, Ctrl+Z / Ctrl+Y)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape') {
        e.stopPropagation();
        if (tool !== 'edit') {
          setTool('edit');
          setPenDraftId(null);
          setStudioDrag(null);
        } else {
          setSelectedVertexIdx(null);
        }
        return;
      }

      if (mod && key === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) handleStudioRedo();
        else handleStudioUndo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        handleStudioRedo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementId) {
        e.preventDefault();
        e.stopPropagation();
        const el = elements.find((item) => item.id === selectedElementId);
        if (
          selectedVertexIdx !== null &&
          el?.vertices &&
          el.vertices.length > 2
        ) {
          pushUndoSnapshot();
          setElements((prev) =>
            prev.map((item) =>
              item.id === selectedElementId
                ? {
                    ...item,
                    vertices: (item.vertices ?? []).filter((_, i) => i !== selectedVertexIdx),
                  }
                : item
            )
          );
          setSelectedVertexIdx(null);
        } else {
          deleteElement(selectedElementId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const pushUndoSnapshot = () => {
    setUndoStack((prev) => [
      ...prev.slice(-39),
      {
        elements: cloneElements(elements),
        selectedElementId,
        rawPathOverride,
      },
    ]);
    setRedoStack([]);
  };

  const handleStudioUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setRedoStack((r) => [
      ...r,
      { elements: cloneElements(elements), selectedElementId, rawPathOverride },
    ]);
    setUndoStack((u) => u.slice(0, -1));
    setElements(prevSnap.elements);
    setSelectedElementId(prevSnap.selectedElementId);
    setRawPathOverride(prevSnap.rawPathOverride);
    setSelectedVertexIdx(null);
    setPenDraftId(null);
  };

  const handleStudioRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    setUndoStack((u) => [
      ...u,
      { elements: cloneElements(elements), selectedElementId, rawPathOverride },
    ]);
    setRedoStack((r) => r.slice(0, -1));
    setElements(nextSnap.elements);
    setSelectedElementId(nextSnap.selectedElementId);
    setRawPathOverride(nextSnap.rawPathOverride);
    setSelectedVertexIdx(null);
    setPenDraftId(null);
  };

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedElementId) ?? null,
    [elements, selectedElementId]
  );

  const compositePathD = useMemo(() => {
    if (rawPathOverride !== null && elements.length === 0) {
      return buildCustomShapeOutline(
        { pathD: rawPathOverride, pathBoxW, pathBoxH },
        STUDIO_BOX_W,
        STUDIO_BOX_H
      );
    }
    return elements
      .map((el) => buildElementSvgPath(el, STUDIO_BOX_W, STUDIO_BOX_H))
      .filter(Boolean)
      .join(' ');
  }, [rawPathOverride, pathBoxW, pathBoxH, elements]);

  const draftShapePreview = useMemo(() => {
    if (studioDrag?.kind !== 'draw-shape') return null;
    const previewEl = createElementFromDragBounds(
      studioDrag.shapeKind,
      studioDrag.startNorm,
      studioDrag.currentNorm,
      'preview',
      studioDrag.shiftKey,
      STUDIO_ASPECT
    );
    const d = buildElementSvgPath(previewEl, STUDIO_BOX_W, STUDIO_BOX_H);
    const isLine = previewEl.kind === 'line';
    return { d, isLine };
  }, [studioDrag]);

  const edgeMidpoints = useMemo(() => {
    if (!selectedElement || selectedElement.kind === 'ellipse') return [];
    const verts = selectedElement.vertices ?? [];
    if (verts.length < 2) return [];
    const isClosed = selectedElement.kind === 'polygon' && selectedElement.closed !== false;
    const mids: Array<{ insertAt: number; x: number; y: number }> = [];
    const count = isClosed ? verts.length : verts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      mids.push({
        insertAt: i + 1,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      });
    }
    return mids;
  }, [selectedElement]);

  if (!open) return null;

  const clientToNorm = (e: React.PointerEvent | React.MouseEvent): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * 136 - 68;
    const vy = ((e.clientY - rect.top) / rect.height) * 116 - 58;
    return { x: vx / STUDIO_BOX_W, y: vy / STUDIO_BOX_H };
  };

  const updateSelectedElement = (patch: Partial<CustomShapeElement>, recordUndo = true) => {
    if (!selectedElementId) return;
    if (recordUndo) pushUndoSnapshot();
    setElements((prev) =>
      prev.map((el) => (el.id === selectedElementId ? { ...el, ...patch } : el))
    );
  };

  const reorderElement = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= elements.length) return;
    pushUndoSnapshot();
    const next = [...elements];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setElements(next);
  };

  const duplicateElement = (el: CustomShapeElement) => {
    pushUndoSnapshot();
    const dup = translateCustomElement(
      {
        ...el,
        id: nextElId(el.kind),
        label: `${el.label ?? el.kind} (salinan)`,
        vertices: el.vertices ? el.vertices.map((v) => ({ ...v })) : undefined,
      },
      0.06,
      0.06
    );
    setElements((prev) => [...prev, dup]);
    setSelectedElementId(dup.id);
    setSelectedVertexIdx(null);
  };

  const deleteElement = (elId: string) => {
    pushUndoSnapshot();
    const remaining = elements.filter((el) => el.id !== elId);
    setElements(remaining);
    if (selectedElementId === elId) {
      setSelectedElementId(remaining[remaining.length - 1]?.id ?? null);
      setSelectedVertexIdx(null);
    }
    if (penDraftId === elId) setPenDraftId(null);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const pt = clientToNorm(e);

    if (tool === 'ports') {
      const nx = Math.max(0, Math.min(1, Number((pt.x + 0.5).toFixed(2))));
      const ny = Math.max(0, Math.min(1, Number((pt.y + 0.5).toFixed(2))));
      const existingIdx = ports.findIndex((p) => Math.hypot(p.nx - nx, p.ny - ny) < 0.08);
      if (existingIdx >= 0 && ports.length > 1) {
        setPorts(ports.filter((_, i) => i !== existingIdx));
        return;
      }
      setPorts([
        ...ports,
        {
          id: `cp-${Date.now().toString(36).slice(-3)}-${ports.length + 1}`,
          nx,
          ny,
          direction: inferPortDirection(nx, ny),
          maxConnections: null,
        },
      ]);
      return;
    }

    // Drag-to-draw ANY armed primitive shape or line right on the canvas!
    if (isDrawShapeTool(tool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const startNorm = { x: snapNorm(pt.x, snapGrid), y: snapNorm(pt.y, snapGrid) };
      setStudioDrag({
        kind: 'draw-shape',
        shapeKind: tool,
        startNorm,
        currentNorm: startNorm,
        shiftKey: e.shiftKey,
      });
      return;
    }

    if (tool === 'pen') {
      const sx = snapNorm(pt.x, snapGrid);
      const sy = snapNorm(pt.y, snapGrid);
      const activePenEl = penDraftId
        ? elements.find((el) => el.id === penDraftId)
        : null;

      if (
        activePenEl &&
        activePenEl.vertices &&
        activePenEl.vertices.length >= 3 &&
        !activePenEl.closed &&
        Math.hypot(activePenEl.vertices[0].x - sx, activePenEl.vertices[0].y - sy) < 0.075
      ) {
        pushUndoSnapshot();
        setElements((prev) =>
          prev.map((el) =>
            el.id === activePenEl.id ? { ...el, closed: true, fill: 'inherit' } : el
          )
        );
        setPenDraftId(null);
        setTool('edit');
        return;
      }

      pushUndoSnapshot();
      setRawPathOverride(null);
      if (activePenEl && activePenEl.vertices && !activePenEl.closed) {
        const nextVerts = [...activePenEl.vertices, { x: sx, y: sy }];
        setElements((prev) =>
          prev.map((el) =>
            el.id === activePenEl.id ? { ...el, vertices: nextVerts } : el
          )
        );
        setSelectedElementId(activePenEl.id);
        setSelectedVertexIdx(nextVerts.length - 1);
      } else {
        const newId = nextElId('poly');
        const newPoly: CustomShapeElement = {
          id: newId,
          kind: 'polygon',
          label: `Poligon ${elements.length + 1}`,
          vertices: [{ x: sx, y: sy }],
          closed: false,
          fill: 'none',
          stroke: 'inherit',
          strokeDash: 'solid',
        };
        setElements((prev) => [...prev, newPoly]);
        setPenDraftId(newId);
        setSelectedElementId(newId);
        setSelectedVertexIdx(0);
      }
      return;
    }

    if (tool === 'freehand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setRawPathOverride(null);
      setFreehandDraft([{ x: pt.x, y: pt.y }]);
      return;
    }

    // Clicked empty background in Edit mode -> clear vertex selection (keep or clear element)
    setSelectedVertexIdx(null);
    setSelectedElementId(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToNorm(e);

    if (studioDrag?.kind === 'vertex') {
      const sx = snapNorm(pt.x, snapGrid);
      const sy = snapNorm(pt.y, snapGrid);
      setElements((prev) =>
        prev.map((el) => {
          if (el.id !== studioDrag.elementId || !el.vertices) return el;
          return {
            ...el,
            vertices: el.vertices.map((v, i) =>
              i === studioDrag.vertexIdx ? { ...v, x: sx, y: sy } : v
            ),
          };
        })
      );
      return;
    }

    if (studioDrag?.kind === 'ellipse-handle') {
      const sx = snapNorm(pt.x, snapGrid);
      const sy = snapNorm(pt.y, snapGrid);
      setElements((prev) =>
        prev.map((el) => {
          if (el.id !== studioDrag.elementId || el.kind !== 'ellipse') return el;
          const cx = el.cx ?? 0;
          const cy = el.cy ?? 0;
          if (studioDrag.axis === 'e' || studioDrag.axis === 'w') {
            return {
              ...el,
              rx: Number(Math.max(0.04, Math.min(0.48, Math.abs(sx - cx))).toFixed(3)),
            };
          }
          return {
            ...el,
            ry: Number(Math.max(0.04, Math.min(0.48, Math.abs(sy - cy))).toFixed(3)),
          };
        })
      );
      return;
    }

    if (studioDrag?.kind === 'move-element') {
      const rawDx = pt.x - studioDrag.startNorm.x;
      const rawDy = pt.y - studioDrag.startNorm.y;
      const dx = snapGrid ? Math.round(rawDx * 20) / 20 : rawDx;
      const dy = snapGrid ? Math.round(rawDy * 20) / 20 : rawDy;
      const moved = translateCustomElement(studioDrag.initialElement, dx, dy);
      setElements((prev) =>
        prev.map((el) => (el.id === studioDrag.elementId ? moved : el))
      );
      return;
    }

    if (studioDrag?.kind === 'draw-shape') {
      const cur = { x: snapNorm(pt.x, snapGrid), y: snapNorm(pt.y, snapGrid) };
      setStudioDrag({ ...studioDrag, currentNorm: cur, shiftKey: e.shiftKey });
      return;
    }

    if (freehandDraft) {
      const last = freehandDraft[freehandDraft.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.015) {
        setFreehandDraft((prev) => (prev ? [...prev, { x: pt.x, y: pt.y }] : null));
      }
    }
  };

  const handleCanvasPointerUp = () => {
    if (studioDrag?.kind === 'draw-shape') {
      pushUndoSnapshot();
      const newEl = createElementFromDragBounds(
        studioDrag.shapeKind,
        studioDrag.startNorm,
        studioDrag.currentNorm,
        nextElId(studioDrag.shapeKind),
        studioDrag.shiftKey,
        STUDIO_ASPECT
      );
      setRawPathOverride(null);
      setElements((prev) => [...prev, newEl]);
      setSelectedElementId(newEl.id);
      setSelectedVertexIdx(null);
      setTool('edit');
    }
    if (studioDrag) {
      setStudioDrag(null);
    }

    if (freehandDraft) {
      if (freehandDraft.length >= 3) {
        pushUndoSnapshot();
        const simplified = simplifyFreehandPoints(freehandDraft, 0.028);
        const newEl: CustomShapeElement = {
          id: nextElId('free'),
          kind: 'polygon',
          label: `Kurva ${elements.length + 1}`,
          vertices: simplified,
          closed: true,
          fill: 'inherit',
          stroke: 'inherit',
          strokeDash: 'solid',
        };
        setElements((prev) => [...prev, newEl]);
        setSelectedElementId(newEl.id);
        setSelectedVertexIdx(null);
        setTool('edit');
      }
      setFreehandDraft(null);
    }
  };

  const handleImportSvgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = parseCustomSvgShape(await file.text());
      if (parsed.pathStrings.length === 0) {
        showToast('File SVG tidak memiliki elemen <path> yang dapat diedit');
        return;
      }
      pushUndoSnapshot();
      setElements([]);
      setSelectedElementId(null);
      setRawPathOverride(parsed.pathStrings.join(' '));
      setPathBoxW(parsed.width);
      setPathBoxH(parsed.height);
      if (name === 'Shape Baru') setName(file.name.replace(/\.svg$/i, ''));
      showToast(`Path SVG "${file.name}" dimuat`);
    } catch (err) {
      showToast(`Gagal memuat SVG: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCommitSave = (insertOnCanvas: boolean) => {
    const cleanName = name.trim() || 'Shape Kustom';
    const hasElements = elements.length > 0;
    const finalPathD = hasElements ? compositePathD : rawPathOverride?.trim() || '';

    if (!finalPathD) {
      showToast('Gambar minimal 1 bentuk atau garis pada kanvas terlebih dahulu');
      return;
    }

    const singlePoly =
      elements.length === 1 && elements[0].kind === 'polygon' ? elements[0] : null;
    const slug = editingRecord
      ? editingRecord.id
      : existingShapeIds.length > 0
        ? createUniqueCustomShapeId(cleanName, existingShapeIds)
        : `${createCustomShapeSlug(cleanName)}-${Date.now().toString(36).slice(-4)}`;
    const record: CustomShapeRecord = {
      id: slug,
      name: cleanName,
      scope: saveTarget === 'app' ? 'app' : 'project',
      defaultW: Math.max(48, Math.round(defaultW)),
      defaultH: Math.max(40, Math.round(defaultH)),
      fill,
      stroke,
      strokeWidth: 1.5,
      vertices: singlePoly?.vertices ? singlePoly.vertices.map((v) => ({ ...v })) : undefined,
      closed: singlePoly ? singlePoly.closed !== false : true,
      elements: hasElements ? cloneElements(elements) : undefined,
      pathD: finalPathD,
      pathBoxW: hasElements ? STUDIO_BOX_W : pathBoxW,
      pathBoxH: hasElements ? STUDIO_BOX_H : pathBoxH,
      ports: ports.map((p) => ({ ...p })),
      updatedAt: new Date().toISOString(),
    };

    onSaveCustomShape(record, saveTarget, insertOnCanvas);
    onClose();
  };

  const selectedVerts: CustomShapeVertex[] = selectedElement?.vertices ?? [];
  const selectedVertex =
    selectedVertexIdx !== null ? selectedVerts[selectedVertexIdx] ?? null : null;

  const scopeHint =
    saveTarget === 'project'
      ? 'Ikut tersimpan di file .ffd ini.'
      : saveTarget === 'app'
        ? 'Tersedia di seluruh project & dokumen baru.'
        : 'Tersimpan di project .ffd sekaligus global di aplikasi.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Shape Studio"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-[920px] flex-col overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        {/* Clean Minimal Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-control bg-primary-soft text-primary">
              <Shapes className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold leading-tight">
                {editingRecord ? `Edit Shape — ${editingRecord.name}` : 'Custom Shape Studio'}
              </div>
              <div className="text-[11px] text-muted">
                Pilih alat di kiri, lalu tahan &amp; tarik kursor di kanvas untuk menggambar kombinasi bentuk
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleStudioUndo}
              title="Undo (Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-app hover:text-ink disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleStudioRedo}
              title="Redo (Ctrl+Y)"
              className="flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-app hover:text-ink disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <div className="mx-1 h-4 w-px bg-border" />
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-primary-soft hover:text-ink"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 3-Zone Studio Body: Left Tool Rail | Center Spacious Canvas | Right Tabbed Inspector */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[54px_1fr_272px]">
          {/* ZONE 1: Left Vertical Tool Rail */}
          <aside className="flex flex-row items-center gap-1 overflow-x-auto border-b border-border bg-app/50 p-2 md:flex-col md:border-b-0 md:border-r md:py-3">
            <button
              type="button"
              title="Pilih & Edit Elemen (Esc)"
              aria-label="Pilih & Edit"
              onClick={() => {
                setTool('edit');
                setPenDraftId(null);
              }}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors ${
                tool === 'edit'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted hover:bg-panel hover:text-ink'
              }`}
            >
              <MousePointer2 className="h-4 w-4" />
            </button>

            <div className="h-5 w-px shrink-0 bg-border md:my-1 md:h-px md:w-6" />

            {/* Drag-to-draw Shape & Line Tools */}
            {DRAW_TOOL_META.map(({ id, label, icon: Icon, rotateIcon }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={`${label} — klik lalu tahan & tarik di kanvas`}
                  aria-label={label}
                  onClick={() => {
                    setTool(id);
                    setPenDraftId(null);
                    setSelectedVertexIdx(null);
                  }}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors ${
                    active
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-muted hover:bg-panel hover:text-ink'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${rotateIcon ? '-rotate-45' : ''}`} />
                </button>
              );
            })}

            <div className="h-5 w-px shrink-0 bg-border md:my-1 md:h-px md:w-6" />

            <button
              type="button"
              title="Pen Poligon — klik titik demi titik di kanvas"
              aria-label="Pen Poligon"
              onClick={() => setTool('pen')}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors ${
                tool === 'pen'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted hover:bg-panel hover:text-ink'
              }`}
            >
              <PenTool className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Gambar Bebas — tahan & coret kurva bebas"
              aria-label="Gambar Bebas"
              onClick={() => {
                setTool('freehand');
                setPenDraftId(null);
              }}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors ${
                tool === 'freehand'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted hover:bg-panel hover:text-ink'
              }`}
            >
              <Pencil className="h-4 w-4" />
            </button>

            <div className="h-5 w-px shrink-0 bg-border md:my-1 md:h-px md:w-6" />

            <button
              type="button"
              title={`Port Koneksi (${ports.length}) — klik tepi bentuk untuk tambah/hapus port`}
              aria-label="Port Koneksi"
              onClick={() => {
                setTool('ports');
                setPenDraftId(null);
              }}
              className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors ${
                tool === 'ports'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted hover:bg-panel hover:text-ink'
              }`}
            >
              <Target className="h-4 w-4" />
              <span
                className={`absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold ${
                  tool === 'ports'
                    ? 'bg-white text-primary'
                    : 'bg-primary-soft text-primary'
                }`}
              >
                {ports.length}
              </span>
            </button>
          </aside>

          {/* ZONE 2: Center Spacious Canvas Workspace */}
          <div className="flex min-h-0 flex-col bg-app/25 p-4">
            {/* Slim Top Status & Canvas Utility Bar */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-2.5 py-1 text-[11px]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    tool === 'edit' ? 'bg-emerald-500' : 'bg-primary animate-pulse'
                  }`}
                />
                <span className="font-medium text-ink">{TOOL_LABELS[tool]}</span>
                {isDrawShapeTool(tool) && (
                  <span className="text-muted">· Tarik di kanvas</span>
                )}
              </div>

              <div className="flex items-center gap-0.5 rounded-control border border-border bg-panel p-0.5">
                <button
                  type="button"
                  onClick={() => setSnapGrid((v) => !v)}
                  title={snapGrid ? 'Snap Grid: Aktif' : 'Snap Grid: Mati'}
                  className={`flex h-7 w-7 items-center justify-center rounded-[5px] ${
                    snapGrid
                      ? 'bg-primary-soft text-primary'
                      : 'text-muted hover:bg-app hover:text-ink'
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={elements.length === 0}
                  onClick={() => {
                    pushUndoSnapshot();
                    setElements((prev) => flipCustomElements(prev, 'x'));
                  }}
                  title="Flip Horizontal"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-app hover:text-ink disabled:opacity-30"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={elements.length === 0}
                  onClick={() => {
                    pushUndoSnapshot();
                    setElements((prev) => flipCustomElements(prev, 'y'));
                  }}
                  title="Flip Vertical"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-app hover:text-ink disabled:opacity-30"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={elements.length === 0}
                  onClick={() => {
                    pushUndoSnapshot();
                    setElements((prev) => normalizeCustomElementsToBounds(prev));
                  }}
                  title="Auto-Fit & Tengah"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-app hover:text-ink disabled:opacity-30"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <div className="mx-0.5 h-4 w-px bg-border" />
                <button
                  type="button"
                  onClick={() => svgFileInputRef.current?.click()}
                  title="Impor file .svg"
                  className="flex h-7 items-center gap-1 rounded-[5px] px-2 text-[11px] text-muted hover:bg-app hover:text-ink"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">SVG</span>
                </button>
                <button
                  type="button"
                  disabled={elements.length === 0 && !rawPathOverride}
                  onClick={() => {
                    pushUndoSnapshot();
                    setElements([]);
                    setSelectedElementId(null);
                    setSelectedVertexIdx(null);
                    setRawPathOverride(null);
                    setPenDraftId(null);
                  }}
                  title="Kosongkan Kanvas"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                >
                  <Eraser className="h-3.5 w-3.5" />
                </button>
              </div>
              <input
                ref={svgFileInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                onChange={(e) => void handleImportSvgFile(e)}
                className="hidden"
              />
            </div>

            {/* Airy Interactive SVG Drawing Surface */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card border border-border bg-white shadow-sm dark:bg-slate-950">
              <svg
                ref={svgRef}
                viewBox="-68 -58 136 116"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onContextMenu={(e) => e.preventDefault()}
                className={`block min-h-[300px] w-full flex-1 select-none ${
                  tool === 'edit' ? 'cursor-default' : 'cursor-crosshair'
                }`}
              >
                <defs>
                  <pattern
                    id="studio-grid"
                    width="6"
                    height="5"
                    patternUnits="userSpaceOnUse"
                    x="-60"
                    y="-50"
                  >
                    <circle cx="0.5" cy="0.5" r="0.42" fill="#CBD5E1" />
                  </pattern>
                </defs>
                <rect x="-68" y="-58" width="136" height="116" fill="url(#studio-grid)" />
                <rect
                  x={-STUDIO_BOX_W / 2}
                  y={-STUDIO_BOX_H / 2}
                  width={STUDIO_BOX_W}
                  height={STUDIO_BOX_H}
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth={0.5}
                  strokeDasharray="2 2"
                />
                <line x1="-60" y1="0" x2="60" y2="0" stroke="#F1F5F9" strokeWidth={0.5} />
                <line x1="0" y1="-50" x2="0" y2="50" stroke="#F1F5F9" strokeWidth={0.5} />

                {/* Imported SVG fallback */}
                {rawPathOverride && elements.length === 0 && (
                  <path
                    d={compositePathD}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {/* Composed Multi-Element Layers */}
                {elements.map((el) => {
                  const d = buildElementSvgPath(el, STUDIO_BOX_W, STUDIO_BOX_H);
                  if (!d) return null;
                  const isSel = el.id === selectedElementId;
                  const isClosed =
                    el.kind === 'ellipse' ? true : el.kind === 'line' ? false : el.closed !== false;
                  const elFill =
                    el.kind === 'line' || !isClosed || el.fill === 'none'
                      ? 'none'
                      : el.fill && el.fill !== 'inherit'
                        ? el.fill
                        : fill;
                  const elStroke =
                    el.stroke === 'none'
                      ? 'none'
                      : el.stroke && el.stroke !== 'inherit'
                        ? el.stroke
                        : stroke;
                  const dashArr =
                    el.strokeDash === 'dashed'
                      ? '4 2.5'
                      : el.strokeDash === 'dotted'
                        ? '1.5 2.5'
                        : undefined;

                  return (
                    <g key={el.id}>
                      <path
                        d={d}
                        fill={elFill === 'none' ? 'none' : 'transparent'}
                        stroke="transparent"
                        strokeWidth={el.kind === 'line' ? 8 : 5}
                        className={tool === 'edit' ? 'cursor-move' : 'pointer-events-none'}
                        onPointerDown={(e) => {
                          if (tool !== 'edit' || e.button !== 0) return;
                          e.stopPropagation();
                          pushUndoSnapshot();
                          setSelectedElementId(el.id);
                          setSelectedVertexIdx(null);
                          setStudioDrag({
                            kind: 'move-element',
                            elementId: el.id,
                            startNorm: clientToNorm(e),
                            initialElement: {
                              ...el,
                              vertices: el.vertices ? el.vertices.map((v) => ({ ...v })) : undefined,
                            },
                          });
                        }}
                      />
                      <path
                        d={d}
                        fill={elFill}
                        stroke={elStroke}
                        strokeWidth={el.strokeWidth ?? 1.75}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        strokeDasharray={dashArr}
                        className="pointer-events-none"
                      />
                      {isSel && tool === 'edit' && (
                        <path
                          d={d}
                          fill="none"
                          stroke="#0EA5E9"
                          strokeWidth={0.8}
                          strokeDasharray="2 2"
                          className="pointer-events-none opacity-85"
                        />
                      )}
                    </g>
                  );
                })}

                {/* Live Rubber-Band Drag-to-Draw Preview */}
                {draftShapePreview && (
                  <path
                    d={draftShapePreview.d}
                    fill={draftShapePreview.isLine ? 'none' : `${fill}AA`}
                    stroke="#0EA5E9"
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                )}

                {/* Live Freehand Preview */}
                {freehandDraft && freehandDraft.length > 1 && (
                  <polyline
                    points={freehandDraft
                      .map(
                        (p) =>
                          `${(p.x * STUDIO_BOX_W).toFixed(1)},${(p.y * STUDIO_BOX_H).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth={1.6}
                    strokeDasharray="2 1.5"
                    className="pointer-events-none"
                  />
                )}

                {/* Selected Ellipse Cardinal Resize Handles */}
                {tool === 'edit' && selectedElement?.kind === 'ellipse' && (() => {
                  const cx = (selectedElement.cx ?? 0) * STUDIO_BOX_W;
                  const cy = (selectedElement.cy ?? 0) * STUDIO_BOX_H;
                  const rx = (selectedElement.rx ?? 0.25) * STUDIO_BOX_W;
                  const ry = (selectedElement.ry ?? 0.25) * STUDIO_BOX_H;
                  const pts: Array<{ axis: 'n' | 's' | 'e' | 'w'; x: number; y: number }> = [
                    { axis: 'n', x: cx, y: cy - ry },
                    { axis: 's', x: cx, y: cy + ry },
                    { axis: 'e', x: cx + rx, y: cy },
                    { axis: 'w', x: cx - rx, y: cy },
                  ];
                  return pts.map((hp) => (
                    <circle
                      key={`ell-${hp.axis}`}
                      cx={hp.x}
                      cy={hp.y}
                      r={3.1}
                      fill="#FFFFFF"
                      stroke="#4F46E5"
                      strokeWidth={1.2}
                      className={
                        hp.axis === 'n' || hp.axis === 's'
                          ? 'cursor-ns-resize'
                          : 'cursor-ew-resize'
                      }
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        pushUndoSnapshot();
                        setStudioDrag({
                          kind: 'ellipse-handle',
                          elementId: selectedElement.id,
                          axis: hp.axis,
                        });
                      }}
                    />
                  ));
                })()}

                {/* Edge Midpoints on Selected Polygon/Line */}
                {tool === 'edit' &&
                  selectedElement &&
                  selectedElement.kind !== 'ellipse' &&
                  edgeMidpoints.map((m) => (
                    <circle
                      key={`mid-${m.insertAt}`}
                      cx={m.x * STUDIO_BOX_W}
                      cy={m.y * STUDIO_BOX_H}
                      r={2}
                      fill="#FFFFFF"
                      stroke="#0EA5E9"
                      strokeWidth={0.9}
                      className="cursor-pointer opacity-75 hover:opacity-100"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        pushUndoSnapshot();
                        const nextVerts = [...(selectedElement.vertices ?? [])];
                        nextVerts.splice(m.insertAt, 0, {
                          x: Number(m.x.toFixed(3)),
                          y: Number(m.y.toFixed(3)),
                        });
                        setElements((prev) =>
                          prev.map((el) =>
                            el.id === selectedElement.id ? { ...el, vertices: nextVerts } : el
                          )
                        );
                        setSelectedVertexIdx(m.insertAt);
                        setStudioDrag({
                          kind: 'vertex',
                          elementId: selectedElement.id,
                          vertexIdx: m.insertAt,
                        });
                      }}
                    />
                  ))}

                {/* Vertex Handles on Selected Polygon/Line */}
                {(tool === 'edit' || tool === 'pen') &&
                  selectedElement &&
                  selectedElement.kind !== 'ellipse' &&
                  selectedVerts.map((v, idx) => {
                    const isSel = selectedVertexIdx === idx;
                    const isCloseTarget =
                      tool === 'pen' &&
                      selectedElement.closed === false &&
                      idx === 0 &&
                      selectedVerts.length >= 3;
                    return (
                      <circle
                        key={`v-${idx}`}
                        cx={v.x * STUDIO_BOX_W}
                        cy={v.y * STUDIO_BOX_H}
                        r={isSel || isCloseTarget ? 3.7 : 2.9}
                        fill={
                          isCloseTarget
                            ? '#10B981'
                            : v.smooth
                              ? '#8B5CF6'
                              : isSel
                                ? '#4F46E5'
                                : '#FFFFFF'
                        }
                        stroke={isSel ? '#FFFFFF' : '#4F46E5'}
                        strokeWidth={1.1}
                        className="cursor-move"
                        onPointerDown={(e) => {
                          if (tool === 'pen') return;
                          e.stopPropagation();
                          if (e.button === 2) {
                            if (selectedVerts.length > 2) {
                              pushUndoSnapshot();
                              setElements((prev) =>
                                prev.map((el) =>
                                  el.id === selectedElement.id
                                    ? {
                                        ...el,
                                        vertices: (el.vertices ?? []).filter(
                                          (_, i) => i !== idx
                                        ),
                                      }
                                    : el
                                )
                              );
                              setSelectedVertexIdx(null);
                            }
                            return;
                          }
                          pushUndoSnapshot();
                          setSelectedVertexIdx(idx);
                          setStudioDrag({
                            kind: 'vertex',
                            elementId: selectedElement.id,
                            vertexIdx: idx,
                          });
                        }}
                      />
                    );
                  })}

                {/* Ports */}
                {ports.map((p) => (
                  <circle
                    key={p.id}
                    cx={(p.nx - 0.5) * STUDIO_BOX_W}
                    cy={(p.ny - 0.5) * STUDIO_BOX_H}
                    r={tool === 'ports' ? 3.5 : 2.1}
                    fill="#0EA5E9"
                    stroke="#FFFFFF"
                    strokeWidth={1}
                    className={
                      tool === 'ports' ? 'cursor-pointer' : 'pointer-events-none opacity-70'
                    }
                  />
                ))}
              </svg>

              {/* Slim Contextual Bottom Hint / Vertex Bar */}
              <div className="flex min-h-[34px] items-center justify-between gap-2 border-t border-border bg-app/70 px-3 py-1.5 text-[11px] text-muted">
                {tool === 'edit' &&
                selectedVertex !== null &&
                selectedVertexIdx !== null &&
                selectedElement ? (
                  <div className="flex w-full items-center gap-2">
                    <span className="font-medium text-primary">
                      Titik #{selectedVertexIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot();
                        setElements((prev) =>
                          prev.map((el) =>
                            el.id === selectedElement.id
                              ? {
                                  ...el,
                                  vertices: (el.vertices ?? []).map((v, i) =>
                                    i === selectedVertexIdx
                                      ? { ...v, smooth: !v.smooth }
                                      : v
                                  ),
                                }
                              : el
                          )
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        selectedVertex.smooth
                          ? 'border-primary bg-primary text-white'
                          : 'border-border bg-panel text-ink hover:bg-primary-soft'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      {selectedVertex.smooth ? 'Lengkung' : 'Tajam'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedVerts.length <= 2}
                      onClick={() => {
                        pushUndoSnapshot();
                        setElements((prev) =>
                          prev.map((el) =>
                            el.id === selectedElement.id
                              ? {
                                  ...el,
                                  vertices: (el.vertices ?? []).filter(
                                    (_, i) => i !== selectedVertexIdx
                                  ),
                                }
                              : el
                          )
                        );
                        setSelectedVertexIdx(null);
                      }}
                      className="ml-auto rounded px-2 py-0.5 text-[11px] text-danger hover:bg-danger/10 disabled:opacity-35"
                    >
                      Hapus titik
                    </button>
                  </div>
                ) : (
                  <span className="truncate">
                    {isDrawShapeTool(tool) &&
                      `Tahan & geser kursor di kanvas untuk menggambar ${TOOL_LABELS[tool]} · Shift = simetris · Esc = batal`}
                    {tool === 'edit' &&
                      'Klik & geser elemen · Tarik sudut/radius · Klik titik biru untuk tambah sudut · Del hapus'}
                    {tool === 'pen' &&
                      'Klik kanvas untuk gambar poligon · Klik titik hijau untuk menutup bentuk'}
                    {tool === 'freehand' &&
                      'Tahan & coret di kanvas untuk menggambar kurva bebas'}
                    {tool === 'ports' &&
                      'Klik tepi bentuk untuk menambah atau menghapus port koneksi'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ZONE 3: Clean 2-Tab Right Inspector */}
          <aside className="flex min-h-0 flex-col border-t border-border bg-panel md:border-l md:border-t-0">
            {/* Segmented Tab Switcher */}
            <div className="border-b border-border p-3 pb-2.5">
              <div className="grid grid-cols-2 rounded-control bg-app p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRightTab('properties')}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-[5px] font-medium transition-colors ${
                    rightTab === 'properties'
                      ? 'bg-panel text-primary shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5" />
                  Properti
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('layers')}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-[5px] font-medium transition-colors ${
                    rightTab === 'layers'
                      ? 'bg-panel text-primary shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Lapisan ({elements.length})
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
              {rightTab === 'properties' ? (
                <div className="space-y-4">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-muted">Nama Shape</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Mis. Gateway Khusus"
                      className="h-8 w-full rounded-control border border-border bg-app px-2.5 text-xs focus:border-primary focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted">Fill Utama</span>
                      <div className="flex h-8 items-center gap-1.5 rounded-control border border-border bg-app px-2">
                        <input
                          type="color"
                          value={fill}
                          onChange={(e) => setFill(e.target.value)}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] uppercase text-muted">
                          {fill}
                        </span>
                      </div>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted">Garis Utama</span>
                      <div className="flex h-8 items-center gap-1.5 rounded-control border border-border bg-app px-2">
                        <input
                          type="color"
                          value={stroke}
                          onChange={(e) => setStroke(e.target.value)}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] uppercase text-muted">
                          {stroke}
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted">Lebar (px)</span>
                      <BufferedNumberInput
                        min={48}
                        max={480}
                        value={defaultW}
                        onChange={setDefaultW}
                        className="h-8 w-full rounded-control border border-border bg-app px-2.5 font-mono text-xs"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted">Tinggi (px)</span>
                      <BufferedNumberInput
                        min={40}
                        max={480}
                        value={defaultH}
                        onChange={setDefaultH}
                        className="h-8 w-full rounded-control border border-border bg-app px-2.5 font-mono text-xs"
                      />
                    </label>
                  </div>

                  {/* Contextual Selected Element Card */}
                  {selectedElement && (
                    <div className="space-y-2.5 rounded-card border border-primary/25 bg-primary-soft/20 p-2.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold text-primary">
                          Elemen: {selectedElement.label || selectedElement.kind}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {selectedElement.kind === 'polygon' &&
                            (selectedElement.vertices?.length ?? 0) >= 3 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedElement({
                                    closed: selectedElement.closed === false,
                                    fill:
                                      selectedElement.closed === false ? 'inherit' : 'none',
                                  })
                                }
                                title={
                                  selectedElement.closed !== false
                                    ? 'Bentuk Tertutup'
                                    : 'Garis Terbuka'
                                }
                                className="rounded p-1 text-muted hover:bg-panel hover:text-ink"
                              >
                                {selectedElement.closed !== false ? (
                                  <Lock className="h-3 w-3" />
                                ) : (
                                  <Unlock className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => duplicateElement(selectedElement)}
                            title="Duplikat elemen"
                            className="rounded p-1 text-muted hover:bg-panel hover:text-ink"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteElement(selectedElement.id)}
                            title="Hapus elemen"
                            className="rounded p-1 text-danger hover:bg-danger/10"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {selectedElement.kind !== 'line' && (
                        <div className="space-y-1">
                          <span className="text-[10px] text-muted">Fill Elemen</span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { id: 'inherit', label: 'Utama' },
                                { id: 'none', label: 'Kosong' },
                                { id: 'custom', label: 'Khusus' },
                              ] as const
                            ).map((opt) => {
                              const curr =
                                !selectedElement.fill || selectedElement.fill === 'inherit'
                                  ? 'inherit'
                                  : selectedElement.fill === 'none'
                                    ? 'none'
                                    : 'custom';
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    updateSelectedElement({
                                      fill: opt.id === 'custom' ? fill : opt.id,
                                    })
                                  }
                                  className={`h-6 rounded border text-[10px] font-medium ${
                                    curr === opt.id
                                      ? 'border-primary bg-panel text-primary shadow-sm'
                                      : 'border-border bg-app/70 text-muted hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          {selectedElement.fill &&
                            selectedElement.fill !== 'inherit' &&
                            selectedElement.fill !== 'none' && (
                              <input
                                type="color"
                                value={selectedElement.fill}
                                onChange={(e) =>
                                  updateSelectedElement({ fill: e.target.value }, false)
                                }
                                className="mt-1 h-6 w-full cursor-pointer rounded border border-border bg-panel p-0.5"
                              />
                            )}
                        </div>
                      )}

                      <div className="space-y-1">
                        <span className="text-[10px] text-muted">Pola Garis</span>
                        <div className="grid grid-cols-3 gap-1">
                          {(['solid', 'dashed', 'dotted'] as const).map((dash) => (
                            <button
                              key={dash}
                              type="button"
                              onClick={() => updateSelectedElement({ strokeDash: dash })}
                              className={`h-6 rounded border text-[10px] font-medium ${
                                (selectedElement.strokeDash ?? 'solid') === dash
                                  ? 'border-primary bg-panel text-primary shadow-sm'
                                  : 'border-border bg-app/70 text-muted hover:text-ink'
                              }`}
                            >
                              {dash === 'dashed'
                                ? 'Dash'
                                : dash === 'dotted'
                                  ? 'Dot'
                                  : 'Solid'}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Storage Scope Selector */}
                  <div className="space-y-1.5 border-t border-border pt-3">
                    <span className="text-[11px] font-medium text-muted">Simpan di</span>
                    <div className="grid grid-cols-3 rounded-control border border-border bg-app p-0.5">
                      {(
                        [
                          { id: 'project', label: 'Project' },
                          { id: 'app', label: 'Aplikasi' },
                          { id: 'both', label: 'Keduanya' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSaveTarget(opt.id)}
                          className={`h-7 rounded-[5px] text-[11px] font-medium transition-colors ${
                            saveTarget === opt.id
                              ? 'bg-panel text-primary shadow-sm'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] leading-relaxed text-muted">{scopeHint}</p>
                  </div>
                </div>
              ) : (
                /* LAYERS TAB */
                <div className="space-y-3">
                  {elements.length === 0 ? (
                    <div className="rounded-card border border-dashed border-border p-4 text-center text-[11px] text-muted">
                      Kanvas kosong. Pilih alat bentuk di kiri lalu tahan &amp; tarik pada kanvas.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {elements.map((el, idx) => {
                        const isSel = el.id === selectedElementId;
                        return (
                          <div
                            key={el.id}
                            onClick={() => {
                              setSelectedElementId(el.id);
                              setSelectedVertexIdx(null);
                              setTool('edit');
                            }}
                            className={`flex cursor-pointer items-center gap-1.5 rounded-control border px-2 py-1.5 text-[11px] transition-colors ${
                              isSel
                                ? 'border-primary bg-primary-soft text-primary'
                                : 'border-border bg-app/50 text-ink hover:border-primary/50'
                            }`}
                          >
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {idx + 1}. {el.label || el.kind}
                            </span>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                reorderElement(idx, -1);
                              }}
                              title="Geser ke belakang"
                              className="rounded p-0.5 hover:bg-panel disabled:opacity-25"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === elements.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                reorderElement(idx, 1);
                              }}
                              title="Geser ke depan"
                              className="rounded p-0.5 hover:bg-panel disabled:opacity-25"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                duplicateElement(el);
                              }}
                              title="Duplikat"
                              className="rounded p-0.5 hover:bg-panel"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteElement(el.id);
                              }}
                              title="Hapus"
                              className="rounded p-0.5 text-danger hover:bg-danger/10"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Collapsible Advanced SVG Path */}
                  <div className="rounded-control border border-border">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedPath((v) => !v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-muted hover:text-ink"
                    >
                      <span>SVG Path (Lanjut)</span>
                      {showAdvancedPath ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {showAdvancedPath && (
                      <div className="border-t border-border p-2">
                        <textarea
                          rows={4}
                          value={rawPathOverride ?? compositePathD}
                          onChange={(e) => {
                            setElements([]);
                            setSelectedElementId(null);
                            setRawPathOverride(e.target.value);
                            setPathBoxW(STUDIO_BOX_W);
                            setPathBoxH(STUDIO_BOX_H);
                          }}
                          className="w-full rounded border border-border bg-app p-1.5 font-mono text-[10px] focus:border-primary focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Clean Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border bg-app/50 px-5 py-3">
          <div>
            {editingRecord && onDeleteCustomShape && (
              <button
                type="button"
                onClick={() => {
                  onDeleteCustomShape(editingRecord.id, editingScope);
                  onClose();
                }}
                className="flex h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-danger hover:bg-danger/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Shape
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-control px-3 text-xs text-muted hover:bg-primary-soft hover:text-ink"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => handleCommitSave(false)}
              className="flex h-8 items-center gap-1.5 rounded-control border border-border bg-panel px-3 text-xs font-medium hover:border-primary hover:text-primary"
            >
              <Save className="h-3.5 w-3.5" />
              {editingRecord ? 'Simpan' : 'Simpan ke Library'}
            </button>
            <button
              type="button"
              onClick={() => handleCommitSave(true)}
              className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Simpan &amp; Pakai
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
