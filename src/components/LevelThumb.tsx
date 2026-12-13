import { useEffect, useRef } from 'react';
import { COLS, ROWS, type Layout } from '../game/format';

// A still picture of a level, drawn on a canvas from its objects. Each cell is 8 px on the 216 x 120 picture.
const W = 216;
const H = 120;
const SKY = '#a3d4e8';
const BLOCK = '#109eb7';
const HAZARD = '#e3001b';
const STEEL = '#363941';
const YELLOW = '#fded0e';
const COIN = '#ffc83d';
const PLAYER = '#eae6dd';
const DOOR = '#ffffff';

/** Draws the level's start, door and objects. Objects are drawn at their starting cells. */
export function LevelThumb({ layout, label }: { layout: Layout; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const cell = Math.min(W / COLS, H / ROWS);
    const ox = (W - COLS * cell) / 2;
    const oy = (H - ROWS * cell) / 2;
    const px = (x: number) => ox + x * cell;
    const py = (y: number) => oy + y * cell;
    const rect = (x: number, y: number, w: number, h: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(px(x), py(y), w * cell, h * cell);
    };
    const poly = (points: [number, number][], color: string) => {
      g.fillStyle = color;
      g.beginPath();
      points.forEach(([x, y], i) => (i === 0 ? g.moveTo(px(x), py(y)) : g.lineTo(px(x), py(y))));
      g.closePath();
      g.fill();
    };
    const dot = (cx: number, cy: number, r: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(px(cx), py(cy), r * cell, 0, Math.PI * 2);
      g.fill();
    };

    g.fillStyle = SKY;
    g.fillRect(0, 0, W, H);
    for (const o of layout.objects) {
      const { x, y } = o;
      switch (o.kind) {
        case 'block':
          rect(x, y, 1, 1, BLOCK);
          break;
        case 'spikes':
          poly([[x, y + 1], [x + 0.5, y + 0.1], [x + 1, y + 1]], HAZARD);
          break;
        case 'small-spike':
          poly([[x + 0.2, y + 1], [x + 0.5, y + 0.55], [x + 0.8, y + 1]], HAZARD);
          break;
        case 'axe':
          dot(x + 0.5, y + 0.5, 0.42, STEEL);
          break;
        case 'spring':
          rect(x, y + 0.6, 1, 0.4, YELLOW);
          break;
        case 'lifter':
          rect(x, y, 1, 0.3, YELLOW);
          break;
        case 'coin':
          dot(x + 0.5, y + 0.5, 0.3, COIN);
          break;
      }
    }
    rect(layout.door.x + 0.2, layout.door.y, 0.6, 1, DOOR);
    rect(layout.start.x + 0.25, layout.start.y + 0.3, 0.5, 0.7, PLAYER);
  }, [layout]);

  return <canvas ref={ref} width={W} height={H} role="img" aria-label={label} className="featured-thumb" />;
}
