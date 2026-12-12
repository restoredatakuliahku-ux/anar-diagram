import type { DocumentCommand } from '@/core/commands/command';

export interface CsvRow {
  [header: string]: string;
}

/**
 * Lightweight RFC-4180-compatible CSV parser for Data Linking (PRD 4.1 Could).
 */
export function parseCsvText(csv: string): CsvRow[] {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]);
  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitLine(lines[i]);
    const row: CsvRow = {};
    headers.forEach((h, idx) => {
      if (h) row[h] = vals[idx] ?? '';
    });
    rows.push(row);
  }
  return rows;
}

/**
 * Links CSV rows into matching shapes' `data` metadata (matched by `id`, `label`, or `name`)
 * in a single reversible undo step.
 */
export function createLinkCsvDataCommand(
  rows: CsvRow[]
): DocumentCommand {
  return {
    type: 'data.csvLink',
    label: `Link CSV (${rows.length} rows)`,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page || rows.length === 0) return;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'shape' || node.locked) continue;
          const nodeLabel = (node.text?.content ?? '').trim().toLowerCase();
          const matched = rows.find((r) => {
            const keyId = (r.id ?? '').trim();
            const keyLabel = (r.label ?? r.name ?? '').trim().toLowerCase();
            return (keyId && keyId === node.id) || (keyLabel && keyLabel === nodeLabel);
          });
          if (matched) {
            node.data = { ...(node.data ?? {}), ...matched };
          }
        }
      }
    },
  };
}
