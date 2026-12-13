import type { DocumentCommand } from '@/core/commands/command';
import type {
  AssetEntry,
  DiagramTheme,
  FlowForgeDocument,
  Layer,
  NodeStyle,
  Page,
  ShapeNode,
  TextStyle,
} from '@/core/model/types';
import { computeAutoFitShapeHeight } from '@/engine/text/textLayout';

// ==================== SHAPE TEXT, STYLE & METADATA ====================

export function createUpdateShapeTextCommand(
  shapeId: string,
  textPatch: Partial<TextStyle>,
  autoResize = false
): DocumentCommand {
  return {
    type: 'shape.text.update',
    label: 'Edit shape text',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && node.kind === 'shape' && !node.locked) {
          node.text = { ...(node.text ?? {}), ...textPatch };
          if (autoResize && node.text.content !== undefined) {
            const fittedH = computeAutoFitShapeHeight(
              node.text.content,
              node.w,
              node.text,
              node.h
            );
            node.h = fittedH;
          }
          return;
        }
      }
    },
  };
}

export function createUpdateNodesStyleCommand(
  nodeIds: string[],
  stylePatch: Partial<NodeStyle>
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.style.update',
    label: 'Update style',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (idSet.has(node.id) && !node.locked && node.kind !== 'group') {
            node.style = { ...node.style, ...stylePatch };
          }
        }
      }
    },
  };
}

export function createApplyStylePresetToPageCommand(
  style: NodeStyle,
  sketchMode?: boolean
): DocumentCommand {
  const copy = structuredClone(style);
  return {
    type: 'page.applyPreset',
    label: 'Apply style preset to page',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      if (sketchMode !== undefined) {
        draft.theme.sketchMode = sketchMode;
      }
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind === 'shape' && !node.locked && node.shapeType !== 'textbox') {
            node.style = { ...node.style, ...copy };
          }
        }
      }
    },
  };
}

export function createUpdateDiagramThemeCommand(
  theme: DiagramTheme,
  recolorShapes = false
): DocumentCommand {
  const themeCopy = structuredClone(theme);
  return {
    type: 'document.theme.update',
    label: `Change diagram theme (${theme.name})`,
    apply(draft) {
      draft.theme = themeCopy;
      if (!recolorShapes) return;
      let idx = 0;
      for (const page of draft.pages) {
        for (const layer of page.layers) {
          if (layer.locked) continue;
          for (const node of layer.nodes) {
            if (node.kind === 'shape' && !node.locked && node.shapeType !== 'textbox') {
              const accent = themeCopy.palette[idx % themeCopy.palette.length];
              node.style.stroke = accent;
              if (node.style.fillType !== 'none') {
                node.style.fill = `${accent}26`;
              }
              if (node.text) {
                node.text.fontFamily = themeCopy.defaultFontFamily;
              }
              idx++;
            }
          }
        }
      }
    },
  };
}

export interface ShapeMetadataPatch {
  tooltip?: string;
  hyperlink?: string;
  pageLinkId?: string | null;
  altText?: string;
  flipX?: boolean;
  flipY?: boolean;
  customData?: Record<string, unknown>;
}

export function createUpdateShapeMetadataCommand(
  shapeId: string,
  patch: ShapeMetadataPatch
): DocumentCommand {
  return {
    type: 'shape.metadata.update',
    label: 'Update shape metadata',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && node.kind === 'shape') {
          if (patch.tooltip !== undefined) node.tooltip = patch.tooltip;
          if (patch.hyperlink !== undefined) node.hyperlink = patch.hyperlink;
          if (patch.pageLinkId !== undefined) node.pageLinkId = patch.pageLinkId;
          if (patch.altText !== undefined) node.altText = patch.altText;
          if (patch.flipX !== undefined) node.flipX = patch.flipX;
          if (patch.flipY !== undefined) node.flipY = patch.flipY;
          if (patch.customData !== undefined) node.data = patch.customData;
          return;
        }
      }
    },
  };
}

