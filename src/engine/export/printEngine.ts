import type { FlowForgeDocument, Page } from '@/core/model/types';
import { exportPageToSvg } from '@/engine/export/svgExporter';

export interface PrintDiagramOptions {
  area?: 'page' | 'selection' | 'all';
  activePage?: Page;
  selectedIds?: string[];
}

export interface RenderedPrintPage {
  id: string;
  name: string;
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  svg: string;
}

export interface PrintPayload {
  pages: RenderedPrintPage[];
  orientation: 'portrait' | 'landscape';
  pageRuleCss: string;
}

export const PRINT_ROOT_ID = 'nodo-print-root';
export const PRINT_STYLE_ID = 'nodo-print-style';

/**
 * Generates crisp Shared-IR Vector SVG sheets for printing (Active Page, Selection, or All Pages),
 * completely free of UI chrome, rulers, minimap, grid dots, or viewport zoom/pan distortion.
 */
export function buildPrintPagesPayload(
  doc: FlowForgeDocument,
  options: PrintDiagramOptions = {}
): PrintPayload {
  const area = options.area ?? 'page';
  const activePage =
    options.activePage ??
    doc.pages.find((p) => p.id === doc.activePageId) ??
    doc.pages[0];

  const targetPages: Page[] =
    area === 'all' ? doc.pages : activePage ? [activePage] : [];

  const useSelection =
    area === 'selection' && Boolean(options.selectedIds && options.selectedIds.length > 0);

  const pages: RenderedPrintPage[] = targetPages.map((pg) => {
    const svg = exportPageToSvg(doc, pg, {
      area: useSelection ? 'selection' : 'page',
      selectedIds: options.selectedIds,
      transparentBg: false,
    });
    const orientation: 'portrait' | 'landscape' =
      pg.size.height > pg.size.width ? 'portrait' : 'landscape';
    return {
      id: pg.id,
      name: pg.name,
      width: pg.size.width,
      height: pg.size.height,
      orientation,
      svg,
    };
  });

  const primaryOrientation = pages[0]?.orientation ?? 'landscape';
  const pageRuleCss = `@page { size: ${primaryOrientation}; margin: 0; }`;

  return {
    pages,
    orientation: primaryOrientation,
    pageRuleCss,
  };
}

export function cleanupPrintPortal(): void {
  if (typeof document === 'undefined') return;
  document.getElementById(PRINT_ROOT_ID)?.remove();
  document.getElementById(PRINT_STYLE_ID)?.remove();
}

/**
 * Mounts the print-only vector SVG portal into `document.body` and invokes native OS print.
 * Returns a cleanup callback (also automatically triggered on `afterprint`).
 */
export function mountPrintPortal(
  doc: FlowForgeDocument,
  options: PrintDiagramOptions = {}
): { payload: PrintPayload; cleanup: () => void } {
  cleanupPrintPortal();
  const payload = buildPrintPagesPayload(doc, options);
  if (typeof document === 'undefined' || payload.pages.length === 0) {
    return { payload, cleanup: cleanupPrintPortal };
  }

  const styleEl = document.createElement('style');
  styleEl.id = PRINT_STYLE_ID;
  styleEl.textContent = payload.pageRuleCss;
  document.head.appendChild(styleEl);

  const root = document.createElement('div');
  root.id = PRINT_ROOT_ID;
  root.className = 'nodo-print-root';

  for (const pg of payload.pages) {
    const section = document.createElement('section');
    section.className = 'nodo-print-page';
    section.dataset.pageId = pg.id;
    section.innerHTML = pg.svg.replace(
      '<svg ',
      '<svg class="nodo-print-svg" preserveAspectRatio="xMidYMid meet" '
    );
    root.appendChild(section);
  }

  document.body.appendChild(root);
  return { payload, cleanup: cleanupPrintPortal };
}

export function printDiagram(
  doc: FlowForgeDocument,
  options: PrintDiagramOptions = {}
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const { payload, cleanup } = mountPrintPortal(doc, options);
  if (payload.pages.length === 0) return;

  let cleaned = false;
  const done = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('afterprint', done);
    cleanup();
  };

  window.addEventListener('afterprint', done, { once: true });
  // Trigger native print on next frame so the mounted SVG portal is laid out before print preview captures it
  requestAnimationFrame(() => {
    try {
      window.print();
    } finally {
      // Fallback cleanup for WebViews where `afterprint` may not fire reliably
      window.setTimeout(done, 1500);
    }
  });
}
