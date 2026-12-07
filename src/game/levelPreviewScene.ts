import Phaser from 'phaser';

// A small looping scene for a level card: the protagonist, and the level's main object.
// Drawn in a 160 x 100 logical space and rendered at 4x, so the pixels stay sharp on the card.

export type Motif = 'spikes' | 'axe' | 'spring' | 'lifter';

export const PREVIEW_W = 160;
export const PREVIEW_H = 100;
const S = 4; // device pixels per logical unit
const FLOOR_Y = 84;
const N = 30; // frames per loop
const FPS = 10; // 30 frames at 10 fps: one walk across the card takes 3 seconds
const SHEET = 'adventurer-preview';

const HAZARD = 0xe3001b;
const YELLOW = 0xfded0e;
const WHITE = 0xffffff;
const STEEL = 0x363941;

/** Sheet frame numbers: the sheet is 8 columns wide. Row 0 holds poses, row 1 the walk cycle. */
const IDLE = 1;
const JUMP = 2;
const walkFrame = (i: number) => 8 + i;

interface Pose {
  x: number;
  feet: number;
  frame: number;
}

type Draw = (g: Phaser.GameObjects.Graphics) => void;

function arc(x: number, x0: number, x1: number, peak: number): number {
  if (x < x0 || x > x1) return 0;
  return peak * Math.sin((Math.PI * (x - x0)) / (x1 - x0));
}

const sweep = (t: number) => -20 + t * (200 / N);

function spikesScene(t: number): { pose: Pose; draw: Draw } {
  const x = sweep(t);
  const h = arc(x, 94, 154, 42);
  const frame = h > 0 ? JUMP : walkFrame(Math.floor(t) % 6);
  const draw: Draw = (g) => {
    g.fillStyle(HAZARD);
    for (const left of [100, 116, 132]) {
      g.fillTriangle(left * S, FLOOR_Y * S, (left + 8) * S, (FLOOR_Y - 26) * S, (left + 16) * S, FLOOR_Y * S);
    }
  };
  return { pose: { x, feet: FLOOR_Y - h, frame }, draw };
}

function axeScene(t: number): { pose: Pose; draw: Draw } {
  const x = sweep(t);
  const h = arc(x, 96, 146, 44);
  const frame = h > 0 ? JUMP : walkFrame(Math.floor(t) % 6);
  const angle = t * (360 / N) * 2;
  const draw: Draw = (g) => {
    const cx = 121;
    const cy = FLOOR_Y - 14;
    g.fillStyle(HAZARD);
    const pts: Phaser.Types.Math.Vector2Like[] = [];
    for (let i = 0; i < 32; i++) {
      const a = Phaser.Math.DegToRad(angle + i * 11.25);
      const r = i % 2 === 0 ? 16 : 11;
      pts.push({ x: (cx + r * Math.cos(a)) * S, y: (cy + r * Math.sin(a)) * S });
    }
    g.fillPoints(pts, true);
    g.fillStyle(WHITE);
    g.fillRect(118 * S, (FLOOR_Y - 17) * S, 6 * S, 6 * S);
  };
  return { pose: { x, feet: FLOOR_Y - h, frame }, draw };
}

function springScene(t: number): { pose: Pose; draw: Draw } {
  const x = sweep(t);
  const h = arc(x, 112, 162, 74);
  const frame = h > 0 ? JUMP : walkFrame(Math.floor(t) % 6);
  const squash = x >= 104 && x <= 112 ? 3 : 0;
  const draw: Draw = (g) => {
    g.fillStyle(YELLOW);
    g.fillRect(100 * S, (FLOOR_Y - 6 + squash) * S, 40 * S, 5 * S);
    g.fillRect(116 * S, (FLOOR_Y - 1) * S, 8 * S, 1 * S);
  };
  return { pose: { x, feet: FLOOR_Y - h, frame }, draw };
}

