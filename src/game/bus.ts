import Phaser from 'phaser';

/**
 * Tiny event bus between the Phaser scene and the React HUD.
 * Scene emits 'state' ({ deaths, progress, cleared }); HUD emits 'restart'.
 */
export interface GameState {
  deaths: number;
  progress: number;
  cleared: boolean;
}

export const bus = new Phaser.Events.EventEmitter();
