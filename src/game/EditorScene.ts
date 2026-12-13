import Phaser from 'phaser';
import { bus } from './bus';
import {
  GRID_COLS,
  GRID_ROWS,
  PLAY_H,
  PLAY_W,
  PLAY_X,
  PLAY_Y,
  TILE,
  inPlay,
  WORLD_H,
  WORLD_W,
  keyFor,
  layerOf,
  type Layer,
  parseBlockGroup,
  parseDoorBehaviour,
  parseObstacle,
  movementOf,
  newBehaviour,
  type Behaviour,
  type BlockGroup,
  type Cell,
  type Layout,
  type Obstacle,
  type Tool,
  type Zone,
  shownCell,
} from './format';
import { placePieces, removesOutright, type Box } from './motion';
import { COLORS, LIFTER_H, LIFTER_PARTS, doorRect, drawAxe, drawCoin, drawDoor, drawSmallSpikes, drawSpikes, drawSpring } from './render';

/** The editor's own background, rgb(163, 212, 232). Play keeps COLORS.background. */
const EDITOR_BACKGROUND = 0xa3d4e8;
/** The app's pixel font, used for labels drawn on the canvas. */
const CANVAS_FONT = "'Press Start 2P', monospace";
const AXE_RADIUS = 18;
const PAN_SPEED = 12;
const CELL_BOX = (c: Cell): Box => ({ l: c.x * TILE, t: c.y * TILE, r: c.x * TILE + TILE, b: c.y * TILE + TILE });
// Tools that can be painted by dragging. Others are placed with one click.
const DRAGGABLE = new Set<Tool>(['block', 'spikes', 'small-spike', 'coin', 'erase']);

/** What the editor has selected, as reported to the UI. */
/** Blocks with movement settings applied: a darker shade, so they stand out on the editor canvas. */
const SETTINGS_SOLID = 0x202329;

export type Selection =
  | { type: 'object'; obstacle: Obstacle }
  | { type: 'zone'; zone: Zone }
  | { type: 'group'; group: BlockGroup; cells: number }
  | { type: 'door'; behaviour: Behaviour }
  | { type: 'multi'; count: number }
  | null;

/** Where the selection sits on screen, in CSS pixels from the top-left of the game area. */
export interface Anchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type SelectedRef =
  | { type: 'object'; key: string }
  | { type: 'zone'; id: string }
  | { type: 'group'; id: string }
  | { type: 'door' }
  | { type: 'multi'; keys: string[] }
  | null;

/** A drag across cells, from where it started to where it is now. */
interface Box2 {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Marquee extends Box2 {
  add: boolean; // Shift held: add to the current selection instead of replacing it
}

function boxRect(b: Box2) {
  const x = Math.min(b.x0, b.x1);
  const y = Math.min(b.y0, b.y1);
  return { x, y, w: Math.abs(b.x1 - b.x0) + 1, h: Math.abs(b.y1 - b.y0) + 1 };
}

function shiftHeld(p: Phaser.Input.Pointer): boolean {
  return (p.event as unknown as { shiftKey?: boolean } | undefined)?.shiftKey === true;
}

function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Whether an object or group has behaviour, so it is drawn faintly with its end state. */
function hasBehaviour(b: Behaviour): boolean {
  return b.initially === 'invisible' || movementOf(b) !== null || b.when !== undefined;
}

/**
 * The level editor. User A places objects, draws zones, and groups blocks on the grid.
 * The scene reports every change over the bus ('layout', 'selection').
 */
type Point = { x: number; y: number };
/** The connection from an object's centre to the centre of each of its ghosts. */
interface Link {
  from: Point;
  ends: Point[];
}

/**
 * A dashed rectangle outline. Phaser's graphics have no dash style, so each edge is drawn as short segments.
 */
function dashedRect(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, dash = 6, gap = 4) {
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(d + dash, len);
      g.lineBetween(x0 + ux * d, y0 + uy * d, x0 + ux * e, y0 + uy * e);
    }
  };
  edge(x, y, x + w, y);
  edge(x + w, y, x + w, y + h);
  edge(x + w, y + h, x, y + h);
  edge(x, y + h, x, y);
}

/** Only a layer 2 object carries its layer; layer 1 is the default and is left out. */
function layerField(o: Obstacle): { layer?: 2 } {
  return layerOf(o) === 2 ? { layer: 2 } : {};
}

const TRIGGER_BOLT = 'trigger-bolt';

export class EditorScene extends Phaser.Scene {
  private readonly initial: Layout;
  private readonly initialTool: Tool;

  private items = new Map<string, Obstacle>();
  // The layer the editor places, erases and selects in. Layer 1 by default.
  private activeLayer: Layer = 1;
  private zones: Zone[] = [];
  private groups: BlockGroup[] = [];
  private start: Cell = { x: 0, y: 0 };
  private door: Cell = { x: 0, y: 0 };
  private doorBehaviour: Behaviour = { initially: 'visible' }; // the exit door's settings
  private tool: Tool = 'block';
  private selected: SelectedRef = null;
  private connections = new Map<string, Link>();
  private zoneDrag: Box2 | null = null;
  // The Action tool: the trigger chosen first, waiting for the object it moves. Null while waiting for a trigger.
  private actionTrigger: string | null = null;
  private marquee: Marquee | null = null;
  private lastKey: string | null = null;
  // Undo and redo: each entry is a whole layout, as JSON.
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastState = '';
  private lastAnchor = '';
  private left = 0; // world x of the canvas's left edge
  private objGfx!: Phaser.GameObjects.Graphics;
  private ghostGfx!: Phaser.GameObjects.Graphics; // things that start hidden or act, drawn faintly
  private cursorGfx!: Phaser.GameObjects.Graphics;
  private gridGfx!: Phaser.GameObjects.Graphics;
  private borderGfx!: Phaser.GameObjects.Graphics;
  // The selected object or group, and its connections: drawn at full strength while everything else fades.
  private focusGfx!: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.GameObject[] = [];
  private cursorKeys!: Phaser.Types.Input.Keyboard.CursorKeys;

