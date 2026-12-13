import { useEffect, useState, type MouseEvent } from 'react';
import { Icon } from '../components/Icon';
import { PhaserHost } from '../components/PhaserHost';
import { bus, type GameState } from '../game/bus';
import type { Level } from '../game/format';
import { PlayScene } from '../game/PlayScene';

// Stops the button taking focus, so Space keeps jumping instead of "clicking" it.
const keepFocusOff = (e: MouseEvent) => e.preventDefault();

/** User B plays a shared level. */
export function Play({ level, returnTo }: { level: Level; returnTo: string }) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<GameState>({ deaths: 0, progress: 0, cleared: false });
  // The browser tab shows the level being played.
  useEffect(() => {
    document.title = `${level.name} · CleverPlay`;
    return () => {
      document.title = 'CleverPlay';
    };
  }, [level.name]);

  // Listen before the game starts, so the first state update isn't missed.
  useEffect(() => {
    const onState = (next: GameState) => setState(next);
    bus.on('state', onState);
    setReady(true);
    return () => {
      bus.off('state', onState);
    };
  }, []);

  const restart = () => bus.emit('restart');
  const backToEditor = () => {
    location.assign(returnTo);
  };

  return (
    <div className="app">
      {ready && (
        <div className="level-area">
          <PhaserHost createScene={() => new PlayScene(level)} />
        </div>
      )}

      <div className="hud">
        <div className="hud-left">Deaths: {state.deaths}</div>
        <div className="hud-center">
          <div>Progress: {state.progress}%</div>
          <div className="subtitle">
            {level.name} by {level.author}
          </div>
        </div>
        <div className="hud-right">
          <button onMouseDown={keepFocusOff} onClick={restart}>
            <Icon name="restart" />Restart
          </button>
          <button onMouseDown={keepFocusOff} onClick={backToEditor}>
            <Icon name="back" />Editor
          </button>
        </div>
      </div>

      {state.cleared && (
        <div className="overlay">
          <div className="card">
            <h1>Level clear</h1>
            <p>Deaths: {state.deaths}</p>
            <button onMouseDown={keepFocusOff} onClick={restart}>
              <Icon name="restart" />Play again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
