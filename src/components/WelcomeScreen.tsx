import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FilePlus2, FolderOpen, Pin, Sparkles, X } from 'lucide-react';
import type { FlowForgeDocument } from '@/core/model/types';
import { createBlankDocument } from '@/core/model/types';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';
import {
  listRecentFiles,
  parseDocumentFromJson,
  togglePinRecentFile,
  type RecentFileEntry,
} from '@/engine/io/persistenceService';

export interface WelcomeScreenProps {
  open: boolean;
  onClose: () => void;
  onLoadDocument: (doc: FlowForgeDocument, filePath?: string) => void;
  onTriggerOpenFile: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  open,
  onClose,
  onLoadDocument,
  onTriggerOpenFile,
}) => {
  const { i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'id';
  const [recents, setRecents] = useState<RecentFileEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    void listRecentFiles().then(setRecents);
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome Screen"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-dialog border border-border bg-panel shadow-dialog">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-control bg-primary text-xs font-bold text-white">
              FF
            </div>
            <div>
              <h1 className="text-base font-semibold">FlowForge</h1>
              <p className="text-xs text-muted">
                {lang === 'id'
                  ? 'Pilih kanvas kosong, template bawaan, atau buka file .ffd lokal.'
                  : 'Start blank, pick a starter template, or open a local .ffd file.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-control p-1.5 hover:bg-primary-soft"
            aria-label="Close Welcome Screen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {/* Quick Actions */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                onLoadDocument(createBlankDocument('Untitled Diagram'));
                onClose();
              }}
              className="flex items-center gap-3 rounded-card border border-border p-3.5 text-left transition-colors hover:border-primary hover:bg-primary-soft/50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-control bg-primary-soft text-primary">
                <FilePlus2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold">
                  {lang === 'id' ? 'Diagram Kosong Baru' : 'New Blank Diagram'}
                </div>
                <div className="text-xs text-muted">
                  {lang === 'id'
                    ? 'Mulai dari halaman A4 kosong'
                    : 'Start from a clean A4 canvas'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onTriggerOpenFile();
                onClose();
              }}
              className="flex items-center gap-3 rounded-card border border-border p-3.5 text-left transition-colors hover:border-primary hover:bg-primary-soft/50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-control bg-accent/15 text-accent">
                <FolderOpen className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold">
                  {lang === 'id' ? 'Buka File (.ffd / .json)' : 'Open File (.ffd / .json)'}
                </div>
                <div className="text-xs text-muted">
                  {lang === 'id'
                    ? 'Buka dokumen diagram dari disk lokal'
                    : 'Load a diagram archive from local disk'}
                </div>
              </div>
            </button>
          </div>

          {/* Recent & Pinned Files */}
          {recents.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
                {lang === 'id' ? 'File Terbaru & Disematkan' : 'Recent & Pinned Files'}
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {recents.slice(0, 6).map((item) => (
                  <div
                    key={item.path}
                    className="flex items-center justify-between rounded-control border border-border px-3 py-2 text-xs hover:border-primary/60"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.payloadJson) {
                          onLoadDocument(parseDocumentFromJson(item.payloadJson), item.path);
                          onClose();
                        } else {
                          onTriggerOpenFile();
                        }
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-medium">{item.title}</div>
                      <div className="truncate font-mono text-[10px] text-muted">
                        {item.path}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await togglePinRecentFile(item.path);
                        setRecents(await listRecentFiles());
                      }}
                      className={`ml-2 rounded p-1 ${
                        item.pinned ? 'text-primary' : 'text-muted hover:text-ink'
                      }`}
                      title="Pin file"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 10 Starter Templates */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {lang === 'id'
                ? `Template Bawaan (${STARTER_TEMPLATES.length})`
                : `Starter Templates (${STARTER_TEMPLATES.length})`}
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onLoadDocument(tpl.build());
                    onClose();
                  }}
                  className="flex flex-col rounded-card border border-border p-3 text-left transition-colors hover:border-primary hover:bg-primary-soft/40"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {lang === 'id' ? tpl.nameId : tpl.nameEn}
                    </span>
                    <span className="rounded bg-app px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {tpl.category}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted">
                    {lang === 'id' ? tpl.descriptionId : tpl.descriptionEn}
                  </p>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
