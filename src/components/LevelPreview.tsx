// A simple picture for a level card: the protagonist, and one prominent object that stands for the level.
// Drawn as SVG on a fixed 160 x 100 canvas, so it scales cleanly with the card.

export type Motif = 'spikes' | 'axe' | 'spring' | 'lifter';

const HAZARD = '#e3001b';
const YELLOW = '#fded0e';
const STEEL = '#363941';
const WHITE = '#ffffff';

/** A 16-tooth disc for the axe. */
const AXE_POINTS = Array.from({ length: 32 }, (_, i) => {
  const a = (i * Math.PI) / 16;
  const r = i % 2 === 0 ? 24 : 17;
  return `${(120 + r * Math.cos(a)).toFixed(1)},${(52 + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

function MotifShape({ motif }: { motif: Motif }) {
  switch (motif) {
    case 'spikes':
      return (
        <g fill={HAZARD}>
          <polygon points="100,84 108,58 116,84" />
          <polygon points="118,84 126,58 134,84" />
          <polygon points="136,84 144,58 152,84" />
        </g>
      );
    case 'axe':
      return (
        <g>
          <polygon points={AXE_POINTS} fill={HAZARD} />
          <rect x={115} y={47} width={10} height={10} fill={WHITE} />
        </g>
      );
    case 'spring':
      return (
        <g>
          <rect x={100} y={70} width={44} height={8} fill={YELLOW} />
          <rect x={116} y={78} width={12} height={6} fill={YELLOW} />
        </g>
      );
    case 'lifter':
      return <rect x={100} y={56} width={48} height={6} fill={YELLOW} />;
  }
}

export function LevelPreview({ motif, name }: { motif: Motif; name: string }) {
  return (
    <svg className="lp-thumb" viewBox="0 0 160 100" role="img" aria-label={`${name}: ${motif} level`}>
      <rect width={160} height={100} fill="#08080a" />
      <rect x={0} y={84} width={160} height={16} fill={STEEL} />
      {/* The protagonist, idle pose from the sheet, drawn at 2x so the pixels stay square. */}
      <svg x={24} y={24} width={64} height={64} viewBox="32 0 32 32">
        <image href="/sprites/adventurer-light.png" x={0} y={0} width={256} height={96} style={{ imageRendering: 'pixelated' }} />
      </svg>
      <MotifShape motif={motif} />
    </svg>
  );
}
