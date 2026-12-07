import { useEffect, useRef } from 'react';

// A looping scene for the landing page: the character walks the hazard path, a spike appears and
// it jumps over, an exit door appears, and a spinning axe in front of the door kills it.
// Positions are percentages of the stage width. The sprite is drawn at 4x (128px frames).

const LOOP = 12; // seconds per cycle, before the speed-up
const SPEED = 1.6; // the whole scene runs this many times faster than the timings above
const PATH_H = 14; // height of the hazard path, in px
const FLOOR = PATH_H; // fallback height of the path top above the stage bottom, when the CTA is hidden
const FEET = 8; // empty rows under the boots, 2 rows at 4x
const FRAME = 128;
const START_X = 4;
const WALK_START = 0.3;
const WALK_SPEED = 9; // % of stage width per second
const AIR_SPEED = 16; // covers the spike and lands past it
const PATH_GROW = 1.2; // seconds for the path to appear
const SPIKE_AT = 2.4;
const SPIKE_X = 40;
const SPIKE_W = 6;
const JUMP_TRIGGER = SPIKE_X - 6; // take off before the spike, so the jump clears all three and lands past them
const JUMP_TIME = 0.9;
const JUMP_HEIGHT = 64; // px, feet above the 26px spikes across their whole width
const DOOR_AT = 4.8;
const DOOR_X = 85;
const AXE_X = 72; // in front of the door
const AXE_APPEAR = 58; // the axe appears as the character nears it
const AXE_HIT = AXE_X - 5; // the character dies when it reaches the axe
const BURST_TIME = 0.5;

/** Sprite-sheet cell, as [column, row]. Row 0 holds poses, row 1 the walk cycle. */
type Cell = [number, number];
const IDLE: Cell = [1, 0];
const JUMP: Cell = [2, 0];

