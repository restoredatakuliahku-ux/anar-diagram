import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  createBlankDocument,
  DEFAULT_DIAGRAM_PALETTE,
  FFD_SCHEMA_VERSION,
  type FlowForgeDocument,
} from '@/core/model/types';

/**
 * Prevents zip-slip path traversal inside `.ffd` archives (mirrors Rust `ffd::is_safe_archive_path`).
 */
export function isSafeArchivePath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\\') || rawPath.startsWith('/')) {
    return false;
  }
  const segments = rawPath.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return false;
    }
  }
  return true;
}

/**
 * Safely migrates older v0.x/partial FlowForge JSON payloads to schema v1.0.0.
 * Rejects unsupported future major versions (e.g., 2.x / 9.x).
 */
export function migrateDocumentSchema(raw: unknown): FlowForgeDocument {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid FlowForge document payload');
  }
  const obj = raw as Record<string, unknown>;
  const version = String(obj.schemaVersion ?? '0.9.0');
  const major = Number(version.split('.')[0]);
  if (!Number.isFinite(major) || major > 1) {
    throw new Error(`Unsupported .ffd schemaVersion: ${version}`);
  }

  const fallback = createBlankDocument(
    typeof obj.title === 'string' ? obj.title : 'Untitled Diagram'
  );

  const pages = Array.isArray(obj.pages) && obj.pages.length > 0 ? obj.pages : fallback.pages;
  const theme =
    obj.theme && typeof obj.theme === 'object'
      ? {
          id: 'clean',
          name: 'Clean',
          pageBackground: '#FFFFFF',
          sketchMode: false,
          defaultFontFamily: 'Inter',
          palette: [...DEFAULT_DIAGRAM_PALETTE],
          ...(obj.theme as Record<string, unknown>),
        }
      : fallback.theme;

  const meta =
    obj.meta && typeof obj.meta === 'object'
      ? {
          createdAt: fallback.meta.createdAt,
          updatedAt: fallback.meta.updatedAt,
          ...(obj.meta as Record<string, unknown>),
        }
      : fallback.meta;

  return {
    ...(obj as unknown as FlowForgeDocument),
    schemaVersion: FFD_SCHEMA_VERSION,
    id: typeof obj.id === 'string' && obj.id ? obj.id : fallback.id,
    title: typeof obj.title === 'string' ? obj.title : fallback.title,
    pages: pages as FlowForgeDocument['pages'],
    theme: theme as FlowForgeDocument['theme'],
    assets:
      obj.assets && typeof obj.assets === 'object'
        ? (obj.assets as FlowForgeDocument['assets'])
        : {},
    meta: meta as FlowForgeDocument['meta'],
  };
}

export interface UnpackedFfdArchive {
  document: FlowForgeDocument;
  assetBlobs: Record<string, Uint8Array>;
}

/**
 * Packs a FlowForge document + optional content-addressed asset binary map into a `.ffd` ZIP buffer.
 */
export function packFfdArchive(
  doc: FlowForgeDocument,
  assetBlobs: Record<string, Uint8Array> = {}
): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'document.json': strToU8(JSON.stringify(doc, null, 2)),
  };

  for (const [assetPath, bytes] of Object.entries(assetBlobs)) {
    if (!isSafeArchivePath(assetPath)) {
      throw new Error(`Refusing to pack unsafe asset path: ${assetPath}`);
    }
    entries[assetPath] = bytes;
  }

  return zipSync(entries, { level: 6 });
}

/**
 * Unpacks and validates a `.ffd` ZIP buffer, rejecting zip-slip traversal paths.
 */
export function unpackFfdArchive(zipBytes: Uint8Array): UnpackedFfdArchive {
  const rawEntries = unzipSync(zipBytes);
  const assetBlobs: Record<string, Uint8Array> = {};
  let docBytes: Uint8Array | null = null;

  for (const [entryPath, bytes] of Object.entries(rawEntries)) {
    if (!isSafeArchivePath(entryPath)) {
      throw new Error(`Blocked unsafe ZIP entry path (zip-slip): ${entryPath}`);
    }
    if (entryPath === 'document.json') {
      docBytes = bytes;
    } else if (entryPath.startsWith('assets/')) {
      assetBlobs[entryPath] = bytes;
    }
  }

  if (!docBytes) {
    throw new Error('Missing document.json inside .ffd archive');
  }

  const parsed: unknown = JSON.parse(strFromU8(docBytes));
  const document = migrateDocumentSchema(parsed);
  return { document, assetBlobs };
}
