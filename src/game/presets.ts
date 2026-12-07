// Built-in levels. Their layouts live in builtin-levels.json, which the editor updates when you
// press Save on a built-in level (dev server only, see vite.config.ts).
// Coordinates are grid cells. The playable area is x 1..75 and y 1..18, and the floor is row 18.

import { parseLayout, type Layout } from './format';
import data from './builtin-levels.json';

export interface Preset {
  id: string;
  name: string;
  author: string;
  layout: Layout;
}

const NAMES: { id: string; name: string }[] = [
  { id: 'sunken-crossing', name: 'Sunken Crossing' },
  { id: 'crossfire', name: 'Crossfire' },
  { id: 'spring-court', name: 'Spring Court' },
  { id: 'ambush', name: 'Ambush' },
  { id: 'lift-bridges', name: 'Lift Bridges' },
  { id: 'sawmill', name: 'Sawmill' },
];

/** Each built-in level is checked with the same validation used for saved levels and links. */
export const PRESETS: Preset[] = NAMES.flatMap(({ id, name }) => {
  const layout = parseLayout(JSON.parse(JSON.stringify((data as Record<string, unknown>)[id])));
  return layout ? [{ id, name, author: 'CleverPlay', layout }] : [];
});
