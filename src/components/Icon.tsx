import type { CSSProperties } from 'react';

/** The icon pack's SVGs, without padding, as served from public/. */
const PACK = '/icon-pack/no-padding';

/** Which pack icon each name uses. */
const PATHS = {
  // Editor tools
  select: '10-editing/cursor-default',
  zone: '4-nature/lightning', // the trigger: a thunder bolt
  action: '9-media/link',
  shuffle: '1-game/random-dice', // random level on the featured page
  block: '12-misc/square',
  spikes: '/icons/spikes-three.svg', // three spikes
  axe: '2-items/saw', // sawblade
  spring: '8-ui/expand',
  'small-spike': '12-misc/triangle',
  coin: '/icons/coin-solid.svg', // solid yellow circle
  marquee: '10-editing/frame',
  undo: '10-editing/undo',
  redo: '10-editing/redo',
  palette: '10-editing/palette',
  lifter: '/icons/one-way-dashes.svg', // dashed: one way
  start: '1-game/character',
  door: '6-buildings/door',
  erase: '10-editing/eraser',
  // Editor controls
  up: '8-ui/arrow-up',
  down: '8-ui/arrow-down',
  left: '8-ui/arrow-left',
  right: '8-ui/arrow-right',
  cross: '8-ui/cross',
  trash: '9-media/trash',
  movement: '8-ui/arrow-up-right',
  new: '11-symbols/plus',
  save: '8-ui/save',
  clear: '10-editing/eraser',
  play: '9-media/play',
  share: '9-media/share',
  copy: '10-editing/copy',
  // Game page
  restart: '8-ui/refresh',
  back: '8-ui/arrow-left',
} as const;

export type IconName = keyof typeof PATHS;

/** An icon from the pack. It is drawn in the current text colour, and sized by its CSS class. */
export function Icon({ name }: { name: IconName }) {
  // Entries that start with / are files in public/; the others are in the icon pack.
  const path = PATHS[name];
  const url = path.startsWith('/') ? path : `${PACK}/${path}.svg`;
  const style = { '--icon': `url("${url}")` } as CSSProperties;
  return <span className="ico" style={style} aria-hidden="true" />;
}
