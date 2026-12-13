import type { AssetEntry, FlowForgeDocument, ShapeNode } from '@/core/model/types';

export type ImageFitMode = 'contain' | 'cover' | 'stretch';

export interface CachedAsset {
  hash: string;
  mimeType: string;
  bytes?: Uint8Array;
  dataUrl: string;
  width?: number;
  height?: number;
  image?: HTMLImageElement;
  loaded: boolean;
  failed: boolean;
}

const assetStore = new Map<string, CachedAsset>();
const listeners = new Set<() => void>();

function notifyAssetLoaded(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeAssetLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearAssetCache(): void {
  assetStore.clear();
}

export function mimeTypeToExtension(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('svg')) return 'svg';
  return 'bin';
}

export function extensionToMimeType(pathOrName: string): string {
  const lower = pathOrName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

/**
 * Encodes a Uint8Array into a `data:<mime>;base64,...` URI in chunks to avoid call-stack limits.
 */
export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
    binary += String.fromCharCode(...slice);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return `data:${mimeType || 'application/octet-stream'};base64,${base64}`;
}

export function dataUrlToBytes(
  dataUrl: string
): { bytes: Uint8Array; mimeType: string } | null {
  const match = dataUrl.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,([\s\S]+)$/i);
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const b64 = match[2].replace(/\s+/g, '');
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return { bytes: out, mimeType };
    }
    const buf = Buffer.from(b64, 'base64');
    return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), mimeType };
  } catch {
    return null;
  }
}

function startDecodeImage(entry: CachedAsset): void {
  if (typeof Image === 'undefined' || entry.image) return;
  const img = new Image();
  entry.image = img;
  img.onload = () => {
    entry.loaded = true;
    entry.failed = false;
    if (img.naturalWidth > 0) entry.width = img.naturalWidth;
    if (img.naturalHeight > 0) entry.height = img.naturalHeight;
    notifyAssetLoaded();
  };
  img.onerror = () => {
    entry.failed = true;
    notifyAssetLoaded();
  };
  img.src = entry.dataUrl;
}

export function registerAssetBytes(
  hash: string,
  bytes: Uint8Array,
  mimeType: string,
  width?: number,
  height?: number
): CachedAsset {
  const existing = assetStore.get(hash);
  if (existing && existing.dataUrl) {
    if (!existing.bytes) existing.bytes = bytes;
    if (width && !existing.width) existing.width = width;
    if (height && !existing.height) existing.height = height;
    startDecodeImage(existing);
    return existing;
  }

  const entry: CachedAsset = {
    hash,
    mimeType,
    bytes,
    dataUrl: bytesToDataUrl(bytes, mimeType),
    width,
    height,
    loaded: false,
    failed: false,
  };
  assetStore.set(hash, entry);
  startDecodeImage(entry);
  return entry;
}

export function registerAssetDataUrl(
  hash: string,
  dataUrl: string,
  mimeType?: string,
  width?: number,
  height?: number
): CachedAsset {
  const existing = assetStore.get(hash);
  if (existing && existing.dataUrl === dataUrl) {
    startDecodeImage(existing);
    return existing;
  }
  const decoded = dataUrlToBytes(dataUrl);
  const entry: CachedAsset = {
    hash,
    mimeType: mimeType ?? decoded?.mimeType ?? 'image/png',
    bytes: decoded?.bytes,
    dataUrl,
    width,
    height,
    loaded: false,
    failed: false,
  };
  assetStore.set(hash, entry);
  startDecodeImage(entry);
  return entry;
}

export function getCachedAsset(hash: string): CachedAsset | undefined {
  return assetStore.get(hash);
}

export function resolveShapeImageDataUrl(shape: ShapeNode): string | null {
  const data = shape.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const hash =
    typeof data.imageAssetHash === 'string'
      ? data.imageAssetHash
      : typeof data.importedSvgHash === 'string'
        ? data.importedSvgHash
        : null;
  if (hash) {
    const cached = assetStore.get(hash);
    if (cached?.dataUrl) return cached.dataUrl;
  }
  if (typeof data.imageDataUrl === 'string' && data.imageDataUrl.startsWith('data:')) {
    if (hash) registerAssetDataUrl(hash, data.imageDataUrl);
    return data.imageDataUrl;
  }
  return null;
}

export function isImageShape(shape: ShapeNode): boolean {
  const data = shape.data as Record<string, unknown> | undefined;
  return Boolean(
    shape.style.fillType === 'image' ||
      data?.domain === 'image' ||
      typeof data?.imageAssetHash === 'string' ||
      typeof data?.imageDataUrl === 'string'
  );
}

/**
 * Returns a ready-to-draw HTMLImageElement for Canvas 2D if decoded,
 * or kicks off async decoding and returns null until `subscribeAssetLoaded` fires.
 */
export function getReadyShapeImage(shape: ShapeNode): HTMLImageElement | null {
  const data = shape.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const hash =
    typeof data.imageAssetHash === 'string'
      ? data.imageAssetHash
      : typeof data.importedSvgHash === 'string'
        ? data.importedSvgHash
        : null;
  const fallbackUrl =
    typeof data.imageDataUrl === 'string' ? data.imageDataUrl : undefined;

  const key = hash ?? (fallbackUrl ? `inline-${shape.id}` : null);
  if (!key) return null;

  let entry = assetStore.get(key);
  if (!entry && fallbackUrl) {
    entry = registerAssetDataUrl(
      key,
      fallbackUrl,
      typeof data.mimeType === 'string' ? data.mimeType : undefined
    );
  }
  if (!entry) return null;
  startDecodeImage(entry);

  if (entry.image && entry.image.complete && entry.image.naturalWidth > 0) {
    entry.loaded = true;
    return entry.image;
  }
  return null;
}

