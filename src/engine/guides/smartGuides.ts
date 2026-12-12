import type { PageGuide, Rect } from '@/core/model/types';

export interface AlignmentGuideLine {
  axis: 'x' | 'y';
  position: number;
  start: number;
  end: number;
  source: 'shape' | 'ruler';
}

export interface SpacingGuideIndicator {
  axis: 'x' | 'y';
  /** Start and end coordinate along `axis` */
  from: number;
  to: number;
  /** Perpendicular coordinate where the bracket is drawn */
  cross: number;
  distance: number;
}

export interface SmartSnapResult {
  dx: number;
  dy: number;
  guides: AlignmentGuideLine[];
  spacings: SpacingGuideIndicator[];
}

interface CandidateBox {
  id: string;
  rect: Rect;
}

function getEdgesX(r: Rect): [number, number, number] {
  return [r.x, r.x + r.w / 2, r.x + r.w];
}

function getEdgesY(r: Rect): [number, number, number] {
  return [r.y, r.y + r.h / 2, r.y + r.h];
}

/**
 * Computes alignment snap (to nearby shapes + ruler guides) and equal-spacing snap.
 */
export function computeSmartGuides(
  movingRect: Rect,
  candidates: CandidateBox[],
  rulerGuides: PageGuide[],
  thresholdWorld = 6
): SmartSnapResult {
  let bestDx = 0;
  let bestDistX = thresholdWorld + 0.001;
  let bestDy = 0;
  let bestDistY = thresholdWorld + 0.001;

  const movingX = getEdgesX(movingRect);
  const movingY = getEdgesY(movingRect);

  // 1. Find closest X snap (ruler guides + candidate shapes)
  for (let i = 0; i < rulerGuides.length; i++) {
    const g = rulerGuides[i];
    if (g.axis !== 'x') continue;
    for (let m = 0; m < 3; m++) {
      const diff = g.position - movingX[m];
      const abs = Math.abs(diff);
      if (abs < bestDistX) {
        bestDistX = abs;
        bestDx = diff;
      }
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i].rect;
    const cx = getEdgesX(c);
    for (let m = 0; m < 3; m++) {
      for (let k = 0; k < 3; k++) {
        const diff = cx[k] - movingX[m];
        const abs = Math.abs(diff);
        if (abs < bestDistX) {
          bestDistX = abs;
          bestDx = diff;
        }
      }
    }
  }

  // 2. Find closest Y snap (ruler guides + candidate shapes)
  for (let i = 0; i < rulerGuides.length; i++) {
    const g = rulerGuides[i];
    if (g.axis !== 'y') continue;
    for (let m = 0; m < 3; m++) {
      const diff = g.position - movingY[m];
      const abs = Math.abs(diff);
      if (abs < bestDistY) {
        bestDistY = abs;
        bestDy = diff;
      }
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i].rect;
    const cy = getEdgesY(c);
    for (let m = 0; m < 3; m++) {
      for (let k = 0; k < 3; k++) {
        const diff = cy[k] - movingY[m];
        const abs = Math.abs(diff);
        if (abs < bestDistY) {
          bestDistY = abs;
          bestDy = diff;
        }
      }
    }
  }

  // 3. Equal-spacing snap (if no tighter alignment snap exists on that axis)
  const spacings: SpacingGuideIndicator[] = [];

  // Horizontal equal spacing among shapes with overlapping Y band
  const rowNeighbors = candidates
    .map((c) => c.rect)
    .filter(
      (r) => r.y < movingRect.y + movingRect.h && r.y + r.h > movingRect.y
    )
    .sort((a, b) => a.x - b.x);

  if (rowNeighbors.length >= 2) {
    // Check if movingRect sits between neighbor[i] and neighbor[i+1]
    for (let i = 0; i < rowNeighbors.length - 1; i++) {
      const left = rowNeighbors[i];
      const right = rowNeighbors[i + 1];
      const leftEnd = left.x + left.w;
      const rightStart = right.x;
      if (movingRect.x >= leftEnd - thresholdWorld && movingRect.x + movingRect.w <= rightStart + thresholdWorld) {
        const avail = rightStart - leftEnd - movingRect.w;
        if (avail > 2) {
          const idealX = leftEnd + avail / 2;
          const diff = idealX - movingRect.x;
          if (Math.abs(diff) <= thresholdWorld && Math.abs(diff) < bestDistX) {
            bestDistX = Math.abs(diff);
            bestDx = diff;
          }
        }
      }
    }

    // Check if movingRect extends an existing pair to the right: [A] --g-- [B] --g-- [moving]
    for (let i = 0; i < rowNeighbors.length - 1; i++) {
      const a = rowNeighbors[i];
      const b = rowNeighbors[i + 1];
      const gap = b.x - (a.x + a.w);
      if (gap <= 2) continue;
      const idealRightX = b.x + b.w + gap;
      const diffRight = idealRightX - movingRect.x;
      if (Math.abs(diffRight) <= thresholdWorld && Math.abs(diffRight) < bestDistX) {
        bestDistX = Math.abs(diffRight);
        bestDx = diffRight;
      }
      const idealLeftX = a.x - gap - movingRect.w;
      const diffLeft = idealLeftX - movingRect.x;
      if (Math.abs(diffLeft) <= thresholdWorld && Math.abs(diffLeft) < bestDistX) {
        bestDistX = Math.abs(diffLeft);
        bestDx = diffLeft;
      }
    }
  }

  // Vertical equal spacing among shapes with overlapping X band
  const colNeighbors = candidates
    .map((c) => c.rect)
    .filter(
      (r) => r.x < movingRect.x + movingRect.w && r.x + r.w > movingRect.x
    )
    .sort((a, b) => a.y - b.y);

  if (colNeighbors.length >= 2) {
    for (let i = 0; i < colNeighbors.length - 1; i++) {
      const top = colNeighbors[i];
      const bot = colNeighbors[i + 1];
      const topEnd = top.y + top.h;
      const botStart = bot.y;
      if (movingRect.y >= topEnd - thresholdWorld && movingRect.y + movingRect.h <= botStart + thresholdWorld) {
        const avail = botStart - topEnd - movingRect.h;
        if (avail > 2) {
          const idealY = topEnd + avail / 2;
          const diff = idealY - movingRect.y;
          if (Math.abs(diff) <= thresholdWorld && Math.abs(diff) < bestDistY) {
            bestDistY = Math.abs(diff);
            bestDy = diff;
          }
        }
      }
    }

    for (let i = 0; i < colNeighbors.length - 1; i++) {
      const a = colNeighbors[i];
      const b = colNeighbors[i + 1];
      const gap = b.y - (a.y + a.h);
      if (gap <= 2) continue;
      const idealBotY = b.y + b.h + gap;
      const diffBot = idealBotY - movingRect.y;
      if (Math.abs(diffBot) <= thresholdWorld && Math.abs(diffBot) < bestDistY) {
        bestDistY = Math.abs(diffBot);
        bestDy = diffBot;
      }
      const idealTopY = a.y - gap - movingRect.h;
      const diffTop = idealTopY - movingRect.y;
      if (Math.abs(diffTop) <= thresholdWorld && Math.abs(diffTop) < bestDistY) {
        bestDistY = Math.abs(diffTop);
        bestDy = diffTop;
      }
    }
  }

  // 4. Collect visual guide lines at the final snapped rectangle
  const snappedRect: Rect = {
    x: movingRect.x + bestDx,
    y: movingRect.y + bestDy,
    w: movingRect.w,
    h: movingRect.h,
  };
  const snappedX = getEdgesX(snappedRect);
  const snappedY = getEdgesY(snappedRect);
  const guides: AlignmentGuideLine[] = [];
  const eps = 0.6;

  if (bestDistX <= thresholdWorld) {
    for (const c of candidates) {
      const cx = getEdgesX(c.rect);
      for (let m = 0; m < 3; m++) {
        for (let k = 0; k < 3; k++) {
          if (Math.abs(snappedX[m] - cx[k]) <= eps) {
            guides.push({
              axis: 'x',
              position: cx[k],
              start: Math.min(snappedRect.y, c.rect.y) - 16,
              end: Math.max(snappedRect.y + snappedRect.h, c.rect.y + c.rect.h) + 16,
              source: 'shape',
            });
          }
        }
      }
    }
  }

  if (bestDistY <= thresholdWorld) {
    for (const c of candidates) {
      const cy = getEdgesY(c.rect);
      for (let m = 0; m < 3; m++) {
        for (let k = 0; k < 3; k++) {
          if (Math.abs(snappedY[m] - cy[k]) <= eps) {
            guides.push({
              axis: 'y',
              position: cy[k],
              start: Math.min(snappedRect.x, c.rect.x) - 16,
              end: Math.max(snappedRect.x + snappedRect.w, c.rect.x + c.rect.w) + 16,
              source: 'shape',
            });
          }
        }
      }
    }
  }

  // Emit equal-spacing visual brackets when snapped horizontally or vertically
  if (rowNeighbors.length >= 2) {
    const allRow = [...rowNeighbors, snappedRect].sort((a, b) => a.x - b.x);
    for (let i = 0; i < allRow.length - 2; i++) {
      const g1 = allRow[i + 1].x - (allRow[i].x + allRow[i].w);
      const g2 = allRow[i + 2].x - (allRow[i + 1].x + allRow[i + 1].w);
      if (g1 > 2 && Math.abs(g1 - g2) <= 1.2) {
        const cross = snappedRect.y + snappedRect.h / 2;
        spacings.push(
          {
            axis: 'x',
            from: allRow[i].x + allRow[i].w,
            to: allRow[i + 1].x,
            cross,
            distance: Math.round(g1),
          },
          {
            axis: 'x',
            from: allRow[i + 1].x + allRow[i + 1].w,
            to: allRow[i + 2].x,
            cross,
            distance: Math.round(g2),
          }
        );
      }
    }
  }

  if (colNeighbors.length >= 2) {
    const allCol = [...colNeighbors, snappedRect].sort((a, b) => a.y - b.y);
    for (let i = 0; i < allCol.length - 2; i++) {
      const g1 = allCol[i + 1].y - (allCol[i].y + allCol[i].h);
      const g2 = allCol[i + 2].y - (allCol[i + 1].y + allCol[i + 1].h);
      if (g1 > 2 && Math.abs(g1 - g2) <= 1.2) {
        const cross = snappedRect.x + snappedRect.w / 2;
        spacings.push(
          {
            axis: 'y',
            from: allCol[i].y + allCol[i].h,
            to: allCol[i + 1].y,
            cross,
            distance: Math.round(g1),
          },
          {
            axis: 'y',
            from: allCol[i + 1].y + allCol[i + 1].h,
            to: allCol[i + 2].y,
            cross,
            distance: Math.round(g2),
          }
        );
      }
    }
  }

  return {
    dx: bestDistX <= thresholdWorld ? bestDx : 0,
    dy: bestDistY <= thresholdWorld ? bestDy : 0,
    guides,
    spacings,
  };
}
