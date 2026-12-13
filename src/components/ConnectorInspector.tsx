import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RotateCcw, ShieldAlert } from 'lucide-react';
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

  const dangling = isConnectorDangling(connector, shapeMap);
  const umlIssue = validateUmlRelation(connector, shapeMap);
  const seqData = getSequenceMessageData(connector);
  const firstLabel = getConnectorCenterLabel(connector.labels);
  const fromMult = connector.labels?.find((l) => l.t <= 0.25)?.text ?? '';
  const toMult = connector.labels?.find((l) => l.t >= 0.75)?.text ?? '';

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
              <input
                type="number"
                step={10}
                value={Math.round(seqData.orderY)}
                onChange={(e) =>
                  dispatch(
                    createUpdateSequenceMessageCommand(connector.id, {
                      orderY: Number(e.target.value) || seqData.orderY,
                    })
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

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">{t('connector.lineStyle')}</span>
          <select
            value={connector.style.strokeDash ?? 'solid'}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: {
                    strokeDash: e.target.value as 'solid' | 'dashed' | 'dotted',
                  },
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-1.5"
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="dotted">Dotted</option>
          </select>
        </label>

        <label className="space-y-1">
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
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-muted">{t('connector.strokeColor')}</span>
          <input
            type="color"
            value={connector.style.stroke ?? '#64748B'}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: { stroke: e.target.value },
                })
              )
            }
            className="h-7 w-full cursor-pointer rounded-control border border-border bg-app p-0.5"
          />
        </label>

        <label className="space-y-1">
          <span className="text-muted">{t('connector.strokeWidth')}</span>
          <input
            type="number"
            min={0.5}
            max={10}
            step={0.5}
            value={connector.style.strokeWidth ?? 1.5}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorCommand(connector.id, {
                  style: { strokeWidth: Math.max(0.5, Number(e.target.value) || 1.5) },
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
          />
        </label>
      </div>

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
