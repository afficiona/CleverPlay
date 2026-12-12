// Shared level format: written by the editor (User A), read by the player (User B).

export const TILE = 44;
/** The playable area, in cells. The player sees and walks only here. */
export const COLS = 27;
export const ROWS = 15;
/** Editor-only space around the playable area. Currently none: the grid is the playable area. */
export const MARGIN = 0;
export const GRID_COLS = COLS + 2 * MARGIN;
export const GRID_ROWS = ROWS + 2 * MARGIN;
/** The whole editor grid, in world pixels. */
export const WORLD_W = GRID_COLS * TILE;
export const WORLD_H = GRID_ROWS * TILE;
/** The playable area, in world pixels. */
export const PLAY_X = MARGIN * TILE;
export const PLAY_Y = MARGIN * TILE;
export const PLAY_W = COLS * TILE;
export const PLAY_H = ROWS * TILE;
export const VIEW_W = 1200;
export const VIEW_H = 660;

export const OBSTACLE_KINDS = ['block', 'spikes', 'small-spike', 'axe', 'spring', 'lifter', 'coin'] as const;
export type ObstacleKind = (typeof OBSTACLE_KINDS)[number];

export const KIND_LABELS: Record<ObstacleKind, string> = {
  block: 'Tile',
  spikes: 'Spike',
  'small-spike': 'Small spike',
  axe: 'Sawblade',
  spring: 'Spring',
  lifter: 'One-way',
  coin: 'Coin',
};

/** What an object does. Axes and springs can only move or appear. */
export const SHOULDS = ['expand', 'collapse', 'move', 'bounce', 'diminish', 'appear', 'disappear'] as const;
export type Should = (typeof SHOULDS)[number];

/** Which way: left or right, up or down. */
export const HOWS = ['left', 'right', 'up', 'down'] as const;
export type How = (typeof HOWS)[number];

/** How fast an action runs: 1 (slowest) to 6 (fastest). New objects start at 4. */
export const SPEED_MIN = 1;
export const SPEED_MAX = 6;
export const SPEED_DEFAULT = 4;
/** How many cells a new object moves by. 0 means it does not move. */
export const CELLS_DEFAULT = 1;
/** Older levels named their speed. Those names still play as they were made. */
export const SPEEDS = ['slow', 'medium', 'fast'] as const;
export type LegacySpeed = (typeof SPEEDS)[number];
export type Speed = number | LegacySpeed;

/** When: the character enters this zone, or jumps while inside it. */
export interface Trigger {
  zone: string; // id of a zone in the same layout
  on?: 'enter' | 'jump'; // without it, the trigger is entering the zone
}

/**
 * The settings of an object or block group. The editor shows: Visibility (initially), Collision,
 * Deadly, and Movement (how, cells, speed). should, delay and when come from older levels: they still
 * play as they were made, but the editor does not show them.
 */
export interface Behaviour {
  initially: 'visible' | 'invisible'; // Visibility: shown at the start or not
  collides?: boolean; // Collision: on, the hero collides with it. Absent: the kind's default
  deadly?: boolean; // Deadly: touching it kills the hero. Absent: the kind's default
  how?: How; // Movement direction
  cells?: number; // Movement distance in cells; 0 means it does not move
  speed?: Speed; // Movement speed, 1 to 6
  should?: Should; // older levels only
  delay?: number; // older levels only: seconds to wait before the action starts
  when?: Trigger; // the trigger that starts its movement; set with the Action tool
}

/** Whether a kind collides when a level does not say. Only older levels fall back to this; new objects collide. */
export function defaultCollides(kind: ObstacleKind): boolean {
  return kind !== 'spikes' && kind !== 'small-spike' && kind !== 'axe' && kind !== 'coin';
}

/** Whether a kind is deadly when the level does not say. */
export function defaultDeadly(kind: ObstacleKind): boolean {
  return kind === 'spikes' || kind === 'small-spike' || kind === 'axe';
}

