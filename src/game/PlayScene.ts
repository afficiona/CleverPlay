import Phaser from 'phaser';
import { bus, type GameState } from './bus';
import {
  collidesOf,
  deadlyOf,
  movementOf,
  KIND_LABELS,
  TILE,
  shownCell,
  PLAY_H,
  PLAY_W,
  PLAY_X,
  PLAY_Y,
  type Behaviour,
  type Cell,
  type Level,
  type Obstacle,
  type ObstacleKind,
  layerOf,
  type Layer,
} from './format';
import { placePieces, removesOutright, speedPx, type Box } from './motion';
import { playCoin, playDeath, playJump, playShuffle, playWin } from './sfx';
import { COLORS, LIFTER_H, LIFTER_PARTS, blockRuns, doorRect, drawAxe, drawCoin, drawSmallSpikes, drawSpikesAcross, drawSpring } from './render';

export const GRAVITY = 1400;

/** Where the character sits across the view, as a fraction of its width: 0 is the left edge, 0.5 the centre. */
const HERO_SCREEN_FRACTION = 0.3;

/** The character's jump clears this many cells. */
const JUMP_CELLS = 1.3;
const WALK_SPEED = 260; // px/s on the ground
const AIR_SPEED = 260;  // px/s sideways in the air
/** A spring launches the character this many cells high. */
/** The door SVG's frame ends 6px above its bottom edge; this drops the picture so the frame sits on the floor. */
const DOOR_IMAGE_DROP = 5;
const SPRING_CELLS = 5;
/** px the spring bar rises on impact, for SPRING_RAISE_MS, and then goes back to its height. */
const SPRING_RAISE = 5;
/** Move bounce: how long it waits at its far point before sliding back. */
const BOUNCE_BACK_S = 0.3;
const SPRING_RAISE_MS = 500;
/** A fall that clips a block's top corner by at most this many px slides off it instead of landing. */
const CORNER_PX = 4;

const GROUND_ACCEL = 1600; // px/s²
const GROUND_DECEL = 1800;
const AIR_ACCEL = 1000;
// Pressing the other way in the air turns the character around quickly, so it can come back mid-jump.
const AIR_REVERSE_ACCEL = 4000;
const AIR_DECEL = 500;
const AXE_RADIUS = 18;     // one cell across
const AXE_HIT_RADIUS = 12;
/** How far a deadly solid's danger zone reaches past its edges, so touching it counts. */
const TOUCH_PX = 3;
const SPIKE_HEIGHT = 12;   // px: the deadly part of a spike strip
const SMALL_SPIKE_HEIGHT = 7; // px: the deadly part of a small spike strip
const COIN_RADIUS = TILE * 0.28; // px: a coin's drawn radius
const COYOTE_MS = 90;      // jump still allowed briefly after leaving a ledge
const JUMP_BUFFER_MS = 120; // jump pressed slightly early still counts
const RESPAWN_MS = 700;
const NEVER = -1e9;

type Body = Phaser.Physics.Arcade.Body;
type StaticBody = Phaser.Physics.Arcade.StaticBody;
type Placeable = Phaser.GameObjects.Rectangle | Phaser.GameObjects.Zone;

/**
 * The character falls this many times faster than the world's GRAVITY, so jumps feel snappy.
 * Jump heights stay the same: the launch speed is worked out with the same total gravity.
 */
const FALL_BOOST = 1.6;
const CHARACTER_GRAVITY = GRAVITY * FALL_BOOST;

/** Launch speed (px/s) that reaches a height, under the character's gravity. */
function launchSpeed(heightPx: number): number {
  return Math.sqrt(2 * CHARACTER_GRAVITY * heightPx);
}

/** Switches an object's physics body on or off. Disabled bodies take no part in collisions or overlaps. */
function setBodyOn(obj: Phaser.GameObjects.GameObject, on: boolean) {
  (obj as unknown as { body: Body | StaticBody }).body.enable = on;
}

function bodyOn(obj: Phaser.GameObjects.GameObject): boolean {
  return (obj as unknown as { body: Body | StaticBody }).body.enable;
}

/** Whether two boxes overlap by more than an edge. */
function boxesOverlap(a: Box, b: Box): boolean {
  return a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
}

/** The edges of a centred object, in world pixels. */
function edges(r: Placeable) {
  return { l: r.x - r.width / 2, r: r.x + r.width / 2, t: r.y - r.height / 2, b: r.y + r.height / 2 };
}

function solidBox(r: Placeable): Phaser.Geom.Rectangle {
  const e = edges(r);
  return new Phaser.Geom.Rectangle(e.l, e.t, e.r - e.l, e.b - e.t);
}

/**
 * Puts a static object (a solid, or a hazard) into a box: its drawing and its collision move together.
 * A zero-width box keeps a sliver of size, so the body stays valid while it is collapsed.
 */
function setBox(obj: Placeable, l: number, t: number, w: number, h: number) {
  const sw = Math.max(w, 0.5);
  const sh = Math.max(h, 0.5);
  obj.setSize(sw, sh);
  const body = obj.body as StaticBody;
  body.setSize(sw, sh);
  body.reset(l + w / 2, t + h / 2);
}

