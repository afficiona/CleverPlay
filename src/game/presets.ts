// Built-in levels. Their layouts live in builtin-levels.json. Each entry has the level's name, author and layout.
// Coordinates are grid cells. The playable area is COLS x ROWS (see format.ts).

import { parseLayout, type Layout } from './format';
import data from './builtin-levels.json';

export interface Preset {
  id: string;
  name: string;
  author: string;
  layout: Layout;
}

interface BuiltinEntry {
  name: string;
  author: string;
  layout: unknown;
}

/** Each built-in level is checked with the same validation used for saved levels and links. Invalid entries are skipped. */
export const PRESETS: Preset[] = Object.entries(data as Record<string, BuiltinEntry>).flatMap(([id, entry]) => {
  const layout = parseLayout(JSON.parse(JSON.stringify(entry.layout)));
  return layout ? [{ id, name: entry.name, author: entry.author, layout }] : [];
});