/** The settings a new object of this kind starts with. */
export function newBehaviour(kind: ObstacleKind): Behaviour {
  return {
    initially: 'visible',
    collides: kind !== 'coin', // coins are picked up by touching them, not solid
    deadly: defaultDeadly(kind),
  };
}

export function collidesOf(b: Behaviour, kind: ObstacleKind): boolean {
  return b.collides ?? defaultCollides(kind);
}

export function deadlyOf(b: Behaviour, kind: ObstacleKind): boolean {
  return b.deadly ?? defaultDeadly(kind);
}

/**
 * What the object moves by, or null if it does not move. An older level's action wins.
 * Otherwise the Movement settings move it back and forth: `cells` in direction `how`.
 */
export function movementOf(b: Behaviour): { should: Should; how: How; cells: number } | null {
  if (b.should !== undefined) return { should: b.should, how: b.how ?? 'right', cells: b.cells ?? 1 };
  if (b.cells !== undefined && b.cells > 0) return { should: 'move', how: b.how ?? 'up', cells: b.cells };
  return null;
}

/** The actions an object kind can do. */
export function shouldsFor(kind: ObstacleKind): Should[] {
  return kind === 'axe' || kind === 'spring' ? ['move', 'appear'] : [...SHOULDS];
}

export interface Cell {
  x: number; // tile column
  y: number; // tile row
}

export interface Obstacle extends Cell, Behaviour {
  kind: ObstacleKind;
  name?: string;
  lower?: boolean; // not blocks: drawn and played one cell below the cell it is placed on
  group?: string; // blocks only: the id of the block group this block belongs to
  layer?: 2; // absent means layer 1. Layer 2 objects may share a cell with layer 1 ones; the game plays both alike.
}

/** The editor has two layers. Each one is separate when placing, erasing and selecting. */
export type Layer = 1 | 2;

export function layerOf(o: { layer?: unknown }): Layer {
  return o.layer === 2 ? 2 : 1;
}

/** A named, rectangular area the editor draws. Triggers refer to zones by id. */
export interface Zone {
  id: string;
  name: string;
  x: number; // tile column of the top-left corner
  y: number; // tile row of the top-left corner
  w: number; // width in tiles
  h: number; // height in tiles
}

/** A tagged set of blocks that act together, with one behaviour. */
export interface BlockGroup extends Behaviour {
  id: string;
  name: string;
}

/** Everything User A places in the editor. */
export interface Layout {
  start: Cell;
  door: Cell;
  doorBehaviour?: Behaviour; // the exit door's settings; absent means visible from the start, with no action
  objects: Obstacle[]; // at most one object per cell and layer
  zones: Zone[];
  groups: BlockGroup[];
}

/** What gets shared: a layout plus who made it. */
export interface Level extends Layout {
  v: 1;
  name: string;
  author: string;
}

/** What the editor's cursor does. */
export type Tool = ObstacleKind | 'zone' | 'action' | 'start' | 'door' | 'erase' | 'select';

export const cellKey = (x: number, y: number) => `${x},${y}`;

/** The key an object is stored under: its cell, and its layer when that is not layer 1. */
export const keyFor = (x: number, y: number, layer: Layer = 1) => (layer === 2 ? `${cellKey(x, y)}#2` : cellKey(x, y));

/** The cell an object is drawn and played in: its own, or the one below if it is lowered. */
export function shownCell(o: Cell & { lower?: boolean }): Cell {
  return { x: o.x, y: o.y + (o.lower ? 1 : 0) };
}

export function defaultLayout(): Layout {
  return {
    start: { x: MARGIN + 1, y: MARGIN + ROWS - 2 },
    door: { x: MARGIN + COLS - 2, y: MARGIN + ROWS - 2 },
    objects: Array.from({ length: COLS }, (_, i) => ({
      kind: 'block' as const,
      x: MARGIN + i,
      y: MARGIN + ROWS - 1,
      initially: 'visible' as const,
    })),
    zones: [],
    groups: [],
  };
}