/** One drawn part of an object or group: a solid, a spike strip, an axe, or a spring. */
interface Piece {
  kind: ObstacleKind | 'door';
  thing: Thing;
  now: Box;     // where it is drawn right now
  base: Box;                                                      // where it sits at rest
  rect: Phaser.GameObjects.Rectangle | null;                      // solid: pushes and carries the character
  hazard: Phaser.GameObjects.Zone | Phaser.GameObjects.Arc | null; // touching it is deadly
  goal: Phaser.GameObjects.Zone | null;                           // touching it wins (the exit door)
  gfx: Phaser.GameObjects.Graphics | null;                        // drawing: a solid's fill, spikes, springs
  fill: number | null;                                            // a solid's colour, drawn by gfx
  image: Phaser.GameObjects.Image | null;                         // the exit door's picture
  spinner: Phaser.GameObjects.Container | null;                   // drawing for an axe
  on: boolean;                                                    // shown and physical right now
  // Set each frame when the piece moved: how far each edge moved, and how far its top surface moved.
  moveL: number;
  moveR: number;
  moveT: number;
  moveB: number;
  rideDx: number;
  rideDy: number;
}

/** An object, or a block group: its pieces, and how far along its behaviour it is. */
interface Thing {
  name: string;
  behaviour: Behaviour;
  pieces: Piece[];
  max: number;      // px: the full distance of its action
  p: number;        // px: how far along its action it is
  dir: 1 | -1;      // without a trigger: which way it is going
  target: number;   // with a trigger: how far it is heading
  visible: boolean; // shown now: from the start, or once its trigger has fired
  layer: Layer;
  covered: boolean; // layer 2 only: a layer 1 object is over it now, so it is hidden and does not collide
  fired: boolean;   // its trigger has fired this attempt
  wait: number;     // s: time left before its action starts (its delay)
  back: number;     // Move bounce: s left before it slides back (-1: not yet reached its far point)
  dirty: boolean;   // its pieces need to be put in place
  collected: boolean; // a coin the hero has picked up this run
  moving: boolean; // it was moving last frame, so a new move can be told apart
}

function noMove() {
  return { moveL: 0, moveR: 0, moveT: 0, moveB: 0, rideDx: 0, rideDy: 0 };
}

function clearMove(c: Piece) {
  Object.assign(c, noMove());
}

