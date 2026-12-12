import type { Point, Rect } from '@/core/model/types';
import { rectContainsPoint, rectsIntersect } from '@/engine/geometry/geometry';

export interface SpatialItem<T = string> {
  id: T;
  bounds: Rect;
}

class QuadtreeNode<T> {
  readonly bounds: Rect;
  readonly depth: number;
  readonly maxItems: number;
  readonly maxDepth: number;
  items: SpatialItem<T>[] = [];
  children: QuadtreeNode<T>[] | null = null;

  constructor(bounds: Rect, depth: number, maxItems: number, maxDepth: number) {
    this.bounds = bounds;
    this.depth = depth;
    this.maxItems = maxItems;
    this.maxDepth = maxDepth;
  }

  insert(item: SpatialItem<T>): void {
    if (!rectsIntersect(this.bounds, item.bounds)) return;

    if (this.children) {
      const idx = this.getQuadrantIndex(item.bounds);
      if (idx !== -1) {
        this.children[idx].insert(item);
        return;
      }
      this.items.push(item);
      return;
    }

    this.items.push(item);

    if (this.items.length > this.maxItems && this.depth < this.maxDepth) {
      const children = this.subdivide();
      const kept: SpatialItem<T>[] = [];
      for (const existing of this.items) {
        const idx = this.getQuadrantIndex(existing.bounds);
        if (idx !== -1) {
          children[idx].insert(existing);
        } else {
          kept.push(existing);
        }
      }
      this.items = kept;
    }
  }

  queryRect(area: Rect, out: SpatialItem<T>[]): void {
    if (!rectsIntersect(this.bounds, area)) return;

    for (let i = 0; i < this.items.length; i++) {
      if (rectsIntersect(this.items[i].bounds, area)) {
        out.push(this.items[i]);
      }
    }

    if (this.children) {
      for (let i = 0; i < 4; i++) {
        this.children[i].queryRect(area, out);
      }
    }
  }

  queryPoint(point: Point, out: SpatialItem<T>[]): void {
    if (!rectContainsPoint(this.bounds, point)) return;

    for (let i = 0; i < this.items.length; i++) {
      if (rectContainsPoint(this.items[i].bounds, point)) {
        out.push(this.items[i]);
      }
    }

    if (this.children) {
      for (let i = 0; i < 4; i++) {
        this.children[i].queryPoint(point, out);
      }
    }
  }

  private subdivide(): QuadtreeNode<T>[] {
    const hw = this.bounds.w / 2;
    const hh = this.bounds.h / 2;
    const x = this.bounds.x;
    const y = this.bounds.y;
    const nextDepth = this.depth + 1;
    const children = [
      new QuadtreeNode<T>({ x, y, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
      new QuadtreeNode<T>({ x: x + hw, y, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
      new QuadtreeNode<T>({ x, y: y + hh, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
      new QuadtreeNode<T>(
        { x: x + hw, y: y + hh, w: hw, h: hh },
        nextDepth,
        this.maxItems,
        this.maxDepth
      ),
    ];
    this.children = children;
    return children;
  }

  private getQuadrantIndex(r: Rect): number {
    const midX = this.bounds.x + this.bounds.w / 2;
    const midY = this.bounds.y + this.bounds.h / 2;
    const top = r.y + r.h <= midY;
    const bottom = r.y >= midY;
    const left = r.x + r.w <= midX;
    const right = r.x >= midX;

    if (left && top) return 0;
    if (right && top) return 1;
    if (left && bottom) return 2;
    if (right && bottom) return 3;
    return -1;
  }
}

/**
 * Quadtree spatial index supporting fast O(log N) viewport culling, marquee selection, and hit-test prefiltering.
 */
export class SpatialIndex<T = string> {
  private root: QuadtreeNode<T>;
  private count = 0;
  private readonly maxItems: number;
  private readonly maxDepth: number;

  constructor(maxItems = 12, maxDepth = 8) {
    this.maxItems = maxItems;
    this.maxDepth = maxDepth;
    this.root = new QuadtreeNode(
      { x: -10000, y: -10000, w: 20000, h: 20000 },
      0,
      maxItems,
      maxDepth
    );
  }

  get size(): number {
    return this.count;
  }

  bulkLoad(items: SpatialItem<T>[]): void {
    this.count = items.length;
    if (items.length === 0) {
      this.root = new QuadtreeNode(
        { x: -10000, y: -10000, w: 20000, h: 20000 },
        0,
        this.maxItems,
        this.maxDepth
      );
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const b = items[i].bounds;
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }

    const pad = 256;
    const bounds: Rect = {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(1000, maxX - minX + pad * 2),
      h: Math.max(1000, maxY - minY + pad * 2),
    };

    this.root = new QuadtreeNode(bounds, 0, this.maxItems, this.maxDepth);
    for (let i = 0; i < items.length; i++) {
      this.root.insert(items[i]);
    }
  }

  queryRect(area: Rect): SpatialItem<T>[] {
    const out: SpatialItem<T>[] = [];
    this.root.queryRect(area, out);
    return out;
  }

  queryPoint(point: Point): SpatialItem<T>[] {
    const out: SpatialItem<T>[] = [];
    this.root.queryPoint(point, out);
    return out;
  }
}
