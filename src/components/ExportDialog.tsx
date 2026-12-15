import React, { useMemo, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { FlowForgeDocument, Page } from '@/core/model/types';
import { exportPageToSvg } from '@/engine/export/svgExporter';
import {
  computePrintTiles,
  exportDocumentToVectorPdf,
  exportPageToRasterBlob,
} from '@/engine/export/rasterPdfExporter';
import { packFfdArchive } from '@/engine/io/ffdCodec';
import { collectDocumentAssetBlobs } from '@/engine/io/assetCache';
import { printDiagram } from '@/engine/export/printEngine';
import { downloadBytes } from '@/engine/io/persistenceService';
import { useEditorStore } from '@/core/store/useEditorStore';

export interface ExportDialogProps {
  open: boolean;
  doc: FlowForgeDocument;
  activePage: Page | undefined;
  selectedIds: string[];
  onClose: () => void;
}

type ExportFormat = 'svg' | 'png' | 'jpg' | 'pdf' | 'json' | 'ffd';

export const ExportDialog: React.FC<ExportDialogProps> = ({
  open,
  doc,
  activePage,
  selectedIds,
  onClose,
}) => {
  const showToast = useEditorStore((s) => s.showToast);

  const [format, setFormat] = useState<ExportFormat>('svg');
  const [area, setArea] = useState<'page' | 'selection' | 'all'>('page');
  const [scale, setScale] = useState<1 | 2 | 4>(2);
  const [transparentBg, setTransparentBg] = useState(false);
  const [busy, setBusy] = useState(false);

  const previewSvg = useMemo(() => {
    if (!open || !activePage) return '';
    return exportPageToSvg(doc, activePage, {
      area: area === 'selection' && selectedIds.length > 0 ? 'selection' : 'page',
      selectedIds,
      transparentBg,
    });
  }, [open, doc, activePage, area, selectedIds, transparentBg]);

  const tileInfo = useMemo(() => {
    if (!activePage) return { rows: 1, cols: 1 };
    return computePrintTiles(
      { x: 0, y: 0, w: activePage.size.width, h: activePage.size.height },
      activePage.size.width,
      activePage.size.height,
      1
    );
  }, [activePage]);

  if (!open || !activePage) return null;

  const baseName = (doc.title || 'nodo-diagram')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-');

  const handleExport = async () => {
    setBusy(true);
    try {
      if (format === 'svg') {
        const svg = exportPageToSvg(doc, activePage, {
          area: area === 'selection' && selectedIds.length > 0 ? 'selection' : 'page',
          selectedIds,
          transparentBg,
        });
        downloadBytes(svg, `${baseName}.svg`, 'image/svg+xml;charset=utf-8');
      } else if (format === 'png' || format === 'jpg') {
        const blob = await exportPageToRasterBlob(doc, activePage, {
          format,
          scale,
          transparentBg: format === 'png' ? transparentBg : false,
          area: area === 'selection' && selectedIds.length > 0 ? 'selection' : 'page',
          selectedIds,
        });
        const buf = new Uint8Array(await blob.arrayBuffer());
        downloadBytes(
          buf,
          `${baseName}-${scale}x.${format}`,
          format === 'png' ? 'image/png' : 'image/jpeg'
        );
      } else if (format === 'pdf') {
        const pdfBytes = await exportDocumentToVectorPdf(doc, {
          scope: area === 'all' ? 'all' : 'active',
          area: area === 'selection' && selectedIds.length > 0 ? 'selection' : 'page',
          selectedIds,
        });
        downloadBytes(pdfBytes, `${baseName}.pdf`, 'application/pdf');
      } else if (format === 'json') {
        downloadBytes(
          JSON.stringify(doc, null, 2),
          `${baseName}.json`,
          'application/json'
        );
      } else if (format === 'ffd') {
        const zipBytes = packFfdArchive(doc, collectDocumentAssetBlobs(doc));
        downloadBytes(zipBytes, `${baseName}.ffd`, 'application/zip');
      }
      showToast(`Ekspor ${format.toUpperCase()} selesai`);
      onClose();
    } catch (err) {
      showToast(`Ekspor gagal: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Diagram"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Ekspor Diagram</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-primary-soft"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
          {/* Controls */}
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-muted">Format</span>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as ExportFormat)}
                className="h-8 w-full rounded-control border border-border bg-app px-2"
              >
                <option value="svg">SVG Vektor (.svg)</option>
                <option value="png">PNG Gambar (.png)</option>
                <option value="jpg">JPG Gambar (.jpg)</option>
                <option value="pdf">PDF Vektor (.pdf)</option>
                <option value="ffd">Nodo Native (.ffd)</option>
                <option value="json">JSON Data (.json)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-muted">Area</span>
              <select
                value={area}
                onChange={(e) => setArea(e.target.value as 'page' | 'selection' | 'all')}
                className="h-8 w-full rounded-control border border-border bg-app px-2"
              >
                <option value="page">Halaman Aktif ({activePage.name})</option>
                <option value="selection" disabled={selectedIds.length === 0}>
                  Seleksi ({selectedIds.length} objek)
                </option>
                <option value="all" disabled={doc.pages.length < 2 && format !== 'pdf'}>
                  Semua Halaman ({doc.pages.length} halaman — PDF / Cetak)
                </option>
              </select>
            </label>

            {(format === 'png' || format === 'jpg') && (
              <div className="space-y-1">
                <span className="text-muted">Skala Resolusi</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 4] as const).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setScale(sc)}
                      className={`h-7 rounded-control border font-mono ${
                        scale === sc
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border hover:bg-primary-soft/50'
                      }`}
                    >
                      {sc}x
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(format === 'svg' || format === 'png') && (
              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={transparentBg}
                  onChange={(e) => setTransparentBg(e.target.checked)}
                />
                <span>Background transparan</span>
              </label>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExport()}
                className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control bg-primary font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                {busy ? 'Mengekspor...' : `Ekspor ${format.toUpperCase()}`}
              </button>
              <button
                type="button"
                onClick={() =>
                  printDiagram(doc, {
                    area,
                    activePage,
                    selectedIds,
                  })
                }
                title={`Cetak vektor (${area === 'all' ? `${doc.pages.length} halaman` : `${tileInfo.cols}×${tileInfo.rows} lembar`})`}
                className="flex h-8 items-center gap-1.5 rounded-control border border-border px-3 hover:bg-primary-soft"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak
              </button>
            </div>
          </div>

          {/* Live Vector Preview */}
          <div className="flex flex-col">
            <span className="mb-1 text-muted">Pratinjau Langsung (Shared IR)</span>
            <div
              className="flex h-56 items-center justify-center overflow-hidden rounded-card border border-border bg-canvas p-2"
              dangerouslySetInnerHTML={{
                __html: previewSvg.replace(
                  '<svg ',
                  '<svg style="max-width:100%;max-height:100%;width:auto;height:auto;" '
                ),
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