/**
 * Probes natural pixel dimensions of a data URL in the browser (safe fallback in Node/JSDOM).
 */
export function probeImageDimensions(
  dataUrl: string,
  fallback = { width: 240, height: 160 }
): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(fallback);
  }
  return new Promise((resolve) => {
    const img = new Image();
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => resolve(fallback), 1500)
        : null;
    img.onload = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve(fallback);
      }
    };
    img.onerror = () => {
      if (timer !== null) window.clearTimeout(timer);
      resolve(fallback);
    };
    img.src = dataUrl;
  });
}

/**
 * Computes proportional shape dimensions capped at `maxEdge` while preserving natural aspect ratio.
 */
export function computeFittedImageSize(
  naturalW: number,
  naturalH: number,
  maxEdge = 320,
  minEdge = 48
): { w: number; h: number } {
  const nw = Math.max(1, naturalW);
  const nh = Math.max(1, naturalH);
  const scale = Math.min(1, maxEdge / Math.max(nw, nh));
  let w = Math.round(nw * scale);
  let h = Math.round(nh * scale);
  if (Math.max(w, h) < minEdge) {
    const up = minEdge / Math.max(w, h);
    w = Math.round(w * up);
    h = Math.round(h * up);
  }
  return { w: Math.max(24, w), h: Math.max(24, h) };
}

/**
 * Computes destination rect `(x, y, w, h)` centered around `(0, 0)` for Canvas 2D drawImage.
 */
export function computeImageDrawRect(
  boxW: number,
  boxH: number,
  imgW: number,
  imgH: number,
  fit: ImageFitMode = 'contain'
): { x: number; y: number; w: number; h: number } {
  if (fit === 'stretch' || imgW <= 0 || imgH <= 0) {
    return { x: -boxW / 2, y: -boxH / 2, w: boxW, h: boxH };
  }
  const boxAspect = boxW / Math.max(1, boxH);
  const imgAspect = imgW / imgH;

  let drawW = boxW;
  let drawH = boxH;

  if (fit === 'contain') {
    if (imgAspect > boxAspect) {
      drawW = boxW;
      drawH = boxW / imgAspect;
    } else {
      drawH = boxH;
      drawW = boxH * imgAspect;
    }
  } else {
    // cover
    if (imgAspect > boxAspect) {
      drawH = boxH;
      drawW = boxH * imgAspect;
    } else {
      drawW = boxW;
      drawH = boxW / imgAspect;
    }
  }

  return { x: -drawW / 2, y: -drawH / 2, w: drawW, h: drawH };
}

/**
 * Collects binary blobs for every asset referenced by `doc.assets` so `packFfdArchive` bundles them inside `assets/`.
 */
export function collectDocumentAssetBlobs(
  doc: FlowForgeDocument
): Record<string, Uint8Array> {
  const blobs: Record<string, Uint8Array> = {};
  const assetEntries = Object.values(doc.assets ?? {});

  // First ensure any inline shape `imageDataUrl` is registered in cache
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      for (const node of layer.nodes) {
        if (node.kind !== 'shape' || !node.data) continue;
        const d = node.data as Record<string, unknown>;
        const hash =
          typeof d.imageAssetHash === 'string'
            ? d.imageAssetHash
            : typeof d.importedSvgHash === 'string'
              ? d.importedSvgHash
              : null;
        if (hash && typeof d.imageDataUrl === 'string') {
          registerAssetDataUrl(
            hash,
            d.imageDataUrl,
            typeof d.mimeType === 'string' ? d.mimeType : undefined
          );
        }
      }
    }
  }

  for (const entry of assetEntries) {
    const cached = assetStore.get(entry.hash);
    if (cached?.bytes && entry.path) {
      blobs[entry.path] = cached.bytes;
    }
  }

  return blobs;
}

/**
 * Hydrates the runtime asset cache from unpacked `.ffd` `assetBlobs` and/or inline shape `imageDataUrl`s.
 */
export function hydrateDocumentAssets(
  doc: FlowForgeDocument,
  assetBlobs: Record<string, Uint8Array> = {}
): void {
  const pathToEntry = new Map<string, AssetEntry>();
  for (const entry of Object.values(doc.assets ?? {})) {
    if (entry.path) pathToEntry.set(entry.path, entry);
  }

  for (const [assetPath, bytes] of Object.entries(assetBlobs)) {
    const entry = pathToEntry.get(assetPath);
    if (entry) {
      registerAssetBytes(entry.hash, bytes, entry.mimeType, entry.width, entry.height);
    } else {
      const filePart = assetPath.split('/').pop() ?? assetPath;
      const hash = filePart.split('.')[0] || filePart;
      registerAssetBytes(hash, bytes, extensionToMimeType(assetPath));
    }
  }

  for (const page of doc.pages) {
    for (const layer of page.layers) {
      for (const node of layer.nodes) {
        if (node.kind !== 'shape' || !node.data) continue;
        const d = node.data as Record<string, unknown>;
        const hash =
          typeof d.imageAssetHash === 'string'
            ? d.imageAssetHash
            : typeof d.importedSvgHash === 'string'
              ? d.importedSvgHash
              : null;
        if (hash && typeof d.imageDataUrl === 'string') {
          registerAssetDataUrl(
            hash,
            d.imageDataUrl,
            typeof d.mimeType === 'string' ? d.mimeType : undefined
          );
        }
      }
    }
  }
}