  constructor(initial: Layout, initialTool: Tool) {
    super('editor');
    this.initial = initial;
    this.initialTool = initialTool;
  }

  preload() {
    // The trigger's bolt, the same icon as the Trigger button, in brand yellow.
    this.load.svg(TRIGGER_BOLT, '/trigger-bolt.svg', { width: 24, height: 24 });
  }

  create() {
    this.items = new Map(this.initial.objects.map((o) => [keyFor(o.x, o.y, layerOf(o)), o]));
    this.activeLayer = 1;
    bus.emit('layer', 1);
    this.zones = this.initial.zones.map((z) => ({ ...z }));
    this.groups = this.initial.groups.map((g) => ({ ...g }));
    this.start = { ...this.initial.start };
    this.door = { ...this.initial.door };
    this.doorBehaviour = parseDoorBehaviour(this.initial.doorBehaviour);
    this.tool = this.initialTool;
    this.selected = null;
    this.zoneDrag = null;
    this.marquee = null;
    this.lastKey = null;

    this.cameras.main.setBackgroundColor(EDITOR_BACKGROUND);
    // Phaser's own camera bounds would fight the zoom, so they are left wide and placeCamera() does the clamping.
    this.cameras.main.setBounds(-WORLD_W * 2, -WORLD_H * 2, WORLD_W * 5, WORLD_H * 5);
    this.scale.on('resize', this.applyZoom);
    this.applyZoom();

    // Canvas text uses the pixel font. Once it has loaded, redraw the labels so they don't stay in a fallback font.
    void document.fonts.load(`12px ${CANVAS_FONT}`).then(() => {
      if (this.sys.isActive()) this.render();
    });

    const grid = this.add.graphics().lineStyle(2, COLORS.grid, 1);
    for (let x = 0; x <= GRID_COLS; x++) grid.lineBetween(x * TILE, 0, x * TILE, WORLD_H);
    for (let y = 0; y <= GRID_ROWS; y++) grid.lineBetween(0, y * TILE, WORLD_W, y * TILE);
    this.gridGfx = grid;


    // The border around the playable area: editor-only space. Its edge marks what the player sees.
    const border = this.add.graphics().fillStyle(COLORS.player, 0.12);
    border.fillRect(0, 0, WORLD_W, PLAY_Y);
    border.fillRect(0, PLAY_Y + PLAY_H, WORLD_W, WORLD_H - PLAY_Y - PLAY_H);
    border.fillRect(0, PLAY_Y, PLAY_X, PLAY_H);
    border.fillRect(PLAY_X + PLAY_W, PLAY_Y, WORLD_W - PLAY_X - PLAY_W, PLAY_H);
    border.lineStyle(2, COLORS.grid, 1).strokeRect(PLAY_X, PLAY_Y, PLAY_W, PLAY_H); // same colour and width as the grid lines
    this.borderGfx = border;
    this.objGfx = this.add.graphics();
    this.ghostGfx = this.add.graphics().setAlpha(0.4);
    this.cursorGfx = this.add.graphics().setDepth(10);
    this.focusGfx = this.add.graphics();

    this.cursorKeys = this.input.keyboard!.createCursorKeys();
    // Phaser stops the browser's default for captured keys, which would block spaces and arrows in the
    // level name. Panning still works: it reads the keys' state, not the browser's events.
    this.input.keyboard?.clearCaptures();
    this.input.keyboard?.on('keydown', this.onKey);
    // The layout as it starts is the first state Cmd+Z can return to.
    this.lastState = this.snapshotNow();
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.lastKey = null;
      if (this.tool === 'action') {
        this.pickForAction(p);
        this.showCursor(p);
        return;
      }
      this.paint(p, true);
      this.showCursor(p);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown) this.paint(p, false);
      this.showCursor(p);
    });
    this.input.on('pointerup', () => {
      this.lastKey = null;
      this.finishZoneDrag();
      this.finishMarquee();
      this.cursorGfx.clear();
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, dx: number, dy: number) => {
      this.left += dx + dy;
      this.placeCamera();
    });

    bus.on('tool', this.setTool);
    bus.on('updateSelected', this.updateSelected);
    bus.on('updateZone', this.updateZone);
    bus.on('updateGroup', this.updateGroup);
    bus.on('updateDoor', this.updateDoor);
    bus.on('groupSelected', this.groupSelected);
    bus.on('ungroupSelected', this.ungroupSelected);
    bus.on('deleteSelected', this.deleteSelected);
    bus.on('clearAll', this.clearAll);
    bus.on('deselect', this.deselect);
    bus.on('toggleLayer', this.toggleLayer);
    // Unsubscribe when the scene goes away. Phaser does not always emit SHUTDOWN when the game is destroyed,
    // so DESTROY is handled too; otherwise a remounted editor would call into this dead scene.
    const unsubscribe = () => {
      this.scale.off('resize', this.applyZoom);
      bus.off('tool', this.setTool);
      bus.off('updateSelected', this.updateSelected);
      bus.off('updateZone', this.updateZone);
      bus.off('updateGroup', this.updateGroup);
      bus.off('updateDoor', this.updateDoor);
      bus.off('groupSelected', this.groupSelected);
      bus.off('ungroupSelected', this.ungroupSelected);
      bus.off('deleteSelected', this.deleteSelected);
      bus.off('clearAll', this.clearAll);
      bus.off('deselect', this.deselect);
      bus.off('toggleLayer', this.toggleLayer);
      this.input.keyboard?.off('keydown', this.onKey);
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    this.events.once(Phaser.Scenes.Events.DESTROY, unsubscribe);

    this.commit();
  }

  override update() {
    this.reportAnchor();
    // Arrow keys pan the map, unless the user is typing in a field.
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    if (this.cursorKeys.left.isDown) this.left -= PAN_SPEED;
    if (this.cursorKeys.right.isDown) this.left += PAN_SPEED;
    this.placeCamera();
  }

  /**
   * Zooms so the whole grid height fills the canvas, with square cells. Only the width scrolls.
   * The camera's left edge is kept in `left`, in world pixels.
   */
  private applyZoom = () => {
    const cam = this.cameras.main;
    cam.setSize(this.scale.width, this.scale.height);
    // Zoom so the whole grid fits in the canvas, in width and height.
    const z = Math.min(this.scale.width / WORLD_W, this.scale.height / WORLD_H);
    cam.setZoom(z, z);
    this.placeCamera();
  };

  /** Puts the camera on the grid: centred when the whole grid fits, otherwise at `left`, clamped. */
  private placeCamera() {
    const cam = this.cameras.main;
    const viewW = cam.width / cam.zoomX;
    const viewH = cam.height / cam.zoomY;
    const left = viewW >= WORLD_W ? (WORLD_W - viewW) / 2 : Math.min(Math.max(this.left, 0), WORLD_W - viewW);
    this.left = left;
    const top = (WORLD_H - viewH) / 2; // the grid always fits in height, so this centres it
    // Phaser centres the zoom, so the view starts this far in from the scroll position.
    const ox = (cam.width - viewW) / 2;
    const oy = (cam.height - viewH) / 2;
    cam.setScroll(left - ox, top - oy);
  }

  // ---- Bus handlers ----

  private setTool = (tool: Tool) => {
    this.tool = tool;
    this.zoneDrag = null;
    this.marquee = null;
    this.actionTrigger = null;
    if (tool === 'action') bus.emit('actionStep', 'Click a trigger first.');
    if (tool !== 'select' && this.selected !== null) {
      this.selected = null;
      this.commit();
    }
  };

  /** Changes the selected object. The patch is validated like a loaded object. */
  private updateSelected = (patch: Partial<Obstacle>) => {
    if (this.selected?.type !== 'object') return;
    const key = this.selected.key;
    const current = this.items.get(key);
    if (!current) return;
    const next = parseObstacle({ ...current, ...patch });
    if (!next) return;
    this.items.set(key, next);
    this.commit();
  };

  /** Switches between layer 1 and layer 2. Objects on the other layer stay where they are, drawn faintly. */
  private toggleLayer = () => {
    this.activeLayer = this.activeLayer === 1 ? 2 : 1;
    bus.emit('layer', this.activeLayer);
    this.commit();
  };

  /** Closes the settings box (Escape). */
  private deselect = () => {
    if (!this.selected) return;
    this.selected = null;
    this.commit();
  };

  /** Renames the selected zone. */
  private updateZone = (patch: { name?: string }) => {
    if (this.selected?.type !== 'zone' || patch.name === undefined) return;
    const id = this.selected.id;
    const name = patch.name.slice(0, 20);
    this.zones = this.zones.map((z) => (z.id === id ? { ...z, name } : z));
    this.commit();
  };

  /** Changes the selected group's settings. */
  private updateGroup = (patch: Partial<BlockGroup>) => {
    if (this.selected?.type !== 'group') return;
    const id = this.selected.id;
    const group = this.groups.find((g) => g.id === id);
    if (!group) return;
    const next = parseBlockGroup({ ...group, ...patch, id });
    if (!next) return;
    this.groups = this.groups.map((g) => (g.id === id ? next : g));
    this.commit();
  };

  /** Changes the exit door's settings. Validated the same way as an object's. */
  private updateDoor = (patch: Partial<Behaviour>) => {
    if (this.selected?.type !== 'door') return;
    this.doorBehaviour = parseDoorBehaviour({ ...this.doorBehaviour, ...patch });
    this.commit();
  };

  /** Tags the selected blocks as one new group. Blocks leave any group they were in. */
  private groupSelected = (name: string) => {
    if (this.selected?.type !== 'multi') return;
    const keys = this.selected.keys.filter((k) => this.items.get(k)?.kind === 'block');
    if (keys.length === 0) return;

    const id = newId('g');
    for (const k of keys) {
      const o = this.items.get(k);
      if (o) this.items.set(k, { kind: 'block', x: o.x, y: o.y, ...layerField(o), group: id, initially: 'visible' });
    }
    const trimmed = name.trim().slice(0, 20);
    const group: BlockGroup = { id, name: trimmed || this.nextGroupName(), initially: 'visible' };
    this.groups = [...this.groups, group];
    this.selected = { type: 'group', id };
    this.commit();
  };

  /** Takes the selected group apart. Its blocks stay, as plain blocks. */
  private ungroupSelected = () => {
    if (this.selected?.type !== 'group') return;
    const id = this.selected.id;
    for (const [k, o] of this.items) {
      if (o.group === id) this.items.set(k, { kind: 'block', x: o.x, y: o.y, ...layerField(o), initially: 'visible' });
    }
    this.selected = null;
    this.commit();
  };

  /** Removes every object, block, zone and group. The start and the exit door stay. */
  private clearAll = () => {
    this.items.clear();
    this.zones = [];
    this.groups = [];
    this.selected = null;
    this.commit();
  };

  private deleteSelected = () => {
    const sel = this.selected;
    if (!sel) return;
    switch (sel.type) {
      case 'object':
        this.items.delete(sel.key);
        break;
      case 'zone':
        this.deleteZone(sel.id);
        break;
      case 'group':
        for (const [k, o] of [...this.items]) if (o.group === sel.id) this.items.delete(k);
        break;
      case 'multi':
        for (const k of sel.keys) this.items.delete(k);
        break;
      case 'door':
        return; // the exit door is always there; it can be moved, not deleted
    }
    this.selected = null;
    this.commit();
  };

  // ---- Zones ----

  private zoneAt(c: Cell): Zone | undefined {
    // Later zones are drawn on top, so they are picked first.
    return [...this.zones]
      .reverse()
      .find((z) => c.x >= z.x && c.x < z.x + z.w && c.y >= z.y && c.y < z.y + z.h);
  }

  /**
   * Removes a zone, and any trigger that pointed at it. Whatever it triggered starts visible,
   * and runs on its own.
   */
  private deleteZone(id: string) {
    this.zones = this.zones.filter((z) => z.id !== id);
    if (this.doorBehaviour.when?.zone === id) {
      this.doorBehaviour = { ...this.doorBehaviour, initially: 'visible' };
      delete this.doorBehaviour.when;
    }
    for (const [key, o] of this.items) {
      if (o.when?.zone !== id) continue;
      const next: Obstacle = { ...o, initially: 'visible' };
      delete next.when;
      this.items.set(key, next);
    }
    this.groups = this.groups.map((g) => {
      if (g.when?.zone !== id) return g;
      const next: BlockGroup = { ...g, initially: 'visible' };
      delete next.when;
      return next;
    });
  }

  private nextZoneName(): string {
    return this.nextName(
      this.zones.map((z) => z.name),
      'Trigger',
      this.zones.length,
    );
  }

  private nextGroupName(): string {
    return this.nextName(
      this.groups.map((g) => g.name),
      'Group',
      this.groups.length,
    );
  }

  /** The first free "Prefix A", "Prefix B", ... name. */
  private nextName(used: string[], prefix: string, fallbackIndex: number): string {
    const taken = new Set(used);
    for (let i = 0; i < 26; i++) {
      const name = `${prefix} ${String.fromCharCode(65 + i)}`;
      if (!taken.has(name)) return name;
    }
    return `${prefix} ${fallbackIndex + 1}`;
  }

  private finishZoneDrag() {
    const d = this.zoneDrag;
    this.zoneDrag = null;
    if (!d) return;
    const zone: Zone = { id: newId('z'), name: this.nextZoneName(), ...boxRect(d) };
    this.zones = [...this.zones, zone];
    this.selected = { type: 'zone', id: zone.id };
    this.commit();
  }

  // ---- Painting and selecting ----

  private cellAt(p: Phaser.Input.Pointer): Cell | null {
    const x = Math.floor(p.worldX / TILE);
    const y = Math.floor(p.worldY / TILE);
    return x >= 0 && y >= 0 && x < GRID_COLS && y < GRID_ROWS ? { x, y } : null;
  }

  private isSpecial(c: Cell) {
    const at = (a: Cell) => a.x === c.x && a.y === c.y;
    return at(this.start) || at(this.door);
  }

  /** A new object, with its defaults filled in the same way as a loaded one. */
  private makeObstacle(cell: Cell): Obstacle {
    const kind = this.tool === 'select' || this.tool === 'zone' || this.tool === 'action' || this.tool === 'start' || this.tool === 'door' || this.tool === 'erase' ? 'block' : this.tool;
    const raw: Record<string, unknown> = {
      ...newBehaviour(kind),
      kind,
      x: cell.x,
      y: cell.y,
      ...(this.activeLayer === 2 ? { layer: 2 } : {}),
    };
    return parseObstacle(raw) ?? { kind: 'block', x: cell.x, y: cell.y, initially: 'visible' };
  }

  private paint(p: Phaser.Input.Pointer, fresh: boolean) {
    if (this.tool === 'action') return; // the Action tool only picks, it never paints
    const cell = this.cellAt(p);
    if (!cell) return;
    const key = keyFor(cell.x, cell.y, this.activeLayer);
    const erase = p.rightButtonDown() || this.tool === 'erase';

    if (this.tool === 'zone' && !erase) {
      if (fresh) this.zoneDrag = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y };
      else if (this.zoneDrag) {
        this.zoneDrag.x1 = cell.x;
        this.zoneDrag.y1 = cell.y;
      }
      return;
    }

    if (this.tool === 'select' && !erase) {
      if (fresh) this.marquee = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y, add: shiftHeld(p) };
      else if (this.marquee) {
        this.marquee.x1 = cell.x;
        this.marquee.y1 = cell.y;
      }
      return;
    }

    if (!fresh && key === this.lastKey) return;
    if (!fresh && !erase && !DRAGGABLE.has(this.tool)) return;
    this.lastKey = key;

    if (erase) {
      const hit = this.keyAt(cell);
      if (hit !== undefined) {
        this.items.delete(hit);
      } else if (fresh) {
        // Clicking an empty cell inside a zone erases the zone.
        const zone = this.zoneAt(cell);
        if (!zone) return;
        this.deleteZone(zone.id);
      } else {
        return;
      }
    } else if (this.tool === 'start' || this.tool === 'door') {
      if (!inPlay(cell)) return; // the start and the door must be where the player can reach
      const other = this.tool === 'start' ? this.door : this.start;
      if (other.x === cell.x && other.y === cell.y) return;
      if (this.tool === 'start') this.start = cell;
      else this.door = cell;
      this.items.delete(keyFor(cell.x, cell.y, 1));
      this.items.delete(keyFor(cell.x, cell.y, 2));
    } else if (!this.isSpecial(cell)) {
      this.items.set(key, this.makeObstacle(cell));
    } else {
      return;
    }

    this.commit();
  }

  /**
   * The Action tool: first a trigger, then the object or block group it moves. When the hero enters the trigger,
   * the object's movement starts. Several actions can be made in a row; Esc ends the tool.
   */
  private pickForAction(p: Phaser.Input.Pointer) {
    const cell = this.cellAt(p);
    if (!cell) return;
    if (this.actionTrigger === null) {
      const zone = this.zoneAt(cell);
      if (!zone) {
        bus.emit('actionStep', 'Click a trigger first. Esc cancels.');
        return;
      }
      this.actionTrigger = zone.id;
      bus.emit('actionStep', `Trigger "${zone.name}" chosen. Now click the object it should move.`);
      return;
    }

    const key = this.pickKey(cell);
    const o = key !== undefined ? this.items.get(key) : undefined;
    if (!o || key === undefined) {
      bus.emit('actionStep', 'Click an object or a block group. Esc cancels.');
      return;
    }
    const when = { zone: this.actionTrigger, on: 'enter' as const };
    if (o.group !== undefined) {
      const group = this.groups.find((g) => g.id === o.group);
      if (group) this.groups = this.groups.map((g) => (g.id === group.id ? (parseBlockGroup({ ...group, when }) ?? g) : g));
    } else {
      const next = parseObstacle({ ...o, when });
      if (next) this.items.set(key, next);
    }
    this.actionTrigger = null;
    this.commit();
    const moves = movementOf(o.group !== undefined ? (this.groups.find((g) => g.id === o.group) ?? o) : o) !== null;
    bus.emit(
      'actionStep',
      moves
        ? 'Action set. Click a trigger for the next action, or press Esc.'
        : 'Action set, but this object does not move yet. Give it a distance in its settings.',
    );
  }

  /** The key of the object shown on a cell in a layer: one placed there, or one lowered into it from above. */
  private keyAt(c: Cell, layer: Layer = this.activeLayer): string | undefined {
    const own = keyFor(c.x, c.y, layer);
    if (this.items.has(own)) return own;
    const above = keyFor(c.x, c.y - 1, layer);
    return this.items.get(above)?.lower ? above : undefined;
  }

  /** Picks an object for selecting: the active layer first, then the other layer. */
  private pickKey(c: Cell): string | undefined {
    const other: Layer = this.activeLayer === 1 ? 2 : 1;
    return this.keyAt(c) ?? this.keyAt(c, other);
  }

  /** A plain click: select the object, its group, or the zone under the cell. */
  private selectAt(cell: Cell) {
    const key = this.pickKey(cell);
    const o = key !== undefined ? this.items.get(key) : undefined;
    if (o?.group) {
      this.selected = { type: 'group', id: o.group };
    } else if (o && key !== undefined) {
      this.selected = { type: 'object', key };
    } else if (cell.x === this.door.x && cell.y === this.door.y) {
      this.selected = { type: 'door' };
    } else {
      const zone = this.zoneAt(cell);
      this.selected = zone ? { type: 'zone', id: zone.id } : null;
    }
    this.commit();
  }

  /** Shift+click: add a block to the multi-selection, or take it out again. */
  private toggleInSelection(key: string) {
    const current = this.selected?.type === 'multi' ? this.selected.keys : [];
    const keys = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    this.selected = keys.length > 0 ? { type: 'multi', keys } : null;
    this.commit();
  }

  /** Ends a drag in the select tool: a single click selects, a larger box selects the blocks in it. */
  private finishMarquee() {
    const m = this.marquee;
    this.marquee = null;
    if (!m) return;
    const b = boxRect(m);
    if (b.w === 1 && b.h === 1) {
      const key = keyFor(b.x, b.y, this.activeLayer);
      if (m.add && this.items.get(key)?.kind === 'block') this.toggleInSelection(key);
      else this.selectAt({ x: b.x, y: b.y });
      return;
    }
    const inBox = [...this.items.entries()]
      .filter(([, o]) => o.kind === 'block' && layerOf(o) === this.activeLayer && o.x >= b.x && o.x < b.x + b.w && o.y >= b.y && o.y < b.y + b.h)
      .map(([k]) => k);
    const previous = m.add && this.selected?.type === 'multi' ? this.selected.keys : [];
    const keys = [...new Set([...previous, ...inBox])];
    this.selected = keys.length > 0 ? { type: 'multi', keys } : null;
    this.commit();
  }

  /** Tells the page where the selection is, so its floating box can follow it. Sent only when it moves. */
  private reportAnchor() {
    const r = this.selectionWorldRect();
    const anchor = r ? this.toScreen(r) : null;
    const key = anchor ? `${anchor.left},${anchor.top},${anchor.right},${anchor.bottom}` : '';
    if (key === this.lastAnchor) return;
    this.lastAnchor = key;
    bus.emit('anchor', anchor);
  }

  /** The world rectangle around the current selection, or null when nothing is selected. */
  private selectionWorldRect(): Box | null {
    const sel = this.selected;
    if (!sel) return null;
    if (sel.type === 'door') return CELL_BOX(this.door);
    if (sel.type === 'zone') {
      const z = this.zones.find((zone) => zone.id === sel.id);
      return z ? { l: z.x * TILE, t: z.y * TILE, r: (z.x + z.w) * TILE, b: (z.y + z.h) * TILE } : null;
    }
    const keys =
      sel.type === 'object' ? [sel.key] : sel.type === 'group' ? this.groupKeys(sel.id) : sel.type === 'multi' ? sel.keys : [];
    const cells = keys.flatMap((k) => {
      const o = this.items.get(k);
      return o ? [shownCell(o)] : [];
    });
    if (cells.length === 0) return null;
    return {
      l: Math.min(...cells.map((c) => c.x)) * TILE,
      t: Math.min(...cells.map((c) => c.y)) * TILE,
      r: (Math.max(...cells.map((c) => c.x)) + 1) * TILE,
      b: (Math.max(...cells.map((c) => c.y)) + 1) * TILE,
    };
  }

  /** Converts a world rectangle to CSS pixels, relative to the element the canvas sits in. */
  private toScreen(r: Box): Anchor {
    const cam = this.cameras.main;
    const o = cam.getWorldPoint(0, 0);
    const ux = cam.getWorldPoint(1, 0).x - o.x; // world units per game pixel
    const uy = cam.getWorldPoint(0, 1).y - o.y;
    const canvas = this.game.canvas;
    const cr = canvas.getBoundingClientRect();
    const pr = canvas.parentElement!.getBoundingClientRect();
    const k = cr.width / this.scale.gameSize.width; // game pixels to CSS pixels
    const x0 = cr.left - pr.left;
    const y0 = cr.top - pr.top;
    return {
      left: x0 + ((r.l - o.x) / ux) * k,
      right: x0 + ((r.r - o.x) / ux) * k,
      top: y0 + ((r.t - o.y) / uy) * k,
      bottom: y0 + ((r.b - o.y) / uy) * k,
    };
  }

  private showCursor(p: Phaser.Input.Pointer) {
    const g = this.cursorGfx;
    g.clear();
    if (this.zoneDrag) {
      const b = boxRect(this.zoneDrag);
      g.fillStyle(COLORS.solid, 0.2).fillRect(b.x * TILE, b.y * TILE, b.w * TILE, b.h * TILE);
      g.lineStyle(2, COLORS.solid, 0.8).strokeRect(b.x * TILE, b.y * TILE, b.w * TILE, b.h * TILE);
      return;
    }
    if (this.marquee) {
      const b = boxRect(this.marquee);
      g.fillStyle(COLORS.player, 0.08).fillRect(b.x * TILE, b.y * TILE, b.w * TILE, b.h * TILE);
      g.lineStyle(2, COLORS.player, 0.7).strokeRect(b.x * TILE, b.y * TILE, b.w * TILE, b.h * TILE);
      return;
    }
    const cell = this.cellAt(p);
    if (cell) g.lineStyle(2, COLORS.player, 0.9).strokeRect(cell.x * TILE, cell.y * TILE, TILE, TILE);
  }

  // ---- Drawing ----

  /** Saves a change: drops what no longer exists from the selection, and groups with no blocks. */
  private commit() {
    this.sanitize();
    // The state before this change is what Cmd+Z goes back to.
    const now = this.snapshotNow();
    if (now !== this.lastState) {
      if (this.lastState) this.undoStack.push(this.lastState);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.lastState = now;
    }
    this.render();
    this.emitLayout();
    this.emitSelection();
  }

  private snapshotNow(): string {
    return JSON.stringify({
      start: this.start,
      door: this.door,
      doorBehaviour: this.doorBehaviour,
      items: [...this.items.entries()],
      zones: this.zones,
      groups: this.groups,
    });
  }

  private restore(json: string) {
    const s = JSON.parse(json) as {
      start: Cell;
      door: Cell;
      doorBehaviour?: Behaviour;
      items: [string, Obstacle][];
      zones: Zone[];
      groups: BlockGroup[];
    };
    this.start = s.start;
    this.door = s.door;
    this.doorBehaviour = parseDoorBehaviour(s.doorBehaviour);
    this.items = new Map(s.items);
    this.zones = s.zones;
    this.groups = s.groups;
    this.selected = null;
    this.lastState = json;
    this.render();
    this.emitLayout();
    this.emitSelection();
  }

  private undo() {
    const previous = this.undoStack.pop();
    if (previous === undefined) return;
    this.redoStack.push(this.snapshotNow());
    this.restore(previous);
  }

  private redo() {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(this.snapshotNow());
    this.restore(next);
  }

  /** Cmd/Ctrl+Z undoes, Cmd/Ctrl+Shift+Z or Ctrl+Y redoes, and D deletes the selected object. Typing in a field is left alone. */
  private onKey = (e: KeyboardEvent) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '')) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      this.redo();
    } else if (!mod && !e.altKey && key === 'd') {
      const sel = this.selected;
      if (sel?.type === 'object' || sel?.type === 'group' || sel?.type === 'multi') this.deleteSelected();
    }
  };

  private sanitize() {
    const grouped = new Set<string>();
    for (const o of this.items.values()) if (o.group) grouped.add(o.group);
    this.groups = this.groups.filter((g) => grouped.has(g.id));

    const sel = this.selected;
    if (!sel) return;
    let valid = true;
    switch (sel.type) {
      case 'object':
        valid = this.items.has(sel.key);
        break;
      case 'zone':
        valid = this.zones.some((z) => z.id === sel.id);
        break;
      case 'group':
        valid = this.groups.some((g) => g.id === sel.id);
        break;
      case 'multi': {
        const keys = sel.keys.filter((k) => this.items.get(k)?.kind === 'block');
        this.selected = keys.length > 0 ? { type: 'multi', keys } : null;
        return;
      }
    }
    if (!valid) this.selected = null;
  }

  private groupKeys(id: string): string[] {
    return [...this.items.entries()].filter(([, o]) => o.group === id).map(([k]) => k);
  }

  private render() {
    const g = this.objGfx;
    const ghost = this.ghostGfx;
    const focusLayer = this.focusGfx;
    g.clear();
    ghost.clear();
    focusLayer.clear();
    for (const l of this.labels) l.destroy();
    this.labels = [];
    this.connections.clear();

    // Selecting an object or a block group fades everything else in the viewport.
    const chosen = this.selected;
    const focusKey = chosen?.type === 'object' ? chosen.key : undefined;
    const focusGroup = chosen?.type === 'group' ? chosen.id : undefined;
    const focusDoor = chosen?.type === 'door';
    const dim = focusKey !== undefined || focusGroup !== undefined || focusDoor;
    const faded = (focused: boolean) => (dim && !focused ? 0.4 : 1);
    this.gridGfx.setAlpha(faded(false));
    this.borderGfx.setAlpha(faded(false));
    g.setAlpha(faded(false));

    // Zones first, so objects are drawn over them.
    for (const z of this.zones) {
      g.fillStyle(COLORS.player, 0.08).fillRect(z.x * TILE, z.y * TILE, z.w * TILE, z.h * TILE);
      g.lineStyle(2, COLORS.player, 0.5).strokeRect(z.x * TILE, z.y * TILE, z.w * TILE, z.h * TILE);
      // The bolt sits in the trigger's first cell (top left).
      const bolt = this.add.image(z.x * TILE + TILE / 2, z.y * TILE + TILE / 2, TRIGGER_BOLT).setDisplaySize(TILE * 0.6, TILE * 0.6);
      this.labels.push(bolt);
    }

    // Objects: drawn as they start. Hidden or acting ones are faint, with their end state beside them.
    for (const [key, o] of this.items) {
      if (o.group !== undefined) continue; // drawn with their group below
      const focused = key === focusKey;
      const faint = o.initially === 'invisible' || layerOf(o) !== this.activeLayer;
      const layer = focused ? focusLayer : faint ? ghost : g;
      this.drawObstacle(layer, o);
      if (movementOf(o) !== null) {
        const c = shownCell(o);
        this.drawGear(layer, (c.x + 0.5) * TILE, (c.y + 0.5) * TILE);
      }
      if (hasBehaviour(o)) {
        const link = this.drawEndState(focused ? focusLayer : ghost, [CELL_BOX(shownCell(o))], o);
        if (link) this.connections.set(`o:${key}`, link);
      }
      this.drawTrigger(o);
    }

    // Groups: their blocks, and a faint picture of where they end up, and their name.
    for (const group of this.groups) {
      const members = this.groupKeys(group.id)
        .map((k) => this.items.get(k))
        .filter((o): o is Obstacle => o !== undefined);
      if (members.length === 0) continue;
      const faint = group.initially === 'invisible' || (members.length > 0 && layerOf(members[0]) !== this.activeLayer);
      const focused = group.id === focusGroup;
      const layer = focused ? focusLayer : faint ? ghost : g;
      for (const o of members) {
        const alpha = faint && !focused ? 0.5 : 1;
        layer.fillStyle(movementOf(group) !== null ? SETTINGS_SOLID : COLORS.solid, alpha).fillRect(o.x * TILE, o.y * TILE, TILE, TILE);
        layer.lineStyle(2, COLORS.grid, alpha).strokeRect(o.x * TILE, o.y * TILE, TILE, TILE); // same border as the grid
        // The end state is drawn once for the whole group, below.
      }
      if (movementOf(group) !== null) {
        const mx = (Math.min(...members.map((o) => o.x)) + Math.max(...members.map((o) => o.x)) + 1) / 2;
        const my = (Math.min(...members.map((o) => o.y)) + Math.max(...members.map((o) => o.y)) + 1) / 2;
        this.drawGear(layer, mx * TILE, my * TILE);
      }
      if (hasBehaviour(group)) {
        const link = this.drawEndState(focused ? focusLayer : ghost, members.map(CELL_BOX), group);
        if (link) this.connections.set(`g:${group.id}`, link);
      }
      if (group.when?.zone) this.drawLine(members[0], group.when.zone);

      const ax = Math.min(...members.map((o) => o.x));
      const ay = Math.min(...members.map((o) => o.y));
      this.labels.push(
        this.add
          .text(ax * TILE, ay * TILE - 20, group.name, {
            fontFamily: CANVAS_FONT,
            fontSize: '12px',
            color: '#ffffff',
            backgroundColor: '#000000',
          })
          .setDepth(6)
          .setAlpha(faded(focused)),
      );
    }

    // Start: a faint player silhouette. Door: the same grey door as in play, faint while it starts hidden.
    g.fillStyle(COLORS.player, 0.5).fillRect(this.start.x * TILE + 12, this.start.y * TILE + 6, 16, 34);
    const d = doorRect(this.door.x, this.door.y);
    const doorBox: Box = { l: d.x, t: d.y, r: d.x + d.w, b: d.y + d.h };
    const doorLayer = focusDoor ? focusLayer : this.doorBehaviour.initially === 'invisible' ? ghost : g;
    drawDoor(doorLayer, d.x, d.y, d.x + d.w, d.y + d.h);
    // Where the door ends up when its action runs, and the line to its trigger zone.
    if (hasBehaviour(this.doorBehaviour)) {
      const link = this.drawEndState(focusDoor ? focusLayer : ghost, [doorBox], this.doorBehaviour);
      if (link) this.connections.set('door', link);
    }
    if (this.doorBehaviour.when?.zone) this.drawLine(this.door, this.doorBehaviour.when.zone);

    // Selection outlines.
    const sel = this.selected;
    if (sel?.type === 'object') {
      this.outlineCell(focusLayer, sel.key);
    } else if (sel?.type === 'zone') {
      const zone = this.zones.find((z) => z.id === sel.id);
      if (zone) g.lineStyle(4, COLORS.player).strokeRect(zone.x * TILE + 2, zone.y * TILE + 2, zone.w * TILE - 4, zone.h * TILE - 4);
    } else if (sel?.type === 'group') {
      for (const k of this.groupKeys(sel.id)) this.outlineCell(focusLayer, k);
    } else if (sel?.type === 'multi') {
      for (const k of sel.keys) this.outlineCell(g, k);
    }

    // The connection lines of the selected object or group, at full strength.
    const shown =
      focusKey !== undefined
        ? this.connections.get(`o:${focusKey}`)
        : focusGroup !== undefined
          ? this.connections.get(`g:${focusGroup}`)
          : focusDoor
            ? this.connections.get('door')
            : undefined;
    if (shown) {
      for (const end of shown.ends) focusLayer.lineStyle(1, 0xffffff, 1).lineBetween(shown.from.x, shown.from.y, end.x, end.y);
    }

  }

  /** Where an object or block ends up when its action has run its full length. */
  private drawEndState(g: Phaser.GameObjects.Graphics, bases: Box[], b: Behaviour): Link | null {
    const m = movementOf(b);
    if (!m || m.should === 'appear' || removesOutright(m.should, m.cells)) return null;
    const { boxes, gone } = placePieces(bases, m.should, m.how, m.cells * TILE);
    if (gone) return null;
    // The centre of the object itself (for a block group, of all its blocks together).
    const from: Point = {
      x: (Math.min(...bases.map((k) => k.l)) + Math.max(...bases.map((k) => k.r))) / 2,
      y: (Math.min(...bases.map((k) => k.t)) + Math.max(...bases.map((k) => k.b))) / 2,
    };
    const ends: Point[] = [];
    for (const box of boxes) {
      g.fillStyle(COLORS.solid, 0.25).fillRect(box.l, box.t, box.r - box.l, box.b - box.t);
      g.lineStyle(2, 0xffffff, 1);
      dashedRect(g, box.l, box.t, box.r - box.l, box.b - box.t);
      ends.push({ x: (box.l + box.r) / 2, y: (box.t + box.b) / 2 });
    }
    return { from, ends };
  }

  /** A line from an object to the trigger that starts it, drawn in full colour so the link is easy to see. */
  private drawTrigger(o: Obstacle) {
    if (o.when?.zone) this.drawLine(shownCell(o), o.when.zone);
  }

  /** A small cog at the centre of an object (or block group): it marks one that has movement set. */
  private drawGear(g: Phaser.GameObjects.Graphics, cx: number, cy: number) {
    g.fillStyle(COLORS.player, 1).fillCircle(cx, cy, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.fillCircle(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8, 2.4);
    }
    g.fillStyle(0x000000, 1).fillCircle(cx, cy, 2.8);
  }

  private drawLine(o: Cell, zoneId: string) {
    const zone = this.zones.find((z) => z.id === zoneId);
    if (!zone) return;
    const from = { x: o.x * TILE + TILE / 2, y: o.y * TILE + TILE / 2 };
    const to = { x: (zone.x + zone.w / 2) * TILE, y: (zone.y + zone.h / 2) * TILE };
    const g = this.objGfx;
    g.lineStyle(2, COLORS.player, 0.9).lineBetween(from.x, from.y, to.x, to.y);
    g.fillStyle(COLORS.player, 0.9).fillCircle(from.x, from.y, 4);
    g.fillStyle(COLORS.player, 0.9).fillCircle(to.x, to.y, 4);
  }

  private outlineCell(g: Phaser.GameObjects.Graphics, key: string) {
    const o = this.items.get(key);
    if (!o) return;
    const c = shownCell(o);
    g.lineStyle(3, COLORS.player).strokeRect(c.x * TILE + 1, c.y * TILE + 1, TILE - 2, TILE - 2);
  }

  private drawObstacle(g: Phaser.GameObjects.Graphics, o: Obstacle) {
    const c = shownCell(o);
    const x = c.x * TILE;
    const y = c.y * TILE;
    switch (o.kind) {
      case 'block':
        g.fillStyle(movementOf(o) !== null ? SETTINGS_SOLID : COLORS.solid).fillRect(x, y, TILE, TILE);
        g.lineStyle(2, COLORS.grid).strokeRect(x, y, TILE, TILE); // same border as the grid
        break;
      case 'spikes':
        drawSpikes(g, x, y);
        break;
      case 'small-spike':
        drawSmallSpikes(g, x, x + TILE, y + TILE);
        break;
      case 'coin':
        drawCoin(g, x + TILE / 2, y + TILE / 2, TILE * 0.28);
        break;
      case 'spring':
        drawSpring(g, x, y);
        break;
      case 'lifter': {
        // One way: sits on the top edge of its cell.
        for (const p of LIFTER_PARTS) g.fillStyle(COLORS.secondary).fillRect(x + p.ox, y, p.w, LIFTER_H);
        break;
      }
      case 'axe':
        drawAxe(g, x + TILE / 2, y + TILE / 2, AXE_RADIUS);
        break;
    }
  }

  // ---- Reporting ----

  private emitLayout() {
    const layout: Layout = {
      start: this.start,
      door: this.door,
      doorBehaviour: this.doorBehaviour,
      objects: [...this.items.values()],
      zones: [...this.zones],
      groups: [...this.groups],
    };
    bus.emit('layout', layout);
  }

  private emitSelection() {
    const sel = this.selected;
    let out: Selection = null;
    if (sel?.type === 'object') {
      const obstacle = this.items.get(sel.key);
      if (obstacle) out = { type: 'object', obstacle };
    } else if (sel?.type === 'zone') {
      const zone = this.zones.find((z) => z.id === sel.id);
      if (zone) out = { type: 'zone', zone };
    } else if (sel?.type === 'group') {
      const group = this.groups.find((g) => g.id === sel.id);
      if (group) out = { type: 'group', group, cells: this.groupKeys(group.id).length };
    } else if (sel?.type === 'door') {
      out = { type: 'door', behaviour: this.doorBehaviour };
    } else if (sel?.type === 'multi') {
      out = { type: 'multi', count: sel.keys.length };
    }
    bus.emit('selection', out);
  }
}