/** A jagged disc, 16 teeth, for the spinning axe. */
const AXE_SHAPE = Array.from({ length: 32 }, (_, i) => {
  const a = (i * Math.PI) / 16 - Math.PI / 2;
  const r = i % 2 === 0 ? 50 : 38;
  return `${(50 + r * Math.cos(a)).toFixed(1)}% ${(50 + r * Math.sin(a)).toFixed(1)}%`;
}).join(', ');

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function HeroStage() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const q = (sel: string) => el.querySelector<HTMLElement>(sel)!;
    const path = q('.lp-stage-path');
    const spike = q('.lp-stage-spike');
    const door = q('.lp-stage-door');
    const axe = q('.lp-stage-axe');
    const hero = q('.lp-stage-char');
    const burst = q('.lp-stage-burst');

    // The floor is the height of the path's top edge above the bottom of the stage. It is set to
    // line up with the bottom of the CTA buttons, so the path runs along their reference line.
    let floor = FLOOR;
    const measureFloor = () => {
      const cta = el.closest('.lp-hero')?.querySelector<HTMLElement>('.lp-cta');
      const ctaBox = cta?.getBoundingClientRect();
      const stageBox = el.getBoundingClientRect();
      floor = ctaBox && ctaBox.height > 0 ? stageBox.bottom - ctaBox.bottom : FLOOR;
      path.style.bottom = `${floor - PATH_H}px`;
      spike.style.bottom = `${floor}px`;
      door.style.bottom = `${floor}px`;
      axe.style.bottom = `${floor}px`;
    };
    measureFloor();
    window.addEventListener('resize', measureFloor);
    // Measure again when the hero resizes, and once the fonts have loaded, since they can move the buttons.
    const hero_ = el.closest('.lp-hero');
    const observer = hero_ ? new ResizeObserver(measureFloor) : null;
    if (hero_) observer?.observe(hero_);
    void document.fonts?.ready.then(measureFloor);

    const showCell = ([col, row]: Cell) => {
      hero.style.backgroundPosition = `-${col * FRAME}px -${row * FRAME}px`;
    };

    // Reduced motion: a still scene with the path, spike, door and axe in place.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      path.style.width = '100%';
      spike.style.transform = 'scaleY(1)';
      door.style.transform = 'translateX(-50%) scaleY(1)';
      axe.style.transform = 'translateX(-50%) scale(1)';
      hero.style.left = '20%';
      hero.style.bottom = `${floor - FEET}px`;
      showCell(IDLE);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', measureFloor);
      };
    }

    let t = 0;
    let x = START_X;
    let jumpT: number | null = null;
    let jumped = false;
    let dead = false;
    let deathT = 0;
    let deathX = 0;
    let walkClock = 0;
    let axeShownAt: number | null = null;
    let last = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000) * SPEED;
      last = now;
      t += dt;
      if (t >= LOOP) {
        // Start the next cycle.
        t -= LOOP;
        x = START_X;
        jumpT = null;
        jumped = false;
        dead = false;
        walkClock = 0;
        axeShownAt = null;
      }

      path.style.width = `${clamp01(t / PATH_GROW) * 100}%`;
      spike.style.transform = `scaleY(${clamp01((t - SPIKE_AT) / 0.25)})`;
      door.style.transform = `translateX(-50%) scaleY(${clamp01((t - DOOR_AT) / 0.4)})`;
      axe.style.transform = `translateX(-50%) scale(${axeShownAt === null ? 0 : clamp01((t - axeShownAt) / 0.3)})`;

      const spikeUp = t >= SPIKE_AT;
      const moving = t >= WALK_START && !dead;
      if (moving) {
        if (jumpT === null && !jumped && spikeUp && x >= JUMP_TRIGGER) {
          jumpT = 0;
          jumped = true;
        }
        if (jumpT !== null) jumpT += dt;
        const airborne = jumpT !== null;
        x += (airborne ? AIR_SPEED : WALK_SPEED) * dt;
        if (!airborne) walkClock += dt;
        if (axeShownAt === null && x >= AXE_APPEAR) axeShownAt = t;
        if (axeShownAt !== null && x >= AXE_HIT) {
          dead = true;
          deathT = t;
          deathX = x;
        }
      }

      let height = 0;
      if (jumpT !== null) {
        const p = jumpT / JUMP_TIME;
        if (p >= 1) jumpT = null;
        else height = 4 * JUMP_HEIGHT * p * (1 - p);
      }
      const airborne = jumpT !== null || height > 0;

      hero.style.display = dead ? 'none' : 'block';
      hero.style.left = `${x}%`;
      hero.style.bottom = `${floor - FEET + height}px`;
      if (airborne) showCell(JUMP);
      else if (moving) showCell([Math.floor(walkClock * 10) % 6, 1]);
      else showCell(IDLE);

      // A red burst where the character was killed.
      if (dead && t - deathT < BURST_TIME) {
        const k = (t - deathT) / BURST_TIME;
        burst.style.left = `${deathX}%`;
        burst.style.opacity = String(1 - k);
        burst.style.transform = `translate(-50%, 50%) scale(${0.4 + k * 1.6})`;
      } else {
        burst.style.opacity = '0';
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', measureFloor);
    };
  }, []);

  return (
    <div className="lp-stage" ref={root}>
      <div className="lp-stage-path" />
      <div className="lp-stage-spike" style={{ left: `${SPIKE_X}%`, width: `${SPIKE_W}%`, transform: 'scaleY(0)' }} />
      <div className="lp-stage-door" style={{ left: `${DOOR_X}%`, transform: 'translateX(-50%) scaleY(0)' }} />
      <div className="lp-stage-axe" style={{ left: `${AXE_X}%`, transform: 'translateX(-50%) scale(0)' }}>
        <div className="lp-stage-axe-disc" style={{ clipPath: `polygon(${AXE_SHAPE})` }} />
        <div className="lp-stage-axe-axle" />
      </div>
      <div className="lp-stage-char" />
      <div className="lp-stage-burst" />
    </div>
  );
}