// ---- Validation: anything read from a link or storage goes through these ----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function parseCell(raw: unknown): Cell | null {
  if (!isObj(raw)) return null;
  const { x, y } = raw;
  if (!isInt(x) || !isInt(y)) return null;
  return x >= 0 && y >= 0 && x < GRID_COLS && y < GRID_ROWS ? { x, y } : null;
}

/** Whether a cell is inside the playable area (the start and the door must be). */
export function inPlay(c: Cell): boolean {
  return c.x >= MARGIN && c.x < MARGIN + COLS && c.y >= MARGIN && c.y < MARGIN + ROWS;
}

function parsePlayCell(raw: unknown): Cell | null {
  const c = parseCell(raw);
  return c && inPlay(c) ? c : null;
}

function parseTrigger(raw: unknown): Trigger | undefined {
  if (!isObj(raw) || typeof raw.zone !== 'string' || !raw.zone) return undefined;
  return { zone: raw.zone.slice(0, 40), on: raw.on === 'jump' ? 'jump' : 'enter' };
}

export function parseBehaviour(raw: Obj): Behaviour {
  const b: Behaviour = { initially: raw.initially === 'invisible' ? 'invisible' : 'visible' };
  if (typeof raw.collides === 'boolean') b.collides = raw.collides;
  if (typeof raw.deadly === 'boolean') b.deadly = raw.deadly;
  if ((HOWS as readonly unknown[]).includes(raw.how)) b.how = raw.how as How;
  if (isInt(raw.cells)) b.cells = clamp(raw.cells, 0, MAX_CELLS);
  if (isInt(raw.speed)) b.speed = clamp(raw.speed, SPEED_MIN, SPEED_MAX);
  else if ((SPEEDS as readonly unknown[]).includes(raw.speed)) b.speed = raw.speed as LegacySpeed;
  if ((SHOULDS as readonly unknown[]).includes(raw.should)) {
    // An older level's action, with its own direction and cells.
    b.should = raw.should as Should;
    b.how = (HOWS as readonly unknown[]).includes(raw.how) ? (raw.how as How) : 'right';
    // Collapse may take 0 cells (it goes to nothing at once). Disappear takes no cells at all.
    if (b.should !== 'disappear') b.cells = isInt(raw.cells) ? Math.max(b.should === 'collapse' ? 0 : 1, raw.cells) : 1;
    if (b.speed === undefined) b.speed = 'medium';
  }
  if (typeof raw.delay === 'number' && Number.isFinite(raw.delay) && raw.delay > 0) {
    b.delay = Math.round(clamp(raw.delay, 0, 60) * 10) / 10;
  }
  const when = parseTrigger(raw.when);
  if (when) b.when = when;
  return b;
}

/** The most cells an action may go by, as written in the editor's panel. */
export const MAX_CELLS = 10;

/**
 * Turns the AI's suggested settings into a behaviour the editor accepts. Unknown or out-of-range
 * values are dropped or clamped by parseBehaviour.
 */
export function behaviourFromAi(raw: unknown): Behaviour | null {
  if (!isObj(raw)) return null;
  return parseBehaviour({
    initially: raw.initially,
    collides: raw.collides,
    deadly: raw.deadly,
    how: raw.how ?? undefined,
    cells: typeof raw.cells === 'number' ? Math.round(raw.cells) : undefined,
    speed: typeof raw.speed === 'number' ? Math.round(raw.speed) : undefined,
  });
}

/** Validates the exit door's settings. Same rules as an object's, so the editor can share one panel. */
export function parseDoorBehaviour(raw: unknown): Behaviour {
  return parseBehaviour(isObj(raw) ? raw : {});
}

function parseName(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 20) : undefined;
}

