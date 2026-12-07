import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import { previewConfig, type Motif } from '../game/levelPreviewScene';

/** A live, looping picture of a level card. It runs in its own small Phaser game. */
export function LevelScene({ motif, name, slot, slots }: { motif: Motif; name: string; slot: number; slots: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = ref.current;
    if (!parent) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const game = new Phaser.Game(previewConfig(parent, motif, reduced, slot, slots));
    return () => {
      game.destroy(true);
    };
  }, [motif, slot, slots]);

  return <div className="lp-thumb" ref={ref} role="img" aria-label={`${name}: animated preview`} />;
}