export function createRenameDocumentCommand(title: string): DocumentCommand {
  const nextTitle = title.trim();
  return {
    type: 'document.rename',
    label: nextTitle ? `Rename document to "${nextTitle}"` : 'Rename document',
    apply(draft) {
      if (!nextTitle || draft.title === nextTitle) return;
      draft.title = nextTitle;
    },
  };
}

// ==================== MULTI-PAGE COMMANDS ====================

export function createAddPageCommand(newPageId: string, name?: string): DocumentCommand {
  return {
    type: 'page.add',
    label: 'Add page',
    apply(draft) {
      const count = draft.pages.length + 1;
      const page: Page = {
        id: newPageId,
        name: name ?? `Halaman ${count}`,
        size: {
          preset: 'A4',
          width: 1123,
          height: 794,
          orientation: 'landscape',
          showBounds: true,
        },
        grid: { visible: true, snap: true, size: 20, type: 'dot' },
        guides: [],
        layers: [
          {
            id: `layer-${newPageId}-1`,
            name: 'Layer 1',
            visible: true,
            locked: false,
            color: '#4F46E5',
            nodes: [],
          },
        ],
      };
      draft.pages.push(page);
      draft.activePageId = newPageId;
    },
  };
}

export function createSwitchPageCommand(pageId: string): DocumentCommand {
  return {
    type: 'page.switch',
    label: 'Switch page',
    apply(draft) {
      if (draft.pages.some((p) => p.id === pageId)) {
        draft.activePageId = pageId;
      }
    },
  };
}

export function createRenamePageCommand(pageId: string, name: string): DocumentCommand {
  return {
    type: 'page.rename',
    label: 'Rename page',
    apply(draft) {
      const p = draft.pages.find((pg) => pg.id === pageId);
      if (p && name.trim()) p.name = name.trim();
    },
  };
}

export function createDuplicatePageCommand(
  sourcePageId: string,
  newPageId: string
): DocumentCommand {
  return {
    type: 'page.duplicate',
    label: 'Duplicate page',
    apply(draft, baseDoc) {
      const idx = baseDoc.pages.findIndex((p) => p.id === sourcePageId);
      if (idx < 0) return;
      const copy = structuredClone(baseDoc.pages[idx]);
      copy.id = newPageId;
      copy.name = `${copy.name} (Copy)`;
      draft.pages.splice(idx + 1, 0, copy);
      draft.activePageId = newPageId;
    },
  };
}

export function createReorderPageCommand(
  pageId: string,
  targetIndex: number
): DocumentCommand {
  return {
    type: 'page.reorder',
    label: 'Reorder page',
    apply(draft) {
      const fromIdx = draft.pages.findIndex((p) => p.id === pageId);
      if (fromIdx < 0) return;
      const clamped = Math.max(0, Math.min(draft.pages.length - 1, targetIndex));
      if (fromIdx === clamped) return;
      const [moved] = draft.pages.splice(fromIdx, 1);
      draft.pages.splice(clamped, 0, moved);
    },
  };
}

export function createDeletePageCommand(pageId: string): DocumentCommand {
  return {
    type: 'page.delete',
    label: 'Delete page',
    apply(draft) {
      if (draft.pages.length <= 1) return;
      const idx = draft.pages.findIndex((p) => p.id === pageId);
      if (idx < 0) return;
      draft.pages.splice(idx, 1);
      if (draft.activePageId === pageId) {
        draft.activePageId = draft.pages[Math.max(0, idx - 1)].id;
      }
      // Clear pageLinkId pointing to the deleted page
      for (const p of draft.pages) {
        for (const l of p.layers) {
          for (const n of l.nodes) {
            if (n.kind === 'shape' && n.pageLinkId === pageId) {
              n.pageLinkId = null;
            }
          }
        }
      }
    },
  };
}

export function createUpdatePageSizeCommand(
  patch: Partial<Page['size']>
): DocumentCommand {
  return {
    type: 'page.size.update',
    label: 'Update page size',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      Object.assign(page.size, patch);
    },
  };
}

