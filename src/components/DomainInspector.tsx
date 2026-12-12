import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ContainerNode, ShapeNode } from '@/core/model/types';
import {
  createUpdateContainerCommand,
  createUpdateErdEntityCommand,
  createUpdateUmlClassCommand,
} from '@/core/commands/domainCommands';
import {
  createUpdateSwimlaneCommand,
  getSwimlaneData,
  SWIMLANE_TINTS,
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

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  const tmp = copy[index];
  copy[index] = copy[target];
  copy[target] = tmp;
  return copy;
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

      <div className="space-y-1.5 border-t border-border pt-2">
        <span className="font-semibold text-muted">Kolom ({data.columns.length})</span>
        {data.columns.map((col, idx) => (
          <div key={col.id} className="space-y-1 rounded border border-border p-1.5">
            <div className="flex items-center gap-1">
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
        ))}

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
        <div className="space-y-2 border-t border-border pt-2">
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
          {swimlane.lanes.map((lane, idx) => (
            <div key={lane.id} className="flex items-center gap-1">
              <input
                type="text"
                value={lane.title}
                onChange={(e) => {
                  const lanes = [...swimlane.lanes];
                  lanes[idx] = { ...lanes[idx], title: e.target.value };
                  dispatch(createUpdateSwimlaneCommand(container.id, { ...swimlane, lanes }));
                }}
                className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 text-[11px]"
              />
              <input
                type="number"
                min={64}
                step={10}
                value={lane.size}
                onChange={(e) => {
                  const lanes = [...swimlane.lanes];
                  lanes[idx] = { ...lanes[idx], size: Math.max(64, Number(e.target.value) || 120) };
                  dispatch(createUpdateSwimlaneCommand(container.id, { ...swimlane, lanes }));
                }}
                className="h-6 w-14 rounded border border-border bg-app px-1 font-mono text-[11px]"
              />
              {swimlane.lanes.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    dispatch(
                      createUpdateSwimlaneCommand(container.id, {
                        ...swimlane,
                        lanes: swimlane.lanes.filter((_, i) => i !== idx),
                      })
                    )
                  }
                  className="rounded p-0.5 text-danger hover:bg-primary-soft"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              dispatch(
                createUpdateSwimlaneCommand(container.id, {
                  ...swimlane,
                  lanes: [
                    ...swimlane.lanes,
                    {
                      id: `lane-${Date.now().toString(36)}`,
                      title: `Lane ${swimlane.lanes.length + 1}`,
                      size: 120,
                      tint: SWIMLANE_TINTS[swimlane.lanes.length % SWIMLANE_TINTS.length],
                    },
                  ],
                })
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
          <input
            type="number"
            value={Math.round(container.w)}
            onChange={(e) =>
              dispatch(
                createUpdateContainerCommand(container.id, {
                  w: Number(e.target.value) || container.w,
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">H</span>
          <input
            type="number"
            value={Math.round(container.h)}
            onChange={(e) =>
              dispatch(
                createUpdateContainerCommand(container.id, {
                  h: Number(e.target.value) || container.h,
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
      </div>
    </div>
  );
};
