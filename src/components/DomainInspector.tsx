import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ContainerNode, ShapeNode } from '@/core/model/types';
import { BufferedNumberInput } from '@/components/BufferedNumberInput';
import {
  createUpdateContainerCommand,
  createUpdateErdEntityCommand,
  createUpdateUmlClassCommand,
} from '@/core/commands/domainCommands';
import {
  createDeleteSwimlaneLaneCommand,
  createInsertSwimlaneLaneCommand,
  createReorderSwimlaneLanesCommand,
  createUpdateSwimlaneCommand,
  getSwimlaneData,
} from '@/engine/domains/swimlane';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import {
  COMMON_UML_TYPES,
  formatUmlMember,
  parseUmlMemberSyntax,
  type UmlClassData,
  type UmlMember,
  type UmlStereotype,
} from '@/engine/domains/umlClass';
import {
  COMMON_SQL_TYPES,
  type ErdColumn,
  type ErdEntityData,
} from '@/engine/domains/erd';

export function reorderItems<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  return reorderItems(list, index, index + delta);
}

export const UmlClassInspector: React.FC<{
  shape: ShapeNode;
  data: UmlClassData;
}> = ({ shape, data }) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const [newAttrText, setNewAttrText] = useState('');
  const [newMethodText, setNewMethodText] = useState('');

  const commit = (next: UmlClassData) => {
    dispatch(createUpdateUmlClassCommand(shape.id, next));
  };

  const updateMemberRow = (
    section: 'attributes' | 'methods',
    idx: number,
    raw: string
  ) => {
    const isMethod = section === 'methods';
    const current = data[section][idx];
    const parsed = parseUmlMemberSyntax(raw, current.id, isMethod);
    const list = [...data[section]];
    list[idx] = parsed;
    commit({ ...data, [section]: list });
  };

  const addMember = (section: 'attributes' | 'methods') => {
    const isMethod = section === 'methods';
    const raw = isMethod ? newMethodText : newAttrText;
    const member: UmlMember = parseUmlMemberSyntax(
      raw || (isMethod ? '+ execute(): void' : '- field: string'),
      `${section[0]}-${Date.now().toString(36)}`,
      isMethod
    );
    commit({ ...data, [section]: [...data[section], member] });
    if (isMethod) setNewMethodText('');
    else setNewAttrText('');
  };

  return (
    <div className="space-y-3 text-xs">
      <datalist id="uml-type-suggestions">
        {COMMON_UML_TYPES.map((tp) => (
          <option key={tp} value={tp} />
        ))}
      </datalist>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">Stereotype</span>
          <select
            value={data.stereotype}
            onChange={(e) =>
              commit({ ...data, stereotype: e.target.value as UmlStereotype })
            }
            className="h-7 w-full rounded-control border border-border bg-app px-1.5"
          >
            <option value="class">class</option>
            <option value="interface">«interface»</option>
            <option value="abstract">«abstract»</option>
            <option value="enum">«enum»</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">Nama Kelas</span>
          <input
            type="text"
            value={data.className}
            onChange={(e) => commit({ ...data, className: e.target.value })}
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-medium"
          />
        </label>
      </div>

      {/* Attributes Compartment */}
      <div className="space-y-1.5 border-t border-border pt-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-muted">Atribut ({data.attributes.length})</span>
          <button
            type="button"
            onClick={() => commit({ ...data, showAttributes: !data.showAttributes })}
            className="rounded p-1 hover:bg-primary-soft"
            title="Toggle attributes compartment"
          >
            {data.showAttributes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-muted" />}
          </button>
        </div>

        {data.showAttributes && (
          <div className="space-y-1">
            {data.attributes.map((attr, idx) => (
              <div key={attr.id} className="flex items-center gap-1">
                <input
                  type="text"
                  defaultValue={formatUmlMember(attr, false)}
                  onBlur={(e) => updateMemberRow('attributes', idx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      updateMemberRow('attributes', idx, e.currentTarget.value);
                      addMember('attributes');
                    }
                  }}
                  className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    commit({ ...data, attributes: moveItem(data.attributes, idx, -1) })
                  }
                  className="rounded p-0.5 hover:bg-primary-soft"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit({ ...data, attributes: moveItem(data.attributes, idx, 1) })
                  }
                  className="rounded p-0.5 hover:bg-primary-soft"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit({
                      ...data,
                      attributes: data.attributes.filter((_, i) => i !== idx),
                    })
                  }
                  className="rounded p-0.5 text-danger hover:bg-primary-soft"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-1 pt-0.5">
              <input
                type="text"
                list="uml-type-suggestions"
                value={newAttrText}
                onChange={(e) => setNewAttrText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addMember('attributes');
                }}
                placeholder="+ nama: string (Enter)"
                className="h-6 min-w-0 flex-1 rounded border border-dashed border-border bg-app px-1.5 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => addMember('attributes')}
                className="flex h-6 w-6 items-center justify-center rounded bg-primary-soft text-primary"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Methods Compartment */}
      <div className="space-y-1.5 border-t border-border pt-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-muted">Metode ({data.methods.length})</span>
          <button
            type="button"
            onClick={() => commit({ ...data, showMethods: !data.showMethods })}
            className="rounded p-1 hover:bg-primary-soft"
            title="Toggle methods compartment"
          >
            {data.showMethods ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-muted" />}
          </button>
        </div>

        {data.showMethods && (
          <div className="space-y-1">
            {data.methods.map((m, idx) => (
              <div key={m.id} className="flex items-center gap-1">
                <input
                  type="text"
                  defaultValue={formatUmlMember(m, true)}
                  onBlur={(e) => updateMemberRow('methods', idx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      updateMemberRow('methods', idx, e.currentTarget.value);
                      addMember('methods');
                    }
                  }}
                  className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    commit({ ...data, methods: moveItem(data.methods, idx, -1) })
                  }
                  className="rounded p-0.5 hover:bg-primary-soft"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit({ ...data, methods: moveItem(data.methods, idx, 1) })
                  }
                  className="rounded p-0.5 hover:bg-primary-soft"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit({
                      ...data,
                      methods: data.methods.filter((_, i) => i !== idx),
                    })
                  }
                  className="rounded p-0.5 text-danger hover:bg-primary-soft"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-1 pt-0.5">
              <input
                type="text"
                value={newMethodText}
                onChange={(e) => setNewMethodText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addMember('methods');
                }}
                placeholder="+ save(): boolean (Enter)"
                className="h-6 min-w-0 flex-1 rounded border border-dashed border-border bg-app px-1.5 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => addMember('methods')}
                className="flex h-6 w-6 items-center justify-center rounded bg-primary-soft text-primary"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const ErdEntityInspector: React.FC<{
  shape: ShapeNode;
  data: ErdEntityData;
}> = ({ shape, data }) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState('VARCHAR(255)');
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const commit = (next: ErdEntityData) => {
    dispatch(createUpdateErdEntityCommand(shape.id, next));
  };

  const updateCol = (idx: number, patch: Partial<ErdColumn>) => {
    const cols = [...data.columns];
    cols[idx] = { ...cols[idx], ...patch };
    commit({ ...data, columns: cols });
  };

  const addColumn = () => {
    const col: ErdColumn = {
      id: `col-${Date.now().toString(36)}`,
      name: newColName.trim() || `column_${data.columns.length + 1}`,
      dataType: newColType.trim() || 'VARCHAR(255)',
    };
    commit({ ...data, columns: [...data.columns, col] });
    setNewColName('');
  };

  /**
   * Cross-OS pointer-based drag-and-drop reorder for ERD columns (Phase 19).
   * Works smoothly on Windows WebView2, Linux, macOS, and touch without blocking inputs.
   */
  const startColumnPointerDrag = (fromIdx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || data.columns.length < 2) return;
    e.preventDefault();
    setDraggingIdx(fromIdx);
    setDropTargetIdx(fromIdx);
    let latestTarget = fromIdx;

    const onMove = (ev: PointerEvent) => {
      const container = listRef.current;
      if (!container) return;
      const rows = Array.from(
        container.querySelectorAll<HTMLElement>('[data-erd-col-index]')
      );
      let nextIdx = latestTarget;
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        const idx = Number(row.dataset.erdColIndex);
        if (Number.isNaN(idx)) continue;
        if (ev.clientY <= rect.top + rect.height / 2) {
          nextIdx = idx;
          break;
        }
        nextIdx = idx;
      }
      latestTarget = nextIdx;
      setDropTargetIdx(nextIdx);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDraggingIdx(null);
      setDropTargetIdx(null);
      if (latestTarget !== fromIdx) {
        commit({
          ...data,
          columns: reorderItems(data.columns, fromIdx, latestTarget),
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="space-y-3 text-xs">
      <datalist id="sql-type-suggestions">
        {COMMON_SQL_TYPES.map((tp) => (
          <option key={tp} value={tp} />
        ))}
      </datalist>

      <label className="block space-y-1">
        <span className="text-muted">Nama Tabel (Entity)</span>
        <input
          type="text"
          value={data.tableName}
          onChange={(e) => commit({ ...data, tableName: e.target.value })}
          className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono font-semibold"
        />
      </label>

      <div ref={listRef} className="space-y-1.5 border-t border-border pt-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-muted">Kolom ({data.columns.length})</span>
          <span className="text-[10px] text-muted">Drag ikon ⋮⋮ untuk urutkan</span>
        </div>
        {data.columns.map((col, idx) => {
          const isDragged = draggingIdx === idx;
          const isDropAbove =
            draggingIdx !== null && dropTargetIdx === idx && draggingIdx > idx;
          const isDropBelow =
            draggingIdx !== null && dropTargetIdx === idx && draggingIdx < idx;

          return (
            <div
              key={col.id}
              data-erd-col-index={idx}
              className={`space-y-1 rounded border p-1.5 transition-all ${
                isDragged
                  ? 'border-primary bg-primary-soft/50 opacity-65 shadow-sm'
                  : 'border-border'
              } ${isDropAbove ? 'border-t-2 border-t-primary' : ''} ${
                isDropBelow ? 'border-b-2 border-b-primary' : ''
              }`}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onPointerDown={(e) => startColumnPointerDrag(idx, e)}
                  title="Tahan & geser untuk ubah urutan field"
                  aria-label={`Reorder column ${col.name}`}
                  className="flex h-5 w-4 shrink-0 cursor-grab items-center justify-center rounded text-muted hover:bg-primary-soft hover:text-primary active:cursor-grabbing"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateCol(idx, { isPk: !col.isPk })}
                  className={`rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                    col.isPk ? 'bg-warning/20 text-warning' : 'bg-app text-muted'
                  }`}
                >
                  PK
                </button>
                <button
                  type="button"
                  onClick={() => updateCol(idx, { isFk: !col.isFk })}
                  className={`rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                    col.isFk ? 'bg-accent/20 text-accent' : 'bg-app text-muted'
                  }`}
                >
                  FK
                </button>
                <input
                  type="text"
                  value={col.name}
                  onChange={(e) => updateCol(idx, { name: e.target.value })}
                  className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => commit({ ...data, columns: moveItem(data.columns, idx, -1) })}
                  title="Pindah ke atas"
                  className="rounded p-0.5 text-muted hover:bg-primary-soft hover:text-ink disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === data.columns.length - 1}
                  onClick={() => commit({ ...data, columns: moveItem(data.columns, idx, 1) })}
                  title="Pindah ke bawah"
                  className="rounded p-0.5 text-muted hover:bg-primary-soft hover:text-ink disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit({
                      ...data,
                      columns: data.columns.filter((_, i) => i !== idx),
                    })
                  }
                  className="rounded p-0.5 text-danger hover:bg-primary-soft"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <input
                type="text"
                list="sql-type-suggestions"
                value={col.dataType}
                onChange={(e) => updateCol(idx, { dataType: e.target.value })}
                className="h-6 w-full rounded border border-border bg-app px-1.5 font-mono text-[11px] text-muted"
              />
            </div>
          );
        })}

        <div className="flex items-center gap-1 pt-1">
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addColumn();
            }}
            placeholder="nama_kolom"
            className="h-6 min-w-0 flex-1 rounded border border-dashed border-border bg-app px-1.5 font-mono text-[11px]"
          />
          <input
            type="text"
            list="sql-type-suggestions"
            value={newColType}
            onChange={(e) => setNewColType(e.target.value)}
            className="h-6 w-20 rounded border border-dashed border-border bg-app px-1 font-mono text-[10px]"
          />
          <button
            type="button"
            onClick={addColumn}
            className="flex h-6 w-6 items-center justify-center rounded bg-primary-soft text-primary"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const ContainerInspector: React.FC<{ container: ContainerNode }> = ({
  container,
}) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const swimlane = getSwimlaneData(container);
  const [draggingLaneIdx, setDraggingLaneIdx] = useState<number | null>(null);
  const [dropLaneIdx, setDropLaneIdx] = useState<number | null>(null);
  const laneListRef = useRef<HTMLDivElement | null>(null);

  const startLanePointerDrag = (
    fromIdx: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 || !swimlane || swimlane.lanes.length < 2) return;
    e.preventDefault();
    setDraggingLaneIdx(fromIdx);
    setDropLaneIdx(fromIdx);
    let latestTarget = fromIdx;

    const onMove = (ev: PointerEvent) => {
      const listEl = laneListRef.current;
      if (!listEl) return;
      const rows = Array.from(
        listEl.querySelectorAll<HTMLElement>('[data-swimlane-idx]')
      );
      let nextIdx = latestTarget;
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        const idx = Number(row.dataset.swimlaneIdx);
        if (Number.isNaN(idx)) continue;
        if (ev.clientY <= rect.top + rect.height / 2) {
          nextIdx = idx;
          break;
        }
        nextIdx = idx;
      }
      latestTarget = nextIdx;
      setDropLaneIdx(nextIdx);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDraggingLaneIdx(null);
      setDropLaneIdx(null);
      if (latestTarget !== fromIdx) {
        dispatch(createReorderSwimlaneLanesCommand(container.id, fromIdx, latestTarget));
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-control bg-primary-soft px-2 py-1 font-mono text-[11px] font-semibold text-primary">
        Container · {container.containerType}
      </div>

      <label className="block space-y-1">
        <span className="text-muted">Judul / Label</span>
        <input
          type="text"
          value={container.title ?? ''}
          onChange={(e) =>
            dispatch(
              createUpdateContainerCommand(container.id, { title: e.target.value })
            )
          }
          className="h-7 w-full rounded-control border border-border bg-app px-2"
        />
      </label>

      {swimlane && (
        <div ref={laneListRef} className="space-y-2 border-t border-border pt-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted">
              Swimlane ({swimlane.lanes.length} lane)
            </span>
            <select
              value={swimlane.orientation}
              onChange={(e) =>
                dispatch(
                  createUpdateSwimlaneCommand(container.id, {
                    ...swimlane,
                    orientation: e.target.value as 'horizontal' | 'vertical',
                  })
                )
              }
              className="h-6 rounded border border-border bg-app px-1.5 text-[11px]"
            >
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertikal</option>
            </select>
          </div>
          <div className="text-[10px] text-muted">
            Drag ikon ⋮⋮ atau klik ↑/↓ untuk urutkan · Klik kanan di kanvas untuk tambah cepat
          </div>
          {swimlane.lanes.map((lane, idx) => {
            const isDragging = draggingLaneIdx === idx;
            const isDropTarget =
              dropLaneIdx === idx && draggingLaneIdx !== null && draggingLaneIdx !== idx;
            const isHoriz = swimlane.orientation === 'horizontal';
            return (
              <div
                key={lane.id}
                data-swimlane-idx={idx}
                className={`space-y-1 rounded-control border p-1 transition-all ${
                  isDragging
                    ? 'border-primary bg-primary-soft/50 opacity-75'
                    : isDropTarget
                      ? 'border-primary ring-1 ring-primary/50'
                      : 'border-border/70 bg-app/30'
                }`}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onPointerDown={(e) => startLanePointerDrag(idx, e)}
                    title="Drag untuk mengubah urutan lane"
                    aria-label="Drag to reorder lane"
                    className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-muted hover:bg-primary-soft hover:text-primary active:cursor-grabbing"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="text"
                    value={lane.title}
                    onChange={(e) => {
                      const lanes = [...swimlane.lanes];
                      lanes[idx] = { ...lanes[idx], title: e.target.value };
                      dispatch(
                        createUpdateSwimlaneCommand(container.id, { ...swimlane, lanes })
                      );
                    }}
                    className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 text-[11px]"
                  />
                  <BufferedNumberInput
                    min={isHoriz ? 64 : 80}
                    step={10}
                    value={lane.size}
                    onChange={(size) => {
                      const lanes = [...swimlane.lanes];
                      lanes[idx] = { ...lanes[idx], size };
                      dispatch(
                        createUpdateSwimlaneCommand(container.id, { ...swimlane, lanes })
                      );
                    }}
                    className="h-6 w-16 shrink-0 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 pl-5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createInsertSwimlaneLaneCommand(container.id, idx, 'before')
                        )
                      }
                      title={isHoriz ? 'Tambah lane di atas' : 'Tambah lane di kiri'}
                      className="rounded border border-border bg-panel px-1.5 py-0.5 text-[10px] text-muted hover:border-primary hover:text-primary"
                    >
                      + Sebelum
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createInsertSwimlaneLaneCommand(container.id, idx, 'after')
                        )
                      }
                      title={isHoriz ? 'Tambah lane di bawah' : 'Tambah lane di kanan'}
                      className="rounded border border-border bg-panel px-1.5 py-0.5 text-[10px] text-muted hover:border-primary hover:text-primary"
                    >
                      + Sesudah
                    </button>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        dispatch(
                          createReorderSwimlaneLanesCommand(container.id, idx, idx - 1)
                        )
                      }
                      title={isHoriz ? 'Geser ke atas' : 'Geser ke kiri'}
                      className="rounded p-0.5 hover:bg-primary-soft disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === swimlane.lanes.length - 1}
                      onClick={() =>
                        dispatch(
                          createReorderSwimlaneLanesCommand(container.id, idx, idx + 1)
                        )
                      }
                      title={isHoriz ? 'Geser ke bawah' : 'Geser ke kanan'}
                      className="rounded p-0.5 hover:bg-primary-soft disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    {swimlane.lanes.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          dispatch(createDeleteSwimlaneLaneCommand(container.id, idx))
                        }
                        title="Hapus lane"
                        className="rounded p-0.5 text-danger hover:bg-primary-soft"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() =>
              dispatch(
                createInsertSwimlaneLaneCommand(
                  container.id,
                  Math.max(0, swimlane.lanes.length - 1),
                  'after'
                )
              )
            }
            className="flex h-7 w-full items-center justify-center gap-1 rounded-control border border-dashed border-border hover:border-primary hover:bg-primary-soft"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Lane
          </button>
        </div>
      )}

      {container.containerType === 'uml-fragment' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-muted">Operator</span>
            <select
              value={String((container.data?.operator as string | undefined) ?? 'alt')}
              onChange={(e) =>
                dispatch(
                  createUpdateContainerCommand(container.id, {
                    title: e.target.value,
                    data: { operator: e.target.value },
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-1.5 font-mono"
            >
              <option value="alt">alt</option>
              <option value="opt">opt</option>
              <option value="loop">loop</option>
              <option value="par">par</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted">Guard</span>
            <input
              type="text"
              value={String((container.data?.guard as string | undefined) ?? '')}
              placeholder="[x > 0]"
              onChange={(e) =>
                dispatch(
                  createUpdateContainerCommand(container.id, {
                    data: { guard: e.target.value },
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
            />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">W</span>
          <BufferedNumberInput
            min={80}
            roundDisplay
            value={container.w}
            onChange={(w) =>
              dispatch(createUpdateContainerCommand(container.id, { w }))
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">H</span>
          <BufferedNumberInput
            min={60}
            roundDisplay
            value={container.h}
            onChange={(h) =>
              dispatch(createUpdateContainerCommand(container.id, { h }))
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
      </div>
    </div>
  );
};
