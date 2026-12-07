import { useEffect, useRef } from 'react';
import type Phaser from 'phaser';
import { makeGame } from '../game/config';

/** Mounts one Phaser game in its box and destroys it on unmount. */
export function PhaserHost({ createScene, fill = false }: { createScene: () => Phaser.Scene; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Created once per mount. Parents remount this component to load a different level.
    const game = makeGame(ref.current!, createScene(), fill);
    return () => {
      game.destroy(true);
    };
  }, []);

  return <div ref={ref} className="game" />;
}