function lifterScene(t: number): { pose: Pose; draw: Draw } {
  let x: number;
  let lift = 0;
  let moving: boolean;
  if (t < 18) {
    x = -20 + t * (146 / 18);
    moving = true;
  } else {
    moving = t >= 24;
    x = t >= 24 ? 126 + (t - 24) * 9 : 126;
    const phase = (t - 18) / 12;
    lift = t < 30 ? (40 * (1 - Math.cos(2 * Math.PI * phase))) / 2 : 0;
  }
  const feet = FLOOR_Y - lift;
  const frame = moving ? walkFrame(Math.floor(t) % 6) : IDLE;
  const draw: Draw = (g) => {
    g.fillStyle(YELLOW);
    g.fillRect(112 * S, feet * S, 28 * S, 5 * S);
  };
  return { pose: { x, feet, frame }, draw };
}

const SCENES: Record<Motif, (t: number) => { pose: Pose; draw: Draw }> = {
  spikes: spikesScene,
  axe: axeScene,
  spring: springScene,
  lifter: lifterScene,
};

// Every card shares one clock, so the cards take turns: card 0 walks, then card 1, and so on,
// and the last card hands back to the first. One walk across a card takes WALK_MS.
const WALK_MS = 3000;
const SLOT_MS = 3000;
const CLOCK_START = performance.now();

export class LevelPreviewScene extends Phaser.Scene {
  private motif: Motif;
  private reduced: boolean;
  private slot: number;
  private slots: number;
  private t = 0;
  private walking = false;
  private g!: Phaser.GameObjects.Graphics;
  private hero!: Phaser.GameObjects.Sprite;

  constructor(motif: Motif, reduced: boolean, slot: number, slots: number) {
    super('level-preview');
    this.motif = motif;
    this.reduced = reduced;
    this.slot = slot;
    this.slots = slots;
  }

  preload() {
    this.load.spritesheet(SHEET, '/sprites/adventurer-light.png', { frameWidth: 32, frameHeight: 32 });
  }

  create() {
    this.g = this.add.graphics();
    this.hero = this.add.sprite(0, 0, SHEET, IDLE);
    // Same scale as the sprite in the game: a 32px frame drawn at 64 logical units.
    this.hero.setScale(2 * S);
    this.hero.setOrigin(0.5, 30 / 32); // the feet sit on the bottom of row 30
    // The reduced-motion picture is a still frame of the walk's start.
    this.walking = this.reduced;
    this.render();
  }

  update() {
    if (this.reduced) return;
    const cycle = this.slots * SLOT_MS;
    const pos = (performance.now() - CLOCK_START) % cycle;
    const start = this.slot * SLOT_MS;
    this.walking = pos >= start && pos < start + WALK_MS;
    // While this card waits, its protagonist is hidden.
    this.t = this.walking ? ((pos - start) / 1000) * FPS : 0;
    this.render();
  }

  private render() {
    const { pose, draw } = SCENES[this.motif](this.t);
    this.g.clear();
    this.g.fillStyle(STEEL);
    this.g.fillRect(0, FLOOR_Y * S, PREVIEW_W * S, (PREVIEW_H - FLOOR_Y) * S);
    draw(this.g);
    this.hero.setPosition(pose.x * S, pose.feet * S);
    this.hero.setFrame(pose.frame);
    this.hero.setVisible(this.walking);
  }
}

export function previewConfig(
  parent: HTMLElement,
  motif: Motif,
  reduced: boolean,
  slot = 0,
  slots = 1,
): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    width: PREVIEW_W * S,
    height: PREVIEW_H * S,
    backgroundColor: '#08080a',
    pixelArt: true,
    fps: { target: 30 },
    audio: { noAudio: true },
    // Let the mouse wheel scroll the page when it is over a level picture.
    input: { mouse: { preventDefaultWheel: false } },
    banner: false,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [new LevelPreviewScene(motif, reduced, slot, slots)],
  };
}
