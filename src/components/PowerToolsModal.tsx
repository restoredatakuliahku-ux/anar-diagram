import React, { useMemo, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Code2, Copy, Download, FileCode, Table, Wand2, X } from 'lucide-react';
import type { FlowForgeDocument } from '@/core/model/types';
import { createAddNodesCommand, useDocumentStore } from '@/core/store/useDocumentStore';
import { useEditorStore } from '@/core/store/useEditorStore';
import { parseTextToDiagram } from '@/engine/interop/textToDiagram';
import { importDrawioXml } from '@/engine/interop/drawioImporter';
import {
  exportErdToSqlDdl,
  exportUmlToJava,
  exportUmlToTypeScript,
} from '@/engine/export/codeExporter';
import { createLinkCsvDataCommand, parseCsvText } from '@/engine/interop/csvLinker';
import { downloadBytes } from '@/engine/io/persistenceService';

const SAMPLE_MERMAID = `flowchart LR
  A([Start]) --> B[Validate Request]
  B --> C{Authorized?}
  C -->|Yes| D[(Save Order)]
  C -->|No| E((Reject))`;

const SAMPLE_CSV = `label,owner,sla_ms,tier
Start,Gateway,20,Edge
Valid?,Auth Team,45,Core
Process,Order Team,120,Core`;