/** Whether an object has any behaviour, so it is not just a plain block. */
function hasBehaviour(b: Behaviour): boolean {
  // Anything with its own settings is drawn and played as its own object, not merged into the plain blocks.
  return (
    b.initially === 'invisible' ||
    b.collides === false ||
    b.deadly === true ||
    movementOf(b) !== null ||
    b.when !== undefined
  );
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

const SPRITE = 'adventurer';
const SPRITE_SIZE = 32;
/** Where the feet sit in the frame, as a fraction of its height (row 30 of 32). */
/** How much bigger the character is drawn than its 32px frame. */
const PLAYER_SCALE = 1.3;
/**
 * The origin that keeps the feet on the old floor line (11 px below the sprite's centre) at this scale.
 * Feet are on row 30 of the frame: 30 * scale - origin * 32 * scale = 11.
 */
const FEET_ORIGIN = (30 * PLAYER_SCALE - 11) / (32 * PLAYER_SCALE);
/** Frame numbers in the sheet: row 0 holds poses, row 1 the walk cycle. */
const FRAME = { idle: 1, jump: 2, victoryStart: 3, walkStart: 8 };

/** Plays one level from a shared link. Restarting re-runs create(), so per-attempt state is reset there. */
export class PlayScene extends Phaser.Scene {
  private readonly level: Level;
  private player!: Phaser.Physics.Arcade.Sprite;
  private startPos = { x: 0, y: 0 };
  private jumpVelocity = 0;   // px/s, launch speed of a normal jump
  private springVelocity = 0; // px/s, launch speed of a spring

  private things: Thing[] = [];
  private carriers: Piece[] = []; // every piece with a solid body
  private solidRects: Phaser.GameObjects.Rectangle[] = [];
  private plainBoxes: Box[] = []; // the merged runs of plain layer 1 blocks, which never move
  private hazards: (Phaser.GameObjects.Zone | Phaser.GameObjects.Arc)[] = [];
  private zoneRects = new Map<string, Phaser.Geom.Rectangle>();
  private insideZones = new Set<string>(); // zones the character was inside last frame
  private springLift = 0; // px the spring bar is raised right now
  private springLiftUntil = 0; // time when the raise ends
  private jumpedThisFrame = false; // the character jumped this frame (not a spring launch)
  private wasOnSpring = false;
  private lastVy = 0; // px/s the character had at the end of the last frame, before this frame's collisions
  private goals: Phaser.GameObjects.Zone[] = []; // the exit door's overlap area, only live while the door is shown
  private coins: { zone: Phaser.GameObjects.Zone; thing: Thing }[] = []; // coins the hero can pick up

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;
  private keyR!: Phaser.Input.Keyboard.Key;

  private dead = false;
  private won = false;
  private ownVx = 0; // the character's own horizontal speed, excluding any ride
  private furthest = 0;
  private lastPct = -1;
  private lastGroundedAt = NEVER;
  private jumpPressedAt = NEVER;

  constructor(level: Level) {
    super('play');
    this.level = level;
  }

  private get pb(): Body {
    return this.player.body as Body;
  }

  create() {
    this.dead = false;
    this.won = false;
    this.ownVx = 0;
    this.furthest = 0;
    this.lastPct = -1;
    this.lastGroundedAt = NEVER;
    this.jumpPressedAt = NEVER;

    const jumpHeight = JUMP_CELLS * TILE;
    this.jumpVelocity = launchSpeed(jumpHeight);
    this.springVelocity = launchSpeed(SPRING_CELLS * TILE);

    this.createAnimations();
    this.cameras.main.setBackgroundColor(COLORS.background);
    this.buildLevel();
    this.createPlayer();
    this.setupInput();

    // The walls and the camera stop at the playable area. The border around it is out of reach.
    this.physics.world.setBounds(PLAY_X, PLAY_Y - 400, PLAY_W, PLAY_H + 1000);
    this.cameras.main.setBounds(PLAY_X, PLAY_Y, PLAY_W, PLAY_H);
    // The level fills the height of the level area; the view follows the character across it.
    this.cameras.main.setZoom(this.cameras.main.height / PLAY_H);

    bus.on('restart', this.restartLevel);
    // Unsubscribe when the scene goes away. Phaser does not always emit SHUTDOWN when the game is destroyed.
    const unsubscribe = () => bus.off('restart', this.restartLevel);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    this.events.once(Phaser.Scenes.Events.DESTROY, unsubscribe);

    this.emitState();
  }

  // ---- Setup ----

  /** Loads the protagonist sheet. Frames are 32x32; see public/sprites/adventurer.json. */
  preload() {
    this.load.spritesheet(SPRITE, '/sprites/adventurer-light.png', { frameWidth: SPRITE_SIZE, frameHeight: SPRITE_SIZE });
    this.load.svg('exit-door', '/door.svg', { width: 56, height: 56 });
  }

  private createAnimations() {
    if (this.anims.exists('walk')) return; // animations are global, so make them once
    this.anims.create({
      key: 'walk',
      frames: this.anims.generateFrameNumbers(SPRITE, { start: FRAME.walkStart, end: FRAME.walkStart + 5 }),
      frameRate: 10,
      repeat: -1,
    });
    this.anims.create({
      key: 'victory',
      frames: this.anims.generateFrameNumbers(SPRITE, { start: FRAME.victoryStart, end: FRAME.victoryStart + 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private buildLevel() {
    this.things = [];
    this.solidRects = [];
    this.plainBoxes = [];
    this.hazards = [];
    this.goals = [];
    this.coins = [];
    this.insideZones = new Set();
    this.wasOnSpring = false;

    this.zoneRects = new Map();
    for (const z of this.level.zones) {
      this.zoneRects.set(z.id, new Phaser.Geom.Rectangle(z.x * TILE, z.y * TILE, z.w * TILE, z.h * TILE));
    }

    // Layer 2 objects under a layer 1 object are left out. The rest play as one layer.
    const objects = this.level.objects;
    // Plain layer 1 blocks are merged into runs so the physics has fewer bodies. Layer 2 blocks are objects of their own,
    // so a layer 1 block can cover them.
    const plain = (o: Obstacle) => o.kind === 'block' && o.group === undefined && !hasBehaviour(o) && layerOf(o) === 1;
    for (const run of blockRuns(objects.filter(plain))) {
      const rect = this.add.rectangle(
        (run.x + run.w / 2) * TILE,
        (run.y + run.h / 2) * TILE,
        run.w * TILE,
        run.h * TILE,
        COLORS.solid,
      );
      this.physics.add.existing(rect, true);
      this.solidRects.push(rect);
      this.plainBoxes.push({ l: run.x * TILE, t: run.y * TILE, r: (run.x + run.w) * TILE, b: (run.y + run.h) * TILE });
    }

    for (const o of objects) {
      if (o.kind === 'block' && o.group !== undefined) continue; // built with its group
      if (plain(o)) continue;
      this.things.push(this.makeThing(o.name ?? KIND_LABELS[o.kind], o, o.kind, [shownCell(o)], layerOf(o)));
    }
    for (const g of this.level.groups) {
      const members = objects.filter((o) => o.kind === 'block' && o.group === g.id);
      if (members.length > 0) this.things.push(this.makeThing(g.name, g, 'block', members, layerOf(members[0])));
    }

    // The exit door is an object like any other, so its settings, triggers and actions all work the same way.
    this.things.push(this.makeThing('Exit door', this.level.doorBehaviour ?? { initially: 'visible' }, 'door', [this.level.door]));

    this.carriers = this.things.flatMap((t) => t.pieces).filter((p) => p.rect !== null);
    this.refreshCover();
    for (const t of this.things) if (t.dirty) this.apply(t);

    this.startPos = {
      x: this.level.start.x * TILE + TILE / 2,
      y: this.level.start.y * TILE + TILE - 11,
    };
  }

  /** Builds an object or group. Each of its cells gets the pieces for its kind. */
  private makeThing(name: string, behaviour: Behaviour, kind: ObstacleKind | 'door', cells: Cell[], layer: Layer = 1): Thing {
    const thing: Thing = {
      name,
      behaviour,
      pieces: [],
      max: (movementOf(behaviour)?.cells ?? 0) * TILE,
      p: 0,
      dir: 1,
      target: 0,
      visible: behaviour.initially === 'visible',
      layer,
      covered: false,
      fired: false,
      wait: behaviour.when ? 0 : (behaviour.delay ?? 0),
      back: -1,
      dirty: true,
      collected: false,
      moving: false,
    };
    for (const c of cells) this.addPieces(thing, kind, c);
    return thing;
  }

  private addPieces(thing: Thing, kind: ObstacleKind | 'door', c: Cell) {
    const l = c.x * TILE;
    const t = c.y * TILE;
    const r = l + TILE;
    const b = t + TILE;
    const cx = l + TILE / 2;
    const cy = t + TILE / 2;
    const piece = (base: Box, extra: Partial<Piece>): Piece => ({
      kind,
      thing,
      base,
      rect: null,
      hazard: null,
      goal: null,
      gfx: null,
      fill: null,
      image: null,
      spinner: null,
      on: false,
      now: base,
      ...noMove(),
      ...extra,
    });
    // The object's settings: Collision decides whether it has a body the hero hits; Deadly whether touching it kills.
    const settings = thing.behaviour;
    const collides = collidesOf(settings, kind === 'door' ? 'block' : kind);
    const deadly = deadlyOf(settings, kind === 'door' ? 'block' : kind);
    // A body for the box, if it collides.
    const body = (box: Box): Phaser.GameObjects.Rectangle | null => {
      if (!collides) return null;
      const rect = this.add.rectangle((box.l + box.r) / 2, (box.t + box.b) / 2, box.r - box.l, box.b - box.t, 0, 0);
      this.physics.add.existing(rect, true); // static body, moved by apply()
      this.solidRects.push(rect);
      return rect;
    };
    // A danger zone over the box, if it is deadly.
    const danger = (box: Box): Phaser.GameObjects.Zone | null => {
      if (!deadly) return null;
      const zone = this.add.zone((box.l + box.r) / 2, (box.t + box.b) / 2, box.r - box.l, box.b - box.t);
      this.physics.add.existing(zone, true);
      this.hazards.push(zone);
      return zone;
    };
    // A solid is drawn by its gfx in its colour (no fill for springs, which draw their own bar).
    const solid = (box: Box, fill: number | null): Piece =>
      piece(box, { rect: body(box), fill, gfx: this.add.graphics(), hazard: danger(box) });

    switch (kind) {
      case 'block':
        thing.pieces.push(solid({ l, t, r, b }, COLORS.solid));
        break;
      case 'lifter': {
        // One way: sits on the top edge of its cell.
        const originTop = t;
        for (const p of LIFTER_PARTS) {
          thing.pieces.push(solid({ l: l + p.ox, t: originTop, r: l + p.ox + p.w, b: originTop + LIFTER_H }, COLORS.secondary));
        }
        break;
      }
      case 'spikes': {
        // The spikes are the strip along the bottom of the cell; their body and danger cover that strip.
        const strip = { l, t: b - SPIKE_HEIGHT, r, b };
        thing.pieces.push(piece(strip, { rect: body(strip), hazard: danger(strip), gfx: this.add.graphics() }));
        break;
      }
      case 'small-spike': {
        // Like the spikes, but a shorter strip.
        const strip = { l, t: b - SMALL_SPIKE_HEIGHT, r, b };
        thing.pieces.push(piece(strip, { rect: body(strip), hazard: danger(strip), gfx: this.add.graphics() }));
        break;
      }
      case 'coin': {
        // A coin is not solid. Touching it picks it up; its box is the coin's drawn size.
        const box = { l: cx - COIN_RADIUS, t: cy - COIN_RADIUS, r: cx + COIN_RADIUS, b: cy + COIN_RADIUS };
        const zone = this.add.zone(cx, cy, COIN_RADIUS * 2, COIN_RADIUS * 2);
        this.physics.add.existing(zone, true);
        this.coins.push({ zone, thing });
        thing.pieces.push(piece(box, { goal: zone, gfx: this.add.graphics() }));
        break;
      }
      case 'spring': {
        // The bar is a thin solid along the bottom of the cell; landing on it launches the character.
        thing.pieces.push(solid({ l, t: b - 12, r, b: b - 6 }, null));
        break;
      }
      case 'door': {
        // Same place and size as the drawn door. Touching it wins, but only while it is shown.
        const d = doorRect(c.x, c.y);
        const box = { l: d.x, t: d.y, r: d.x + d.w, b: d.y + d.h };
        const goal = this.add.zone(d.x + d.w / 2, d.y + d.h / 2, d.w, d.h);
        this.physics.add.existing(goal, true);
        this.goals.push(goal);
        // The door's picture is bottom-centred on its box; the box keeps its size for touching.
        const image = this.add.image(d.x + d.w / 2, d.y + d.h + DOOR_IMAGE_DROP, 'exit-door').setOrigin(0.5, 1);
        thing.pieces.push(piece(box, { goal, image }));
        break;
      }
      case 'axe': {
        // The axe's body is the square around its disc; its danger is the disc itself.
        const g = this.add.graphics();
        drawAxe(g, 0, 0, AXE_RADIUS);
        const spinner = this.add.container(cx, cy, [g]);
        this.tweens.add({ targets: spinner, angle: 360, duration: 1100, repeat: -1 });
        const square = { l: cx - AXE_RADIUS, t: cy - AXE_RADIUS, r: cx + AXE_RADIUS, b: cy + AXE_RADIUS };
        let hit: Phaser.GameObjects.Arc | null = null;
        if (deadly) {
          hit = this.add.circle(cx, cy, collides ? AXE_RADIUS : AXE_HIT_RADIUS, 0x000000, 0);
          this.physics.add.existing(hit, true);
          this.hazards.push(hit);
        }
        thing.pieces.push(piece(square, { rect: body(square), hazard: hit, spinner }));
        break;
      }
    }
  }

  // ---- Objects and groups ----

  /** Puts every piece of an object where its behaviour says, and shows or hides it. */
  private apply(thing: Thing) {
    thing.dirty = false;
    const movement = movementOf(thing.behaviour);
    const should = movement?.should;
    const how = movement?.how ?? 'right';
    const when = thing.behaviour.when;
    const { boxes, gone } = placePieces(thing.pieces.map((p) => p.base), should, how, thing.p);
    const removed = movement !== null && removesOutright(should, movement.cells) && (!when || thing.fired);
    const on = thing.visible && !gone && !removed && !thing.covered && !thing.collected;
    for (const [i, piece] of thing.pieces.entries()) {
      const box = boxes[i];
      piece.now = box;
      piece.on = on;

      if (piece.rect) {
        const before = edges(piece.rect);
        setBox(piece.rect, box.l, box.t, box.r - box.l, box.b - box.t);
        piece.moveL = box.l - before.l;
        piece.moveR = box.r - before.r;
        piece.moveT = box.t - before.t;
        piece.moveB = box.b - before.b;
        // A surface that is moving sideways carries the character; one that stretches does not.
        piece.rideDx = should === 'move' ? piece.moveL : 0;
        piece.rideDy = piece.moveT;
        piece.rect.setVisible(on);
        setBodyOn(piece.rect, on);
      }

      if (piece.spinner) {
        // An axe keeps its size; it only moves.
        const cx = (box.l + box.r) / 2;
        const cy = (box.t + box.b) / 2;
        piece.spinner.setPosition(cx, cy);
        piece.spinner.setVisible(on);
        if (piece.hazard) (piece.hazard.body as StaticBody).reset(cx, cy);
      }

      if (piece.hazard) {
        setBodyOn(piece.hazard, on);
        if (!piece.spinner) {
          // A solid's danger zone reaches a little past its box, so touching it counts. It does not reach into a
          // neighbouring block or platform, or the character standing on that neighbour would be caught.
          const pad = piece.rect ? TOUCH_PX : 0;
          const ext = this.touchSides(box);
          const l = box.l - (ext.l ? pad : 0);
          const t = box.t - (ext.t ? pad : 0);
          const r = box.r + (ext.r ? pad : 0);
          const b = box.b + (ext.b ? pad : 0);
          setBox(piece.hazard as Phaser.GameObjects.Zone, l, t, r - l, b - t);
        }
      }

      if (piece.image) {
        piece.image.setPosition((box.l + box.r) / 2, box.b + DOOR_IMAGE_DROP).setVisible(on);
      }

      if (piece.goal) {
        setBox(piece.goal, box.l, box.t, box.r - box.l, box.b - box.t);
        setBodyOn(piece.goal, on);
      }

      if (piece.gfx) {
        piece.gfx.clear();
        if (on && piece.fill !== null) piece.gfx.fillStyle(piece.fill).fillRect(box.l, box.t, box.r - box.l, box.b - box.t);
        if (on && piece.kind === 'spikes') drawSpikesAcross(piece.gfx, box.l, box.r, box.b);
        if (on && piece.kind === 'small-spike') drawSmallSpikes(piece.gfx, box.l, box.r, box.b);
        if (on && piece.kind === 'coin') drawCoin(piece.gfx, (box.l + box.r) / 2, (box.t + box.b) / 2, COIN_RADIUS);
        // A spring's bar sits 6px above its cell's bottom; its drawing starts at the cell's top.
        if (on && piece.kind === 'spring') drawSpring(piece.gfx, box.l, box.b + 6 - TILE, this.springLift);
      }
    }
  }

  /**
   * Layer 1 is a curtain over layer 2. A layer 2 object is covered while a layer 1 object is over it: it is hidden and
   * takes no part in collisions, but its trigger and action still run. It shows again once nothing is over it.
   */
  private refreshCover() {
    const over: Box[] = [...this.plainBoxes];
    for (const t of this.things) if (t.layer === 1) for (const p of t.pieces) if (p.on) over.push(p.now);
    for (const t of this.things) {
      if (t.layer !== 2) continue;
      const covered = t.pieces.some((p) => over.some((b) => boxesOverlap(b, p.now)));
      if (covered !== t.covered) {
        t.covered = covered;
        t.dirty = true;
      }
    }
  }

  /** Runs every object's behaviour for one frame: moves it, then pushes or carries the character. */
  private updateThings(dt: number) {
    for (const c of this.carriers) clearMove(c);
    this.refreshCover();
    for (const t of this.things) {
      const before = t.p;
      const should = movementOf(t.behaviour)?.should;
      if (t.wait > 0) {
        t.wait = Math.max(0, t.wait - dt); // waiting out its delay
      } else if (t.visible && should && should !== 'appear') {
        if (t.behaviour.when) {
          if (t.fired) {
            // Move bounce: once it has reached its far point, wait a moment, then slide back.
            if (should === 'bounce' && t.target === t.max && t.p >= t.max) {
              t.back = t.back < 0 ? BOUNCE_BACK_S : t.back - dt;
              if (t.back <= 0) t.target = 0;
            }
            t.p = approach(t.p, t.target, speedPx(t.behaviour.speed) * dt);
          }
        } else {
          // No trigger: it goes back and forth on its own.
          t.p += t.dir * speedPx(t.behaviour.speed) * dt;
          if (t.p >= t.max) {
            t.p = t.max;
            t.dir = -1;
          } else if (t.p <= 0) {
            t.p = 0;
            t.dir = 1;
          }
          if (t.p !== before && (t.p === t.max || t.p === 0) && !this.dead && !this.won) playShuffle(); // turned round
        }
      }
      // A shuffle when an object starts to move from rest (after its trigger or delay).
      const moving = t.p !== before;
      if (moving && !t.moving && !this.dead && !this.won) playShuffle();
      t.moving = moving;
      if (!t.dirty && t.p === before) continue;
      this.apply(t);
      for (const piece of t.pieces) if (piece.rect) this.pushPlayer(piece);
    }
  }

  /** Whether the character entered each trigger's zone this frame, and fires those triggers. */
  private checkZones() {
    const b = this.pb;
    const box = new Phaser.Geom.Rectangle(b.left, b.top, b.width, b.height);
    const inside = new Set<string>();
    for (const [id, rect] of this.zoneRects) {
      if (Phaser.Geom.Rectangle.Overlaps(box, rect)) inside.add(id);
    }
    const jumped = this.jumpedThisFrame;
    this.jumpedThisFrame = false;
    for (const t of this.things) {
      const when = t.behaviour.when;
      if (!when || t.fired) continue;
      // "Enters": the character has just come into the zone. "Jumps": a jump is made while inside it.
      const fires =
        when.on === 'jump'
          ? jumped && inside.has(when.zone)
          : inside.has(when.zone) && !this.insideZones.has(when.zone);
      if (fires) {
        t.fired = true;
        t.visible = true;
        t.target = t.max;
        t.wait = t.behaviour.delay ?? 0;
        t.dirty = true;
      }
    }
    this.insideZones = inside;
  }

  /** Back to the start of the level: every object is as it was placed, and its trigger can fire again. */
  private resetThings() {
    this.springLift = 0;
    for (const t of this.things) {
      t.fired = false;
      t.visible = t.behaviour.initially === 'visible';
      t.p = 0;
      t.dir = 1;
      t.moving = false;
      t.target = 0;
      t.back = -1;
      t.wait = t.behaviour.when ? 0 : (t.behaviour.delay ?? 0);
      t.dirty = true;
    }
  }

  /**
   * Pushes the character out of the way of a solid that is sweeping into them.
   * Standing on it is not a push; that is handled by findRide().
   */
  private pushPlayer(c: Piece) {
    if (this.dead || this.won || !c.on || !c.rect) return;
    const rect = c.rect;
    const b = this.pb;
    const e = edges(rect);
    const touching = b.right > e.l && b.left < e.r && b.bottom > e.t && b.top < e.b;
    if (!touching) return;
    // Standing on it: the top edge moved under the character's feet. That is a ride, not a push.
    if (Math.abs(b.bottom - e.t) <= 3 + Math.abs(c.moveT)) return;

    let mx = 0;
    let my = 0;
    if (c.moveR > 0) mx = e.r - b.left; // right edge sweeping right
    else if (c.moveL < 0) mx = e.l - b.right; // left edge sweeping left
    if (c.moveB > 0) my = e.b - b.top; // bottom edge sweeping down
    else if (c.moveT < 0) my = e.t - b.bottom; // top edge sweeping up
    if (mx === 0 && my === 0) return;

    this.player.x += mx;
    this.player.y += my;

    const pushed = new Phaser.Geom.Rectangle(b.left + mx, b.top + my, b.width, b.height);
    const crushed = this.solidRects.some(
      (r) => r !== rect && bodyOn(r) && Phaser.Geom.Rectangle.Overlaps(pushed, solidBox(r)),
    );
    if (crushed) this.die();
  }

  /** The moving solid the character is standing on, if any: feet on its top edge and overlapping it. */
  private findRide(): Piece | null {
    const b = this.pb;
    if (b.velocity.y < -5) return null; // rising, e.g. jumping
    for (const c of this.carriers) {
      if (!c.on || !c.rect) continue;
      const e = edges(c.rect);
      const tolerance = 3 + Math.abs(c.rideDy); // a surface moving fast is still under the feet
      if (Math.abs(b.bottom - e.t) <= tolerance && b.right > e.l && b.left < e.r) return c;
    }
    return null;
  }

  /** The spring whose bar the character's feet are on. */
  /** Raises or lowers every spring's bar, and redraws the springs. */
  private setSpringLift(px: number) {
    if (this.springLift === px) return;
    this.springLift = px;
    for (const t of this.things) if (t.pieces.some((p) => p.kind === 'spring')) t.dirty = true;
  }

  /**
   * A fall that only clips a solid's top corner (by CORNER_PX or less) is not a landing: the character
   * slides off that corner and keeps falling at its speed. Without this, a fall past a block's corner
   * lands on the block, even when most of the character is over a spring beside it.
   */
  private slideOffCorner(body: Body) {
    if (!body.touching.down || this.lastVy <= 0) return;
    for (const r of this.solidRects) {
      const e = edges(r);
      if (Math.abs(body.bottom - e.t) > 1) continue;
      const overlap = Math.min(body.right, e.r) - Math.max(body.left, e.l);
      if (overlap <= 0 || overlap > CORNER_PX) continue;
      const toLeft = body.center.x < (e.l + e.r) / 2;
      body.x += toLeft ? -(overlap + 0.5) : overlap + 0.5;
      body.setVelocityY(this.lastVy);
      return;
    }
  }

  private springUnderFeet(): Piece | null {
    const b = this.pb;
    for (const c of this.carriers) {
      if (c.kind !== 'spring' || !c.on || !c.rect) continue;
      const e = edges(c.rect);
      if (Math.abs(b.bottom - e.t) <= 3 && b.right > e.l && b.left < e.r) return c;
    }
    return null;
  }

  /**
   * Which sides of a box the danger zone reaches past by TOUCH_PX. A side is left out when a solid body touches it now,
   * so the character standing on a neighbouring solid is not caught. Checked where things are now, so moving
   * blocks count where they are.
   */
  private touchSides(box: Box): { l: boolean; r: boolean; t: boolean; b: boolean } {
    const w = box.r - box.l;
    const h = box.b - box.t;
    const blocked = (probe: Phaser.Geom.Rectangle) =>
      this.solidRects.some((r) => (r.body as Phaser.Physics.Arcade.Body | null)?.enable && Phaser.Geom.Rectangle.Overlaps(probe, r.getBounds()));
    return {
      l: !blocked(new Phaser.Geom.Rectangle(box.l - 1, box.t + 1, 1, h - 2)),
      r: !blocked(new Phaser.Geom.Rectangle(box.r, box.t + 1, 1, h - 2)),
      t: !blocked(new Phaser.Geom.Rectangle(box.l + 1, box.t - 1, w - 2, 1)),
      b: !blocked(new Phaser.Geom.Rectangle(box.l + 1, box.b, w - 2, 1)),
    };
  }

  private createPlayer() {
    this.player = this.physics.add.sprite(this.startPos.x, this.startPos.y, SPRITE, FRAME.idle);
    // The feet are on row 30 of the 32px frame. The origin puts that row on the same line the old
    // 14x22 character used, so the jump and landing feel stay the same.
    this.player.setScale(PLAYER_SCALE);
    this.player.setOrigin(0.5, FEET_ORIGIN);
    this.player.setGravityY(GRAVITY * (FALL_BOOST - 1)); // extra gravity on top of the world's
    this.player.setDepth(5);
    // Body: 10 px wide, centred on the sprite, reaching down to the feet.
    this.pb.setSize(10, 22).setOffset(11, 8);
    this.pb.setCollideWorldBounds(true);

    this.physics.add.collider(this.player, this.solidRects);
    this.physics.add.overlap(this.player, this.hazards, () => this.die());
    this.physics.add.overlap(this.player, this.goals, () => this.win());
    for (const coin of this.coins) this.physics.add.overlap(this.player, coin.zone, () => this.collect(coin.thing));
  }

  private setupInput() {
    const kb = this.input.keyboard!;
    this.cursors = kb.createCursorKeys();
    this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.keyR = kb.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    kb.addCapture([
      Phaser.Input.Keyboard.KeyCodes.SPACE,
      Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN,
      Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
    ]);
  }

  // ---- Gameplay ----

  private die() {
    if (this.dead || this.won) return;
    this.dead = true;
    playDeath();
    const deaths = ((this.registry.get('deaths') as number | undefined) ?? 0) + 1;
    this.registry.set('deaths', deaths);

    this.pb.stop();
    this.pb.enable = false;
    this.player.setVisible(false);
    this.cameras.main.shake(180, 0.008);
    this.emitState();
    this.time.delayedCall(RESPAWN_MS, this.respawn);
  }

  /**
   * Keeps the character at HERO_SCREEN_FRACTION across the view, so the view leans toward the start of the level.
   * The view stays inside the playable area: at the start it shows the left end.
   */
  private placeCamera() {
    const cam = this.cameras.main;
    const viewW = cam.width / cam.zoom;
    const viewH = cam.height / cam.zoom;
    const x = Phaser.Math.Clamp(this.player.x + viewW * (0.5 - HERO_SCREEN_FRACTION), PLAY_X + viewW / 2, PLAY_X + PLAY_W - viewW / 2);
    const y = Phaser.Math.Clamp(this.player.y, PLAY_Y + viewH / 2, PLAY_Y + PLAY_H - viewH / 2);
    cam.centerOn(x, y);
  }

  /** The hero touched a coin: it disappears for the rest of this run, and a chime plays. No count is kept. */
  private collect(thing: Thing) {
    if (thing.collected) return;
    thing.collected = true;
    thing.dirty = true;
    playCoin();
  }

  private respawn = () => {
    this.player.setVisible(true);
    this.pb.enable = true;
    this.pb.reset(this.startPos.x, this.startPos.y);
    this.cameras.main.centerOn(this.startPos.x, this.startPos.y);
    this.lastGroundedAt = NEVER;
    this.jumpPressedAt = NEVER;
    this.ownVx = 0;
    this.wasOnSpring = false;
    this.insideZones = new Set();
    this.resetThings();
    this.dead = false;
  };

  /** Jump pose in the air, walk cycle on the ground while moving, standing pose otherwise. */
  private animate(onGround: boolean, dir: number) {
    const p = this.player;
    if (!onGround) {
      if (p.anims.isPlaying) p.anims.stop();
      p.setFrame(FRAME.jump);
    } else if (dir !== 0) {
      if (p.anims.currentAnim?.key !== 'walk') p.play('walk');
    } else {
      if (p.anims.isPlaying) p.anims.stop();
      p.setFrame(FRAME.idle);
    }
  }

  private win() {
    if (this.won || this.dead) return;
    this.won = true;
    playWin();
    this.pb.stop();
    this.player.anims.stop();
    this.player.play('victory');
    this.emitState();
  }

  private restartLevel = () => {
    this.scene.restart();
  };

  private emitState() {
    const state: GameState = {
      deaths: (this.registry.get('deaths') as number | undefined) ?? 0,
      progress: Math.max(0, this.lastPct),
      cleared: this.won,
    };
    bus.emit('state', state);
  }

  override update(time: number, delta: number) {
    this.step(time, delta);
    this.lastVy = this.pb.velocity.y;
  }

  private step(time: number, delta: number) {
    if (Phaser.Input.Keyboard.JustDown(this.keyR)) {
      this.restartLevel();
      return;
    }
    const dt = delta / 1000;
    // Objects keep moving even while the character is dead.
    this.updateThings(dt);
    this.placeCamera();
    if (this.dead || this.won) return;

    const body = this.pb;
    if (body.y > PLAY_Y + PLAY_H + 60) {
      this.die(); // fell into a pit
      return;
    }

    this.slideOffCorner(body);

    // Standing on a moving solid: move the character by how its top surface moved this frame.
    const ride = this.findRide();
    if (ride) {
      this.player.x += ride.rideDx;
      this.player.y += ride.rideDy;
    }

    const left = this.cursors.left.isDown || this.keyA.isDown;
    const right = this.cursors.right.isDown || this.keyD.isDown;
    const dir = (right ? 1 : 0) - (left ? 1 : 0);
    const onGround = body.blocked.down || body.touching.down;
    if (onGround) this.lastGroundedAt = time;

    // Spring: landing on its bar launches the character. Only on the frame they land,
    // so a character resting on it isn't bounced again and again.
    const spring = this.springUnderFeet();
    if (spring && !this.wasOnSpring) {
      body.setVelocityY(-this.springVelocity);
      this.lastGroundedAt = NEVER;
      this.setSpringLift(SPRING_RAISE);
      this.springLiftUntil = time + SPRING_RAISE_MS;
    } else if (this.springLift > 0 && time >= this.springLiftUntil) {
      this.setSpringLift(0); // back to its height after the raise
    }
    this.wasOnSpring = spring !== null;

    // The character's own speed is tracked in ownVx; a ride is handled above.
    const top = onGround ? WALK_SPEED : AIR_SPEED;
    let vx: number;
    this.animate(onGround, dir);
    if (dir !== 0) {
      const reversing = Math.sign(dir) !== Math.sign(this.ownVx);
      const accel = onGround ? GROUND_ACCEL : reversing ? AIR_REVERSE_ACCEL : AIR_ACCEL;
      vx = approach(this.ownVx, dir * top, accel * dt);
      this.player.setFlipX(dir < 0);
    } else {
      vx = approach(this.ownVx, 0, (onGround ? GROUND_DECEL : AIR_DECEL) * dt);
    }
    this.ownVx = vx;
    body.setVelocityX(vx);

    if (
      Phaser.Input.Keyboard.JustDown(this.cursors.space) ||
      Phaser.Input.Keyboard.JustDown(this.cursors.up)
    ) {
      this.jumpPressedAt = time;
    }
    const wantsJump = time - this.jumpPressedAt < JUMP_BUFFER_MS;
    const canJump = time - this.lastGroundedAt < COYOTE_MS;
    if (wantsJump && canJump) {
      body.setVelocityY(-this.jumpVelocity);
      playJump();
      this.jumpedThisFrame = true;
      this.jumpPressedAt = NEVER;
      this.lastGroundedAt = NEVER;
    }

    this.checkZones();

    // Progress = furthest point reached this attempt, as % of the way to the door.
    this.furthest = Math.max(this.furthest, this.player.x);
    const span = (this.level.door.x + 1) * TILE - PLAY_X;
    const pct = Math.min(100, Math.max(0, Math.floor(((this.furthest - PLAY_X) / span) * 100)));
    if (pct !== this.lastPct) {
      this.lastPct = pct;
      this.emitState();
    }
  }
}