// ==================== LAYER MANAGEMENT COMMANDS ====================

export function createAddLayerCommand(
  layerId: string,
  name?: string,
  color = '#0EA5E9'
): DocumentCommand {
  return {
    type: 'layer.add',
    label: 'Add layer',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      const newLayer: Layer = {
        id: layerId,
        name: name ?? `Layer ${page.layers.length + 1}`,
        visible: true,
        locked: false,
        color,
        nodes: [],
      };
      page.layers.push(newLayer);
    },
  };
}

export function createUpdateLayerCommand(
  layerId: string,
  patch: Partial<Pick<Layer, 'name' | 'visible' | 'locked' | 'color'>>
): DocumentCommand {
  return {
    type: 'layer.update',
    label: 'Update layer',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers.find((l) => l.id === layerId);
      if (!layer) return;
      Object.assign(layer, patch);
    },
  };
}

export function createReorderLayerCommand(
  layerId: string,
  targetIndex: number
): DocumentCommand {
  return {
    type: 'layer.reorder',
    label: 'Reorder layer',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      const fromIdx = page.layers.findIndex((l) => l.id === layerId);
      if (fromIdx < 0) return;
      const clamped = Math.max(0, Math.min(page.layers.length - 1, targetIndex));
      if (fromIdx === clamped) return;
      const [moved] = page.layers.splice(fromIdx, 1);
      page.layers.splice(clamped, 0, moved);
    },
  };
}

export function createDeleteLayerCommand(layerId: string): DocumentCommand {
  return {
    type: 'layer.delete',
    label: 'Delete layer',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page || page.layers.length <= 1) return;
      const idx = page.layers.findIndex((l) => l.id === layerId);
      if (idx < 0) return;
      page.layers.splice(idx, 1);
    },
  };
}

export function createMoveNodesToLayerCommand(
  nodeIds: string[],
  targetLayerId: string
): DocumentCommand {
  const idSet = new Set(nodeIds);
  return {
    type: 'nodes.moveToLayer',
    label: 'Move nodes to layer',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      const targetLayer = page.layers.find((l) => l.id === targetLayerId);
      if (!targetLayer || targetLayer.locked) return;

      const extracted: Layer['nodes'] = [];
      for (const layer of page.layers) {
        if (layer.id === targetLayerId || layer.locked) continue;
        const kept: Layer['nodes'] = [];
        for (const n of layer.nodes) {
          if (idSet.has(n.id)) extracted.push(n);
          else kept.push(n);
        }
        layer.nodes = kept;
      }
      targetLayer.nodes.push(...extracted);
    },
  };
}

// ==================== FIND & REPLACE ACROSS ALL PAGES ====================

export interface TextSearchMatch {
  pageId: string;
  pageName: string;
  nodeId: string;
  nodeKind: 'shape' | 'connector' | 'container';
  preview: string;
}

export function searchTextAcrossDocument(
  doc: FlowForgeDocument,
  query: string,
  caseSensitive = false
): TextSearchMatch[] {
  const q = query.trim();
  if (!q) return [];
  const needle = caseSensitive ? q : q.toLowerCase();
  const contains = (txt?: string) =>
    Boolean(txt && (caseSensitive ? txt : txt.toLowerCase()).includes(needle));

  const matches: TextSearchMatch[] = [];
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      for (const node of layer.nodes) {
        if (node.kind === 'shape') {
          if (contains(node.text?.content)) {
            matches.push({
              pageId: page.id,
              pageName: page.name,
              nodeId: node.id,
              nodeKind: 'shape',
              preview: node.text?.content ?? '',
            });
          }
        } else if (node.kind === 'connector') {
          const hitLabel = node.labels?.find((l) => contains(l.text));
          if (hitLabel) {
            matches.push({
              pageId: page.id,
              pageName: page.name,
              nodeId: node.id,
              nodeKind: 'connector',
              preview: hitLabel.text,
            });
          }
        } else if (node.kind === 'container') {
          if (contains(node.title)) {
            matches.push({
              pageId: page.id,
              pageName: page.name,
              nodeId: node.id,
              nodeKind: 'container',
              preview: node.title ?? '',
            });
          }
        }
      }
    }
  }
  return matches;
}

