// How an object's shape and place change as its behaviour plays out. Used by play and by the editor's preview.
import { TILE, type How, type LegacySpeed, type Should, type Speed } from './format';

/** A rectangle in world pixels. */
export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** A diminishing object never gets smaller than this. */
export const MIN_DIMINISH = TILE / 4;

/** Older levels' named speeds, in px per second. Their values are unchanged. */
const LEGACY_SPEED_PX: Record<LegacySpeed, number> = { slow: 60, medium: 120, fast: 1200 };

/** Px per second for a speed: 30 per step, so the default 4 is 120. The top speed, 6, is 720. */
export function speedPx(speed: Speed | undefined): number {
  if (typeof speed === 'number') return speed === 6 ? 720 : 30 * speed;
  return LEGACY_SPEED_PX[speed ?? 'medium'];
}

/**
 * Where a piece sits when its object has done `p` px of its action.
 * `gone` means a collapsing piece has no size left.
 */
export function boxAt(base: Box, should: Should | undefined, how: How, p: number): { box: Box; gone: boolean } {
  let { l, t, r, b } = base;
  const horizontal = how === 'left' || how === 'right';
  switch (should) {
    case undefined:
    case 'appear':
      return { box: base, gone: false };
    case 'disappear':
      return { box: base, gone: true };
    case 'move':
    case 'bounce': {
      const dx = how === 'left' ? -p : how === 'right' ? p : 0;
      const dy = how === 'up' ? -p : how === 'down' ? p : 0;
      return { box: { l: l + dx, r: r + dx, t: t + dy, b: b + dy }, gone: false };
    }
    case 'expand':
      // The far edge moves out; the opposite edge stays.
      if (how === 'right') r += p;
      else if (how === 'left') l -= p;
      else if (how === 'up') t -= p;
      else b += p;
      return { box: { l, t, r, b }, gone: false };
    case 'collapse':
    case 'diminish': {
      // The chosen edge moves in; the opposite edge stays.
      const size = horizontal ? r - l : b - t;
      let left = size - p;
      const gone = should === 'collapse' && left <= 0.5;
      if (should === 'diminish') left = Math.max(left, MIN_DIMINISH);
      if (how === 'right') r = l + left;
      else if (how === 'left') l = r - left;
      else if (how === 'up') t = b - left;
      else b = t + left;
      return { box: { l, t, r, b }, gone };
    }
  }
}

/** Actions that remove the object at once: Disappear, and Collapse with 0 cells. */
export function removesOutright(should: Should | undefined, cells: number | undefined): boolean {
  return should === 'disappear' || (should === 'collapse' && (cells ?? 1) === 0);
}

/**
 * Where the pieces of one object or group sit after `p` px of its action.
 * The pieces together form one unit (their bounding box). The unit does the action; each piece keeps
 * its place inside the unit, scaled with it. So a group of five blocks collapsed by three cells becomes
 * a unit two cells wide, and none of its blocks disappear.
 */
export function placePieces(
  bases: Box[],
  should: Should | undefined,
  how: How,
  p: number,
): { boxes: Box[]; gone: boolean } {
  const unit: Box = {
    l: Math.min(...bases.map((b) => b.l)),
    t: Math.min(...bases.map((b) => b.t)),
    r: Math.max(...bases.map((b) => b.r)),
    b: Math.max(...bases.map((b) => b.b)),
  };
  const { box, gone } = boxAt(unit, should, how, p);
  const sx = unit.r > unit.l ? (box.r - box.l) / (unit.r - unit.l) : 1;
  const sy = unit.b > unit.t ? (box.b - box.t) / (unit.b - unit.t) : 1;
  const boxes = bases.map((b) => ({
    l: box.l + (b.l - unit.l) * sx,
    r: box.l + (b.r - unit.l) * sx,
    t: box.t + (b.t - unit.t) * sy,
    b: box.t + (b.b - unit.t) * sy,
  }));
  return { boxes, gone };
}
