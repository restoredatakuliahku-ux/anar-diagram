import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RotateCcw, ShieldAlert } from 'lucide-react';
import { BufferedNumberInput } from '@/components/BufferedNumberInput';
import type { ConnectorNode, ShapeNode } from '@/core/model/types';
import {
  createUpdateConnectorCommand,
  getConnectorCenterLabel,
  upsertConnectorCenterLabel,
} from '@/core/commands/connectorCommands';
import {
  createApplyRelationPresetCommand,
  createUpdateSequenceMessageCommand,
} from '@/core/commands/domainCommands';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import {
  ARROW_MARKER_TYPES,
  isConnectorDangling,
} from '@/engine/connectors/connectorGeometry';
import {
  UML_RELATION_PRESETS,
  validateUmlRelation,
} from '@/engine/domains/umlClass';
import { ERD_RELATION_PRESETS } from '@/engine/domains/erd';
import {
  getSequenceMessageData,
  type SequenceMessageKind,
} from '@/engine/domains/umlSequence';

export interface ConnectorInspectorProps {
  connector: ConnectorNode;
  shapeMap: Map<string, ShapeNode>;
}

export const ConnectorInspector: React.FC<ConnectorInspectorProps> = ({
  connector,
  shapeMap,
}) => {
  const { t } = useTranslation();
  const dispatch = useDocumentStore((s) => s.dispatch);

  const isStandaloneLine = Boolean(
    (connector.data as Record<string, unknown> | undefined)?.isStandaloneLine
  );
  const dangling = isConnectorDangling(connector, shapeMap);
  const umlIssue = validateUmlRelation(connector, shapeMap);
  const seqData = getSequenceMessageData(connector);
  const firstLabel = getConnectorCenterLabel(connector.labels);
  const fromMult = connector.labels?.find((l) => l.t <= 0.25)?.text ?? '';
  const toMult = connector.labels?.find((l) => l.t >= 0.75)?.text ?? '';
  const strokeHex =
    connector.style.stroke?.startsWith('#') && connector.style.stroke.length === 7
      ? connector.style.stroke.toUpperCase()
      : '#64748B';

  const updateLabel = (text: string, tPos?: number) => {
    const nextLabels = upsertConnectorCenterLabel(connector.labels, text, tPos);
    dispatch(
      createUpdateConnectorCommand(connector.id, {
        labels: nextLabels,
      })
    );
  };

  return (
    <div className="space-y-3 text-xs">
      {isStandaloneLine && (
        <div className="rounded-control bg-primary-soft px-2 py-1 font-medium text-primary">
          Garis Bebas (Line) · Drag badan untuk geser, drag ujung untuk ubah
        </div>
      )}

      {umlIssue && (
        <div className="flex items-start gap-1.5 rounded-control border border-danger/40 bg-danger/10 px-2 py-1.5 text-danger">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{umlIssue.message}</span>
        </div>
      )}

      {dangling && (
        <div className="flex items-center gap-1.5 rounded-control border border-warning/40 bg-warning/10 px-2 py-1.5 text-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{t('connector.danglingWarning')}</span>
        </div>
      )}

      {seqData && (
        <div className="space-y-2 rounded-control border border-primary/30 bg-primary-soft/40 p-2">
          <div className="font-semibold text-primary">UML Sequence Message</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-muted">Jenis Pesan</span>
              <select
                value={seqData.messageKind}
                onChange={(e) =>
                  dispatch(
                    createUpdateSequenceMessageCommand(connector.id, {
                      messageKind: e.target.value as SequenceMessageKind,
                    })
                  )
                }
                className="h-7 w-full rounded-control border border-border bg-app px-1.5"
              >
                <option value="sync">Sync (Solid)</option>
                <option value="async">Async (Open)</option>
                <option value="return">Return (Dashed)</option>
                <option value="self">Self-Message</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted">Urutan Y</span>
              <BufferedNumberInput
                step={10}
                roundDisplay
                value={seqData.orderY}
                onChange={(orderY) =>
                  dispatch(
                    createUpdateSequenceMessageCommand(connector.id, { orderY })
                  )
                }
                className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {/* Domain Relation Presets (UML & ERD) */}
      <label className="block space-y-1">
        <span className="text-muted">Preset Relasi UML / ERD</span>
        <select
          value=""
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            const uml = UML_RELATION_PRESETS.find((p) => p.id === val);
            if (uml) {
              dispatch(
                createApplyRelationPresetCommand(connector.id, {
                  arrowStart: uml.arrowStart,
                  arrowEnd: uml.arrowEnd,
                  strokeDash: uml.strokeDash,
                  centerLabel: uml.defaultLabel !== undefined ? uml.defaultLabel : firstLabel?.text,
                  fromMultiplicity: fromMult || undefined,
                  toMultiplicity: toMult || undefined,
                })
              );
              return;
            }
            const erd = ERD_RELATION_PRESETS.find((p) => p.id === val);
            if (erd) {
              dispatch(
                createApplyRelationPresetCommand(connector.id, {
                  arrowStart: erd.arrowStart,
                  arrowEnd: erd.arrowEnd,
                  strokeDash: 'solid',
                })
              );
            }
          }}
          className="h-7 w-full rounded-control border border-border bg-app px-2"
        >
          <option value="">— Pilih Preset Relasi —</option>
          <optgroup label="UML Class / Use Case">
            {UML_RELATION_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="ERD Crow's Foot">
            {ERD_RELATION_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </optgroup>
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">Multiplisitas Awal</span>
          <input
            type="text"
            placeholder="1 / 0..*"
            value={fromMult}
            onChange={(e) =>
              dispatch(
                createApplyRelationPresetCommand(
                  connector.id,
                  {
                    arrowStart: connector.arrowStart,
                    arrowEnd: connector.arrowEnd,
                    fromMultiplicity: e.target.value,
                    centerLabel: firstLabel?.text ?? '',
                    toMultiplicity: toMult,
                  },
                  `mult-from-${connector.id}`
                )
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">Multiplisitas Akhir</span>
          <input
            type="text"
            placeholder="1..* / *"
            value={toMult}
            onChange={(e) =>
              dispatch(
                createApplyRelationPresetCommand(
                  connector.id,
                  {
                    arrowStart: connector.arrowStart,
                    arrowEnd: connector.arrowEnd,
                    fromMultiplicity: fromMult,
                    centerLabel: firstLabel?.text ?? '',
                    toMultiplicity: e.target.value,
                  },
                  `mult-to-${connector.id}`
                )
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-muted">{t('connector.routing')}</span>
        <select
          value={connector.routing}
          onChange={(e) =>
            dispatch(
              createUpdateConnectorCommand(connector.id, {
                routing: e.target.value as ConnectorNode['routing'],
              })
            )
          }
          className="h-7 w-full rounded-control border border-border bg-app px-2"
        >
          <option value="orthogonal">Orthogonal / Elbow</option>
          <option value="straight">Straight</option>
          <option value="curved">Curved (Bezier)</option>
          <option value="free">Free Waypoints</option>
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">{t('connector.arrowStart')}</span>
          <select
            value={connector.arrowStart}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  arrowStart: e.target.value,
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-1.5"
          >
            {ARROW_MARKER_TYPES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-muted">{t('connector.arrowEnd')}</span>
          <select
            value={connector.arrowEnd}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  arrowEnd: e.target.value,
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-1.5"
          >
            {ARROW_MARKER_TYPES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="space-y-2 rounded-control border border-border/80 bg-app/35 p-2">
        <div className="font-semibold text-muted">Gaya Garis</div>

        <div className="flex items-center gap-1.5">
          <input
            type="color"
            aria-label={t('connector.strokeColor')}
            value={strokeHex}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: { stroke: e.target.value.toUpperCase() },
                })
              )
            }
            className="h-7 w-9 shrink-0 cursor-pointer rounded-control border border-border bg-app p-0.5"
          />
          <input
            type="text"
            aria-label="Hex Warna Garis"
            defaultValue={strokeHex}
            key={strokeHex}
            onBlur={(e) => {
              const raw = e.target.value.trim();
              const hex = raw.startsWith('#') ? raw : `#${raw}`;
              if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
                dispatch(
                  createUpdateConnectorCommand(connector.id, {
                    style: { stroke: hex.toUpperCase() },
                  })
                );
              }
            }}
            className="h-7 min-w-0 flex-1 rounded-control border border-border bg-app px-2 font-mono text-[11px] uppercase"
          />
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
          <div className="flex items-center gap-1">
            {[1, 1.5, 2, 3, 4, 6].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() =>
                  dispatch(
                    createUpdateConnectorCommand(connector.id, {
                      style: { strokeWidth: w },
                    })
                  )
                }
                className={`h-6 flex-1 rounded border font-mono text-[10px] ${
                  (connector.style.strokeWidth ?? 1.5) === w
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-panel text-muted hover:text-ink'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          <BufferedNumberInput
            min={0.5}
            max={12}
            step={0.5}
            value={connector.style.strokeWidth ?? 1.5}
            onChange={(strokeWidth) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: { strokeWidth },
                })
              )
            }
            className="h-6 w-12 rounded-control border border-border bg-app px-1.5 font-mono text-[11px]"
          />
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(['solid', 'dashed', 'dotted'] as const).map((dash) => (
            <button
              key={dash}
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateConnectorCommand(connector.id, {
                    style: { strokeDash: dash },
                  })
                )
              }
              className={`h-6 rounded-control border text-[11px] ${
                (connector.style.strokeDash ?? 'solid') === dash
                  ? 'border-primary bg-primary-soft font-medium text-primary'
                  : 'border-border bg-panel text-muted hover:text-ink'
              }`}
            >
              {dash === 'dashed' ? 'Dash' : dash === 'dotted' ? 'Dot' : 'Solid'}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="flex justify-between text-muted">
            <span>Opacity</span>
            <span className="font-mono">
              {Math.round((connector.style.opacity ?? 1) * 100)}%
            </span>
          </span>
          <input
            type="range"
            min={10}
            max={100}
            value={Math.round((connector.style.opacity ?? 1) * 100)}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: { opacity: Number(e.target.value) / 100 },
                })
              )
            }
            className="w-full accent-primary"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-muted">{t('connector.jumpStyle')}</span>
        <select
          value={connector.jumpStyle ?? 'arc'}
          onChange={(e) =>
            dispatch(
              createUpdateConnectorCommand(connector.id, {
                jumpStyle: e.target.value as 'none' | 'arc' | 'gap',
              })
            )
          }
          className="h-7 w-full rounded-control border border-border bg-app px-1.5"
        >
          <option value="arc">Arc (Bridge)</option>
          <option value="gap">Gap</option>
          <option value="none">None</option>
        </select>
      </label>

      <div className="space-y-1.5 border-t border-border pt-2">
        <label className="block space-y-1">
          <span className="flex items-center justify-between text-muted">
            <span>{t('connector.label')}</span>
            <span className="text-[10px]">Shift+Enter baris baru</span>
          </span>
          <textarea
            rows={2}
            value={firstLabel?.text ?? ''}
            placeholder="Ya / Tidak / Baris 1&#10;Baris 2"
            onChange={(e) => updateLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className="w-full resize-y rounded-control border border-border bg-app px-2 py-1 text-xs leading-snug"
          />
        </label>
        {firstLabel && (
          <label className="block space-y-1">
            <span className="flex justify-between text-muted">
              <span>{t('connector.labelPosition')}</span>
              <span className="font-mono">{Math.round(firstLabel.t * 100)}%</span>
            </span>
            <input
              type="range"
              min={26}
              max={74}
              value={Math.round(firstLabel.t * 100)}
              onChange={(e) => updateLabel(firstLabel.text, Number(e.target.value) / 100)}
              className="w-full accent-primary"
            />
          </label>
        )}
      </div>

      {connector.waypoints.length > 0 && (
        <button
          type="button"
          onClick={() =>
            dispatch(createUpdateConnectorCommand(connector.id, { waypoints: [] }))
          }
          className="flex h-7 w-full items-center justify-center gap-1.5 rounded-control border border-border hover:bg-primary-soft"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t('connector.resetWaypoints')} ({connector.waypoints.length})
        </button>
      )}
    </div>
  );
};
