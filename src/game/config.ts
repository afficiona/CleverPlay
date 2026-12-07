import Phaser from 'phaser';
import { VIEW_H, VIEW_W } from './format';
import { GRAVITY } from './PlayScene';

/** Creates a Phaser game inside `parent`. Both the editor and the player use this. */
export function makeGame(parent: HTMLElement, scene: Phaser.Scene, fill = false): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: VIEW_W,
    height: VIEW_H,
    backgroundColor: '#08080a',
    scale: {
      // FIT keeps the game's shape inside the box; RESIZE makes the game as big as the box.
      mode: fill ? Phaser.Scale.RESIZE : Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
      default: 'arcade',
      arcade: { gravity: { x: 0, y: GRAVITY }, debug: false },
    },
    scene,
  });
}
