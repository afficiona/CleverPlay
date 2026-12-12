import Phaser from 'phaser';
import { GRID_COLS, GRID_ROWS, TILE, cellKey, type Obstacle } from './format';

/** Dark HUD palette: midnight background, slate blocks, neon accents. */
export const COLORS = {
  background: 0x08080a,
  coin: 0xffc83d,
  solid: 0x109eb7,  // blocks and lifters: rgb(16, 158, 183)
  hazard: 0xe3001b, // spikes and the spinning axe
  secondary: 0xfded0e, // sub-brand yellow: spring jumper and lifter
  spring: 0xfded0e, // spring jumper
  door: 0xffffff,
  player: 0xeae6dd, // character, outlines and editor lines
  grid: 0x4f6b79,  // tile and cell border: rgb(79, 107, 121)
};

/** Spikes sit on the bottom edge of their cell. */
export function drawSpikes(g: Phaser.GameObjects.Graphics, x: number, y: number) {
  const bottom = y + TILE;
  g.fillStyle(COLORS.hazard);
  for (let i = 0; i < 4; i++) {
    const sx = x + 3 + i * 9;
    g.fillTriangle(sx, bottom, sx + 4.5, bottom - 14, sx + 9, bottom);
  }
}

/** Spikes spread across any width, standing on the given bottom edge. */
export function drawSpikesAcross(g: Phaser.GameObjects.Graphics, l: number, r: number, bottom: number) {
  g.fillStyle(COLORS.hazard);
  for (let sx = l + 3; sx + 9 <= r + 0.5; sx += 9) {
    g.fillTriangle(sx, bottom, sx + 4.5, bottom - 14, sx + 9, bottom);
  }
}

/** Small spikes: the same strip as the spikes, but shorter and narrower. */
export function drawSmallSpikes(g: Phaser.GameObjects.Graphics, l: number, r: number, bottom: number) {
  g.fillStyle(COLORS.hazard);
  for (let sx = l + 2; sx + 6 <= r + 0.5; sx += 6) {
    g.fillTriangle(sx, bottom, sx + 3, bottom - 7, sx + 6, bottom);
  }
}

/** Coin: a gold disc with a lighter rim. Drawn around (cx, cy). */
export function drawCoin(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number) {
  g.fillStyle(COLORS.coin).fillCircle(cx, cy, r);
  g.lineStyle(2, 0xfff3b0).strokeCircle(cx, cy, r - 2);
}

/** Spinning axe: a jagged disc with a diamond hole. Drawn around (cx, cy). */
export function drawAxe(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number) {
  const teeth = 14;
  const outline: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const rad = i % 2 === 0 ? r : r - 7;
    outline.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
  }
  g.fillStyle(COLORS.hazard).fillPoints(outline, true);
  // White square axle in the centre.
  g.fillStyle(0xffffff).fillRect(cx - 3, cy - 3, 6, 6);
}

/**
 * Spring jumper: a T-shaped spring standing on the bottom edge of its cell.
 * Its bar is the solid part; landing on it launches the character.
 */
/** `stretch` makes the spring taller: only its base (the stem) grows, and the bar rises with it. */
export function drawSpring(g: Phaser.GameObjects.Graphics, x: number, y: number, stretch = 0) {
  const bottom = y + TILE;
  g.fillStyle(COLORS.spring);
  g.fillRect(x + 2, bottom - 12 - stretch, TILE - 4, 5);     // bar
  g.fillRect(x + TILE / 2 - 3, bottom - 7 - stretch, 6, 7 + stretch); // stem
}

/** Lifter: a thin platform one cell wide, cut into three parts by two gaps you can fall through. */
export const LIFTER_H = 5;
const LIFTER_GAP = 3;
const LIFTER_PART_W = (TILE - 2 * LIFTER_GAP) / 3;
/** The three parts, as offsets from the lifter's left edge. */
export const LIFTER_PARTS: { ox: number; w: number }[] = [0, 1, 2].map((i) => ({
  ox: i * (LIFTER_PART_W + LIFTER_GAP),
  w: LIFTER_PART_W,
}));

/** Door sits on the bottom edge of its cell. */
export function doorRect(cellX: number, cellY: number) {
  return { x: cellX * TILE + 5, y: cellY * TILE + TILE - 56, w: 30, h: 56 };
}

/** Draws the exit door: a translucent white fill, rounded top corners and a yellow outline with a double bottom edge. */
export function drawDoor(g: Phaser.GameObjects.Graphics, l: number, t: number, r: number, b: number) {
  const corners = { tl: 12, tr: 12, bl: 0, br: 0 }; // arch-shaped top, square on the floor
  g.fillStyle(COLORS.door, 0.6).fillRoundedRect(l, t, r - l, b - t, corners);
  g.lineStyle(3, COLORS.solid).strokeRoundedRect(l + 1.5, t + 1.5, r - l - 3, b - t - 3, corners); // teal outline
  g.lineStyle(2, COLORS.solid).lineBetween(l, b - 5, r, b - 5); // second line along the bottom
  // Exit icon: a dark arrow leaving through the door, in the upper part.
  const cx = (l + r) / 2;
  const cy = t + (b - t) * 0.4;
  g.fillStyle(COLORS.background).fillRect(cx - 7, cy - 1.5, 11, 3);
  g.fillTriangle(cx + 3, cy - 5, cx + 10, cy, cx + 3, cy + 5);
}

export interface CellRun {
  x: number;
  y: number;
  w: number; // in cells
  h: number;
}

/** Merges neighbouring block cells into horizontal runs, so the physics has fewer bodies. */
export function blockRuns(objects: Obstacle[]): CellRun[] {
  const solid = new Set<string>();
  for (const o of objects) if (o.kind === 'block') solid.add(cellKey(o.x, o.y));

  const runs: CellRun[] = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    let start = -1;
    for (let x = 0; x <= GRID_COLS; x++) {
      const on = x < GRID_COLS && solid.has(cellKey(x, y));
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        runs.push({ x: start, y, w: x - start, h: 1 });
        start = -1;
      }
    }
  }
  return runs;
}