function replaceText(
  source: string,
  find: string,
  replace: string,
  caseSensitive: boolean
): string {
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flags = caseSensitive ? 'g' : 'gi';
  return source.replace(new RegExp(escaped, flags), replace);
}

export function createReplaceAllTextCommand(
  find: string,
  replace: string,
  caseSensitive = false
): DocumentCommand {
  return {
    type: 'document.replaceAllText',
    label: `Replace "${find}" with "${replace}"`,
    apply(draft) {
      if (!find) return;
      for (const page of draft.pages) {
        for (const layer of page.layers) {
          if (layer.locked) continue;
          for (const node of layer.nodes) {
            if (node.locked) continue;
            if (node.kind === 'shape' && node.text?.content) {
              const next = replaceText(node.text.content, find, replace, caseSensitive);
              if (next !== node.text.content) {
                node.text.content = next;
                // Keep UML/ERD structured headers synced if present
                const d = node.data as Record<string, unknown> | undefined;
                if (d?.domain === 'uml-class' && typeof d.className === 'string') {
                  d.className = replaceText(d.className, find, replace, caseSensitive);
                } else if (d?.domain === 'erd-entity' && typeof d.tableName === 'string') {
                  d.tableName = replaceText(d.tableName, find, replace, caseSensitive);
                }
              }
            } else if (node.kind === 'connector' && node.labels) {
              for (const lbl of node.labels) {
                lbl.text = replaceText(lbl.text, find, replace, caseSensitive);
              }
            } else if (node.kind === 'container' && node.title) {
              node.title = replaceText(node.title, find, replace, caseSensitive);
            }
          }
        }
      }
    },
  };
}

export function getShapeLayerId(doc: FlowForgeDocument, shapeId: string): string | null {
  const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
  if (!page) return null;
  for (const l of page.layers) {
    if (l.nodes.some((n) => n.id === shapeId)) return l.id;
  }
  return null;
}

export function getPageSizePresetDimensions(
  preset: 'A4' | 'A3' | 'Letter',
  orientation: 'portrait' | 'landscape'
): { width: number; height: number } {
  const base =
    preset === 'A3'
      ? { w: 1123, h: 1587 }
      : preset === 'Letter'
        ? { w: 816, h: 1056 }
        : { w: 794, h: 1123 };
  return orientation === 'landscape'
    ? { width: base.h, height: base.w }
    : { width: base.w, height: base.h };
}

export function isShapeNode(n: unknown): n is ShapeNode {
  return Boolean(n && typeof n === 'object' && (n as ShapeNode).kind === 'shape');
}

export interface ShapeImagePatch {
  shapeType?: string;
  w?: number;
  h?: number;
  aspectLocked?: boolean;
  style?: Partial<NodeStyle>;
  dataPatch?: Record<string, unknown>;
  asset?: AssetEntry;
}

export function createUpdateShapeImageCommand(
  shapeId: string,
  patch: ShapeImagePatch,
  label = 'Update image shape'
): DocumentCommand {
  return {
    type: 'shape.image.update',
    label,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      if (patch.asset) {
        draft.assets[patch.asset.hash] = patch.asset;
      }
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && node.kind === 'shape' && !node.locked) {
          if (patch.shapeType !== undefined) node.shapeType = patch.shapeType;
          if (patch.w !== undefined) node.w = Math.max(24, patch.w);
          if (patch.h !== undefined) node.h = Math.max(24, patch.h);
          if (patch.aspectLocked !== undefined) node.aspectLocked = patch.aspectLocked;
          if (patch.style) {
            node.style = { ...node.style, ...patch.style };
          }
          if (patch.dataPatch) {
            node.data = { ...(node.data ?? {}), ...patch.dataPatch };
          }
          return;
        }
      }
    },
  };
}