/** Validates and clamps one object. Used when loading levels and when the editor changes settings. */
export function parseObstacle(raw: unknown): Obstacle | null {
  const cell = parseCell(raw);
  if (!cell || !isObj(raw)) return null;
  if (typeof raw.kind !== 'string' || !(OBSTACLE_KINDS as readonly string[]).includes(raw.kind)) return null;
  const kind = raw.kind as ObstacleKind;

  if (kind === 'block' && typeof raw.group === 'string' && raw.group) {
    // A grouped block belongs to its group, which carries the behaviour.
    return { ...cell, kind, group: raw.group.slice(0, 40), initially: 'visible', ...(raw.layer === 2 ? { layer: 2 as const } : {}) };
  }
  const obstacle: Obstacle = { ...cell, kind, ...parseBehaviour(raw) };
  if (raw.layer === 2) obstacle.layer = 2;
  const name = parseName(raw.name);
  if (name) obstacle.name = name;
  if (raw.lower === true && cell.y + 1 < GRID_ROWS) obstacle.lower = true;
  // Axes and springs can only move or appear.
  if (obstacle.should && !shouldsFor(kind).includes(obstacle.should)) {
    delete obstacle.should;
    delete obstacle.how;
    delete obstacle.cells;
  }
  return obstacle;
}

function parseZone(raw: unknown): Zone | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  const { x, y, w, h } = raw;
  if (!isInt(x) || !isInt(y) || !isInt(w) || !isInt(h)) return null;
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > GRID_COLS || y + h > GRID_ROWS) return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 20) : 'Zone';
  return { id: raw.id.slice(0, 40), name, x, y, w, h };
}

/** Validates one block group. */
export function parseBlockGroup(raw: unknown): BlockGroup | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id.slice(0, 40),
    name: parseName(raw.name) ?? 'Group',
    ...parseBehaviour(raw),
  };
}

export function parseLayout(raw: unknown): Layout | null {
  if (!isObj(raw) || !Array.isArray(raw.objects)) return null;
  const start = parsePlayCell(raw.start);
  const door = parsePlayCell(raw.door);
  if (!start || !door) return null;

  const byCell = new Map<string, Obstacle>();
  for (const item of raw.objects.slice(0, GRID_COLS * GRID_ROWS)) {
    const o = parseObstacle(item);
    if (o) byCell.set(keyFor(o.x, o.y, layerOf(o)), o);
  }

  const zones: Zone[] = [];
  if (Array.isArray(raw.zones)) {
    for (const item of raw.zones.slice(0, 200)) {
      const z = parseZone(item);
      if (z && !zones.some((other) => other.id === z.id)) zones.push(z);
    }
  }

  const groups: BlockGroup[] = [];
  if (Array.isArray(raw.groups)) {
    for (const item of raw.groups.slice(0, 100)) {
      const g = parseBlockGroup(item);
      if (g && !groups.some((other) => other.id === g.id)) groups.push(g);
    }
  }
  const objects = [...byCell.values()];
  // A block refers to its group by id. A block whose group is unknown becomes a plain block,
  // and a group with no blocks left is dropped.
  const groupIds = new Set(groups.map((g) => g.id));
  for (const o of objects) if (o.group !== undefined && !groupIds.has(o.group)) delete o.group;
  const used = new Set(objects.map((o) => o.group));

  return {
    start,
    door,
    ...(isObj(raw.doorBehaviour) ? { doorBehaviour: parseDoorBehaviour(raw.doorBehaviour) } : {}),
    objects,
    zones,
    groups: groups.filter((g) => used.has(g.id)),
  };
}

function parseNameOr(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : fallback;
}

export function parseLevel(raw: unknown): Level | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const layout = parseLayout(raw);
  if (!layout) return null;
  return {
    v: 1,
    name: parseNameOr(raw.name, 'Untitled'),
    author: parseNameOr(raw.author, 'anonymous'),
    ...layout,
  };
}

// ---- Links: the whole level travels in the URL, no backend needed yet ----

export function encodeLevel(level: Level): string {
  return btoa(encodeURIComponent(JSON.stringify(level)));
}

export function decodeLevel(s: string): Level | null {
  try {
    return parseLevel(JSON.parse(decodeURIComponent(atob(s))));
  } catch {
    return null;
  }
}