export const PowerToolsModal: React.FC<{
  open: boolean;
  doc: FlowForgeDocument;
  onClose: () => void;
}> = ({ open, doc, onClose }) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const showToast = useEditorStore((s) => s.showToast);

  const [textSource, setTextSource] = useState(SAMPLE_MERMAID);
  const [drawioXml, setDrawioXml] = useState('');
  const [codeLang, setCodeLang] = useState<'ts' | 'java' | 'sql'>('ts');
  const [csvText, setCsvText] = useState(SAMPLE_CSV);

  const parsedText = useMemo(
    () => parseTextToDiagram(textSource, `t2d-${Date.now().toString(36)}`),
    [textSource]
  );

  const generatedCode = useMemo(() => {
    if (!open) return '';
    if (codeLang === 'ts') return exportUmlToTypeScript(doc);
    if (codeLang === 'java') return exportUmlToJava(doc);
    return exportErdToSqlDdl(doc);
  }, [open, doc, codeLang]);

  const parsedCsv = useMemo(() => parseCsvText(csvText), [csvText]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Power Tools (v1.2)"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Wand2 className="h-4 w-4 text-primary" />
            Power Tools · Interoperabilitas &amp; Codegen (v1.2)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-primary-soft"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <Tabs.Root defaultValue="mermaid" className="flex min-h-0 flex-1 flex-col p-4">
          <Tabs.List className="mb-3 grid grid-cols-4 rounded-control bg-app p-0.5 text-[11px]">
            <Tabs.Trigger
              value="mermaid"
              className="rounded-[5px] py-1.5 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              Mermaid / PlantUML
            </Tabs.Trigger>
            <Tabs.Trigger
              value="drawio"
              className="rounded-[5px] py-1.5 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              Import .drawio
            </Tabs.Trigger>
            <Tabs.Trigger
              value="codegen"
              className="rounded-[5px] py-1.5 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              Code / SQL DDL
            </Tabs.Trigger>
            <Tabs.Trigger
              value="csv"
              className="rounded-[5px] py-1.5 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              CSV Data Link
            </Tabs.Trigger>
          </Tabs.List>

          {/* TAB 1: MERMAID / PLANTUML */}
          <Tabs.Content value="mermaid" className="space-y-3 outline-none">
            <textarea
              rows={8}
              value={textSource}
              onChange={(e) => setTextSource(e.target.value)}
              className="w-full rounded-control border border-border bg-app p-2.5 font-mono text-[11px]"
              placeholder="Tempel Mermaid (flowchart / classDiagram) atau PlantUML (@startuml)..."
            />
            <div className="flex items-center justify-between text-muted">
              <span>
                Format terdeteksi: <strong className="text-ink">{parsedText.format}</strong> ·{' '}
                {parsedText.nodes.length} elemen
                {parsedText.warnings.length > 0 && ` · ${parsedText.warnings.length} peringatan`}
              </span>
              <button
                type="button"
                disabled={parsedText.nodes.length === 0}
                onClick={() => {
                  dispatch(
                    createAddNodesCommand(parsedText.nodes, `Import ${parsedText.format}`)
                  );
                  showToast(`${parsedText.nodes.length} elemen dibuat dari teks`);
                  onClose();
                }}
                className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 font-medium text-white disabled:opacity-40"
              >
                <FileCode className="h-3.5 w-3.5" />
                Buat Diagram di Kanvas
              </button>
            </div>
          </Tabs.Content>

          {/* TAB 2: IMPORT .DRAWIO */}
          <Tabs.Content value="drawio" className="space-y-3 outline-none">
            <textarea
              rows={8}
              value={drawioXml}
              onChange={(e) => setDrawioXml(e.target.value)}
              className="w-full rounded-control border border-border bg-app p-2.5 font-mono text-[11px]"
              placeholder="Tempel XML draw.io (<mxGraphModel>...</mxGraphModel>)..."
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!drawioXml.trim()}
                onClick={() => {
                  const res = importDrawioXml(drawioXml, `dio-${Date.now().toString(36)}`);
                  if (res.nodes.length === 0) {
                    showToast(res.warnings[0] ?? 'Tidak ada node valid');
                    return;
                  }
                  dispatch(createAddNodesCommand(res.nodes, 'Import .drawio XML'));
                  showToast(`${res.nodes.length} elemen diimpor dari .drawio`);
                  onClose();
                }}
                className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 font-medium text-white disabled:opacity-40"
              >
                Impor .drawio ke Kanvas
              </button>
            </div>
          </Tabs.Content>

          {/* TAB 3: CODE / SQL DDL EXPORT */}
          <Tabs.Content value="codegen" className="space-y-3 outline-none">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {(['ts', 'java', 'sql'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setCodeLang(lang)}
                    className={`h-7 rounded-control border px-2.5 font-mono text-[11px] ${
                      codeLang === lang
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border hover:bg-primary-soft/50'
                    }`}
                  >
                    {lang === 'ts' ? 'TypeScript (UML)' : lang === 'java' ? 'Java (UML)' : 'SQL DDL (ERD)'}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedCode);
                    showToast('Kode disalin ke clipboard');
                  }}
                  className="flex h-7 items-center gap-1 rounded-control border border-border px-2 hover:bg-primary-soft"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ext = codeLang === 'ts' ? 'ts' : codeLang === 'java' ? 'java' : 'sql';
                    downloadBytes(generatedCode, `flowforge-export.${ext}`, 'text/plain');
                    showToast(`Diekspor ke .${ext}`);
                  }}
                  className="flex h-7 items-center gap-1 rounded-control bg-primary px-2.5 font-medium text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh
                </button>
              </div>
            </div>
            <pre className="max-h-64 overflow-auto rounded-control border border-border bg-app p-2.5 font-mono text-[11px] leading-relaxed">
              {generatedCode}
            </pre>
            <p className="flex items-center gap-1 text-[11px] text-muted">
              <Code2 className="h-3.5 w-3.5" />
              Gunakan shape UML Class untuk TypeScript/Java atau ERD Entity untuk SQL DDL.
            </p>
          </Tabs.Content>

          {/* TAB 4: CSV DATA LINKING */}
          <Tabs.Content value="csv" className="space-y-3 outline-none">
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-control border border-border bg-app p-2.5 font-mono text-[11px]"
            />
            <div className="flex items-center justify-between text-muted">
              <span className="flex items-center gap-1">
                <Table className="h-3.5 w-3.5" />
                {parsedCsv.length} baris siap ditautkan berdasarkan <code>id</code> atau <code>label</code>
              </span>
              <button
                type="button"
                disabled={parsedCsv.length === 0}
                onClick={() => {
                  dispatch(createLinkCsvDataCommand(parsedCsv));
                  showToast(`Data CSV (${parsedCsv.length} baris) ditautkan ke metadata shape`);
                  onClose();
                }}
                className="h-8 rounded-control bg-primary px-3 font-medium text-white disabled:opacity-40"
              >
                Tautkan CSV ke Shape
              </button>
            </div>
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </div>
  );
};
