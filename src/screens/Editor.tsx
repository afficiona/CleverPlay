import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PhaserHost } from '../components/PhaserHost';
import { bus } from '../game/bus';
import { PRESETS } from '../game/presets';
import {
  KIND_LABELS,
  GRID_ROWS,
  TILE,
  SHOULDS,
  defaultLayout,
  encodeLevel,
  parseLayout,
  shouldsFor,
  type Behaviour,
  type BlockGroup,
  type How,
  type Layout,
  type Level,
  type Obstacle,
  type Should,
  type Speed,
  type Tool,
  type Zone,
} from '../game/format';
import { EditorScene, type Anchor, type Selection } from '../game/EditorScene';

const DRAFT_KEY = 'cleverplay-draft'; // the working copy, kept on every change
const SAVED_KEY = 'cleverplay-levels'; // levels the user saved by name
// Which level was open when Play test started, so coming back from the game reopens it.
const RESUME_KEY = 'cleverplay-editor-resume';
interface Resume {
  currentId: string | null;
  presetId: string | null;
  name: string;
  author: string;
}
function readResume(): Resume | null {
  try {
    return JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as Resume | null;
  } catch {
    return null;
  }
}
// Keys used before the rename. Read as a fallback so existing drafts and saved levels still load.
const LEGACY_DRAFT_KEY = 'ragebait-draft';
const LEGACY_SAVED_KEY = 'ragebait-levels';

interface SavedLevel {
  id: string;
  name: string;
  author: string;
  layout: Layout;
}

/** A change to an object's or group's settings. */
type BehaviourPatch = Partial<Behaviour> & { name?: string; lower?: boolean };

type Axis = 'h' | 'v';

/** Icons drawn on a 24 × 24 grid. Each tool's name shows on hover. */
const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
  {
    tool: 'select',
    label: 'Select / edit',
    icon: <path d="M5 3v17l4.6-4.1 2.9 6.1 2.6-1.2-2.9-6h6.1z" />,
  },
  {
    tool: 'zone',
    label: 'Zone (drag to draw)',
    icon: <rect x="3" y="3" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />,
  },
  { tool: 'block', label: 'Block', icon: <rect x="3" y="3" width="18" height="18" /> },
  { tool: 'spikes', label: 'Spikes', icon: <path d="M1 21 5 9l4 12zm7 0 4-12 4 12zm7 0 4-12 4 12z" /> },
  {
    tool: 'axe',
    label: 'Spinning axe',
    icon: <path fillRule="evenodd" d="M12 3a9 9 0 1 0 0.01 0zM12 8l4 4-4 4-4-4z" />,
  },
  { tool: 'spring', label: 'Spring jumper', icon: <path d="M3 4h18v4H3zm7 4h4v12h-4z" /> },
  {
    tool: 'lifter',
    label: 'Lifter',
    icon: (
      <>
        <rect x="1" y="10" width="6" height="4" />
        <rect x="9" y="10" width="6" height="4" />
        <rect x="17" y="10" width="6" height="4" />
      </>
    ),
  },
  {
    tool: 'start',
    label: 'Start',
    icon: (
      <>
        <circle cx="12" cy="6" r="3.5" />
        <path d="M8 22v-9a4 4 0 0 1 8 0v9z" />
      </>
    ),
  },
  {
    tool: 'door',
    label: 'Exit door',
    icon: (
      <>
        <rect x="6" y="2" width="12" height="20" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="15" cy="13" r="1.5" />
      </>
    ),
  },
  { tool: 'erase', label: 'Erase', icon: <path d="M3 17 12 6l9 7-6 6H8z" /> },
];

const TRASH_ICON = (
  <path
    d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

const SHOULD_LABELS: Record<Should, string> = {
  expand: 'Expand',
  collapse: 'Collapse',
  move: 'Move',
  bounce: 'Move bounce',
  diminish: 'Diminish',
  appear: 'Appear',
  disappear: 'Disappear',
};

const SHOULD_HINTS: Record<Should, string> = {
  expand: 'Grows outward; the edge opposite the chosen side stays put.',
  collapse: 'Shrinks inward and disappears once no size is left. At 0 cells it goes to nothing at once.',
  diminish: 'Shrinks inward, but never disappears.',
  move: 'Slides in the chosen direction.',
  bounce: 'Slides in the chosen direction, waits 0.3 seconds, then slides back.',
  appear: 'Shows up. Usually paired with Initially: Invisible.',
  disappear: 'Removed at once. No cells needed.',
};

const SPEED_LABELS: Record<Speed, string> = { slow: 'Slow', medium: 'Medium', fast: 'Fast' };

const HOW_OPTIONS: Record<Axis, { value: How; label: string }[]> = {
  h: [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
  ],
  v: [
    { value: 'up', label: 'Up' },
    { value: 'down', label: 'Down' },
  ],
};

function loadDraft(): Layout {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? localStorage.getItem(LEGACY_DRAFT_KEY) ?? 'null')) ?? defaultLayout();
  } catch {
    return defaultLayout();
  }
}

function loadSaved(): SavedLevel[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? localStorage.getItem(LEGACY_SAVED_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      const layout = parseLayout(item?.layout);
      if (!layout || typeof item.id !== 'string') return [];
      return [
        {
          id: item.id,
          name: typeof item.name === 'string' ? item.name : 'Untitled',
          author: typeof item.author === 'string' ? item.author : 'anonymous',
          layout,
        },
      ];
    });
  } catch {
    return [];
  }
}

function persistSaved(levels: SavedLevel[]) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(levels));
}

/** User A builds a level by hand and saves, loads, or shares it. */
export function Editor({ notice }: { notice?: string }) {
  const [saved, setSaved] = useState<SavedLevel[]>(loadSaved);
  const [resume] = useState<Resume | null>(readResume);
  // The resume note is only for the first return to the editor.
  useEffect(() => {
    sessionStorage.removeItem(RESUME_KEY);
  }, []);
  const [currentId, setCurrentId] = useState<string | null>(resume?.currentId ?? null);
  // A built-in level that is open. Saving it makes a copy, so the built-in stays unchanged.
  const [presetId, setPresetId] = useState<string | null>(resume?.presetId ?? null);
  const [name, setName] = useState(resume?.name ?? 'My level');
  // The browser tab shows the level being edited.
  useEffect(() => {
    document.title = `${name.trim() || 'Untitled'} · CleverPlay Editor`;
    return () => {
      document.title = 'CleverPlay';
    };
  }, [name]);
  const [author, setAuthor] = useState(resume?.author ?? 'User A');

  // The scene is created from `initial`. Bumping `session` remounts it with a new layout.
  const [initial, setInitial] = useState<Layout>(loadDraft);
  const [session, setSession] = useState(0);
  const layoutRef = useRef<Layout>(initial);
  const [zones, setZones] = useState<Zone[]>(initial.zones);

  const [tool, setTool] = useState<Tool>('select');
  const [selection, setSelection] = useState<Selection>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapSize, setWrapSize] = useState({ w: 0, h: 0 });
  // One square cell: the grid's full height fills the viewport.
  const cell = wrapSize.h ? wrapSize.h / GRID_ROWS : TILE;
  // Short notes appear as a small toast at the bottom left, not in the footer.
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const notify = (text: string) => setToast({ text, id: Date.now() });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (notice) notify(notice);
    // Only the first render: a notice given with the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [shareUrl, setShareUrl] = useState('');

  // Autosave: every 5 seconds, a level that already has a name is saved with its latest changes.
  const savedRef = useRef(saved);
  savedRef.current = saved;
  useEffect(() => {
    if (!currentId) return;
    const timer = window.setInterval(() => {
      const latestLayout = layoutRef.current;
      const latestName = name.trim() || 'Untitled';
      const latestAuthor = author.trim() || 'anonymous';
      const existing = savedRef.current.find((l) => l.id === currentId);
      if (!existing) return;
      const unchanged =
        existing.name === latestName &&
        existing.author === latestAuthor &&
        JSON.stringify(existing.layout) === JSON.stringify(latestLayout);
      if (unchanged) return;
      const next = savedRef.current.map((l) =>
        l.id === currentId ? { ...l, name: latestName, author: latestAuthor, layout: latestLayout } : l,
      );
      savedRef.current = next;
      setSaved(next);
      persistSaved(next);
      notify(`Autosaved "${latestName}".`);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [currentId, name, author]);

  useEffect(() => {
    const onLayout = (layout: Layout) => {
      layoutRef.current = layout;
      setZones(layout.zones);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(layout));
    };
    const onSelection = (sel: Selection) => setSelection(sel);
    const onAnchor = (a: Anchor | null) => setAnchor(a);
    bus.on('layout', onLayout);
    bus.on('selection', onSelection);
    bus.on('anchor', onAnchor);
    return () => {
      bus.off('layout', onLayout);
      bus.off('selection', onSelection);
      bus.off('anchor', onAnchor);
    };
  }, []);

  // When the canvas area changes size (the side column comes and goes), tell Phaser to refit.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setWrapSize({ w: el.clientWidth, h: el.clientHeight });
      window.dispatchEvent(new Event('resize'));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    bus.emit('tool', tool);
  }, [tool]);

  const openLayout = (layout: Layout, levelName: string, levelAuthor: string, id: string | null) => {
    layoutRef.current = layout;
    setInitial(layout);
    setZones(layout.zones);
    setSession((s) => s + 1);
    setCurrentId(id);
    setPresetId(null);
    setName(levelName);
    setAuthor(levelAuthor);
    setSelection(null);
    setShareUrl('');
  };

  const newLevel = () => {
    openLayout(defaultLayout(), 'My level', author, null);
    notify('New level.');
  };

  const loadLevel = (id: string) => {
    const level = saved.find((l) => l.id === id);
    if (!level) return;
    openLayout(level.layout, level.name, level.author, level.id);
    notify(`Loaded "${level.name}".`);
  };

  const loadPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    // Copy the layout, so editing never changes the built-in preset itself.
    openLayout(JSON.parse(JSON.stringify(preset.layout)), preset.name, preset.author, null);
    setPresetId(id);
    notify(`Loaded built-in "${preset.name}". Save to keep your own copy.`);
  };

  const saveLevel = () => {
    if (presetId) {
      // Built-in levels are locked: saving makes a clone, and the clone needs a new name.
      const original = PRESETS.find((p) => p.id === presetId);
      const newName = name.trim();
      if (!newName || PRESETS.some((p) => p.name.toLowerCase() === newName.toLowerCase())) {
        notify(`"${original?.name ?? 'This level'}" is locked. Give your copy a new name, then save.`);
        return;
      }
      const clone: SavedLevel = {
        id: String(Date.now()),
        name: newName,
        author: author.trim() || 'anonymous',
        layout: layoutRef.current,
      };
      const next = [...saved, clone];
      setSaved(next);
      persistSaved(next);
      setCurrentId(clone.id);
      setPresetId(null);
      notify(`Saved a copy of "${original?.name ?? 'the built-in level'}" as "${clone.name}".`);
      return;
    }
    const entry: SavedLevel = {
      id: currentId ?? String(Date.now()),
      name: name.trim() || 'Untitled',
      author: author.trim() || 'anonymous',
      layout: layoutRef.current,
    };
    const next = currentId ? saved.map((l) => (l.id === currentId ? entry : l)) : [...saved, entry];
    setSaved(next);
    persistSaved(next);
    setCurrentId(entry.id);
    notify(`Saved "${entry.name}".`);
  };

  const deleteLevel = () => {
    if (!currentId) return;
    const removed = saved.find((l) => l.id === currentId);
    const next = saved.filter((l) => l.id !== currentId);
    setSaved(next);
    persistSaved(next);
    openLayout(defaultLayout(), 'My level', author, null);
    notify(`Deleted "${removed?.name ?? 'level'}".`);
  };

  const makeLevel = (): Level => ({
    v: 1,
    name: name.trim() || 'Untitled',
    author: author.trim() || 'anonymous',
    ...layoutRef.current,
  });

  const shareLink = () => {
    // Share links point at the site root, so they never carry /editor.
    setShareUrl(`${location.origin}/#/play/${encodeLevel(makeLevel())}`);
    notify('Challenge link ready. Send it to User B.');
  };

  const playTest = () => {
    const note: Resume = { currentId, presetId, name, author };
    sessionStorage.setItem(RESUME_KEY, JSON.stringify(note));
    location.hash = `/play/${encodeLevel(makeLevel())}`;
  };

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl).then(() => notify('Link copied.'));
  };

  const patchSelection = (patch: BehaviourPatch) => bus.emit('updateSelected', patch);
  const patchGroup = (patch: BehaviourPatch) => bus.emit('updateGroup', patch);
  const patchZone = (patch: { name?: string }) => bus.emit('updateZone', patch);
  const patchDoor = (patch: BehaviourPatch) => bus.emit('updateDoor', patch);

  return (
    <div className="editor">
      <header className="topbar">
        <a className="brand" href="/"><span className="brand-clever">Clever</span><span className="brand-dot" aria-hidden="true" /><span className="brand-play">Play</span></a>
        <label>
          Level <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Author <input value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label>
          Saved
          <select
            value={currentId ?? (presetId ? `preset:${presetId}` : '')}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith('preset:')) loadPreset(v.slice('preset:'.length));
              else if (v) loadLevel(v);
              else newLevel();
            }}
          >
            <option value="">— unsaved level —</option>
            <optgroup label="Built-in">
              {PRESETS.map((p) => (
                <option key={p.id} value={`preset:${p.id}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            {saved.length > 0 && (
              <optgroup label="Your levels">
                {saved.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <button onClick={newLevel}>New</button>
        <button onClick={() => bus.emit('clearAll')} title="Remove everything placed, keeping the start and exit door">
          Clear
        </button>
        <button onClick={saveLevel}>Save</button>
        <button onClick={deleteLevel} disabled={!currentId}>
          Delete
        </button>
        <span className="spacer" />
        <button onClick={playTest}>Play test</button>
        <button onClick={shareLink}>Get challenge link</button>
      </header>

      <div
        className="canvas-wrap"
        ref={wrapRef}
        style={{
          ['--cell-x' as string]: `${cell}px`,
          ['--cell-y' as string]: `${cell}px`,
        }}
      >
        <PhaserHost key={session} fill createScene={() => new EditorScene(initial, tool)} />
        <aside className="palette">
          {TOOLS.map((t) => (
            <button
              key={t.tool}
              className={`tool${tool === t.tool ? ' active' : ''}`}
              data-name={t.label}
              aria-label={t.label}
              onClick={() => setTool(t.tool)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {t.icon}
              </svg>
            </button>
          ))}
        </aside>
        {selection && anchor && (
          <div className="float" style={floatStyle(cell)}>
            <div className="float-scroll">
              {selectionPanel(selection, zones, patchSelection, patchGroup, patchZone, patchDoor)}
            </div>
          </div>
        )}
        {selection?.type === 'multi' && anchor && (
          <button
            className="trash-in-place"
            style={{ left: anchor.right - 34, top: anchor.top + 6 }}
            title="Delete these blocks"
            aria-label="Delete these blocks"
            onClick={() => bus.emit('deleteSelected')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {TRASH_ICON}
            </svg>
          </button>
        )}
      </div>


      {shareUrl && (
        <footer className="status">
          <input className="share" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
          <button onClick={copyLink}>Copy</button>
        </footer>
      )}
      {toast && (
        <div className="toast" key={toast.id} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** Places the floating settings box beside the selection, kept inside the canvas area. */
const FLOAT_W = 290;

/** The config box runs from two cells down the top to five cells up from the bottom, on the right. */
function floatStyle(cell: number): CSSProperties {
  return { top: 2 * cell, bottom: 5 * cell, right: cell, width: FLOAT_W };
}

/** The settings for whatever is selected. */
function selectionPanel(
  selection: NonNullable<Selection>,
  zones: Zone[],
  patchSelection: (p: BehaviourPatch) => void,
  patchGroup: (p: BehaviourPatch) => void,
  patchZone: (p: { name?: string }) => void,
  patchDoor: (p: BehaviourPatch) => void,
): ReactNode {
  switch (selection.type) {
    case 'object':
      return <ObjectPanel obstacle={selection.obstacle} zones={zones} patch={patchSelection} />;
    case 'zone':
      return <ZonePanel zone={selection.zone} patch={patchZone} />;
    case 'group':
      return <GroupPanel group={selection.group} cells={selection.cells} zones={zones} patch={patchGroup} />;
    case 'door':
      return (
        <BehaviourPanel
          heading="Exit door"
          behaviour={selection.behaviour}
          shouldOptions={[...SHOULDS]}
          zones={zones}
          patch={patchDoor}
        />
      );
    case 'multi':
      return <MultiPanel count={selection.count} />;
  }
}

function IntInput({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max?: number;
  onChange: (n: number) => void;
}) {
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      className="small"
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isInteger(n)) onChange(Math.max(min, max === undefined ? n : Math.min(max, n)));
      }}
    />
  );
}

/**
 * The settings box for the selected object or block group, in the same order every time:
 * Initially, Should, How, By how much, When, Delay. Each label sits on the left, its input on the right.
 */
function BehaviourPanel({
  heading,
  note,
  behaviour: b,
  shouldOptions,
  zones,
  patch,
  children,
}: {
  heading: string;
  note?: string;
  behaviour: Behaviour;
  shouldOptions: Should[];
  zones: Zone[];
  patch: (p: BehaviourPatch) => void;
  children?: ReactNode;
}) {
  const should = b.should;
  const how: How = b.how ?? 'right';
  const axis: Axis = how === 'left' || how === 'right' ? 'h' : 'v';
  const hasAction = should !== undefined && should !== 'appear' && should !== 'disappear';
  const whenOn = b.when !== undefined;

  const setShould = (value: string) => {
    if (value === '') patch({ should: undefined, how: undefined, cells: undefined });
    else if (value === 'disappear') patch({ should: 'disappear', how: undefined, cells: undefined });
    else patch({ should: value as Should, how: b.how ?? 'right', cells: b.cells ?? 1 });
  };

  const setAxis = (next: Axis) => patch({ how: next === 'h' ? 'right' : 'up' });

  const setWhen = (mode: '' | 'enter' | 'jump') => {
    if (mode === '') patch({ when: undefined });
    else patch({ when: { zone: b.when?.zone ?? zones[0]?.id ?? '', on: mode } });
  };

  return (
    <div className="panel">
      <h4>{heading}</h4>
      {note && <p className="kind">{note}</p>}
      <div className="fields">
        <label>
          <span>Initially</span>
          <select value={b.initially} onChange={(e) => patch({ initially: e.target.value as Behaviour['initially'] })}>
            <option value="visible">Visible</option>
            <option value="invisible">Invisible</option>
          </select>
        </label>

        <label>
          <span>Should</span>
          <select value={should ?? ''} onChange={(e) => setShould(e.target.value)}>
            <option value="">Nothing</option>
            {shouldOptions.map((s) => (
              <option key={s} value={s}>
                {SHOULD_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {should && <p className="hint">{SHOULD_HINTS[should]}</p>}

        {hasAction && (
          <>
            <label>
              <span>Direction</span>
              <select value={axis} onChange={(e) => setAxis(e.target.value as Axis)}>
                <option value="h">Horizontally</option>
                <option value="v">Vertically</option>
              </select>
            </label>
            <label>
              <span>Side</span>
              <select value={how} onChange={(e) => patch({ how: e.target.value as How })}>
                {HOW_OPTIONS[axis].map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>By how much</span>
              <span>
                <IntInput value={b.cells ?? 1} min={should === 'collapse' ? 0 : 1} onChange={(n) => patch({ cells: n })} /> cells
              </span>
            </label>
            <label>
              <span>Speed</span>
              <select value={b.speed ?? 'medium'} onChange={(e) => patch({ speed: e.target.value as Speed })}>
                {(['slow', 'medium', 'fast'] as Speed[]).map((s) => (
                  <option key={s} value={s}>
                    {SPEED_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <label>
          <span>When</span>
          <select
            value={whenOn ? (b.when?.on === 'jump' ? 'jump' : 'enter') : ''}
            disabled={zones.length === 0 && !whenOn}
            onChange={(e) => setWhen(e.target.value as '' | 'enter' | 'jump')}
          >
            <option value="">Acts on its own</option>
            <option value="enter">Enters a zone</option>
            <option value="jump">Jumps in a zone</option>
          </select>
        </label>
        {whenOn && (
          <label>
            <span>Zone</span>
            <select value={b.when?.zone} onChange={(e) => patch({ when: { zone: e.target.value, on: b.when?.on } })}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {zones.length === 0 && <p className="hint">Draw a zone first (Zone tool) to trigger this.</p>}

        <label>
          <span>Delay</span>
          <span>
            <input
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={b.delay ?? 0}
              className="small"
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) patch({ delay: Math.min(60, Math.max(0, n)) });
              }}
            />{' '}
            seconds
          </span>
        </label>
      </div>
      {!whenOn && hasAction && <p className="hint">Without a trigger it repeats on its own.</p>}
      {!whenOn && b.initially === 'invisible' && <p className="hint">Invisible with no trigger, it never shows.</p>}

      {children}
    </div>
  );
}

function ObjectPanel({
  obstacle: o,
  zones,
  patch,
}: {
  obstacle: Obstacle;
  zones: Zone[];
  patch: (p: BehaviourPatch) => void;
}) {
  return (
    <BehaviourPanel
      heading={KIND_LABELS[o.kind]}
      behaviour={o}
      shouldOptions={shouldsFor(o.kind)}
      zones={zones}
      patch={patch}
    >
      <button className="danger" onClick={() => bus.emit('deleteSelected')}>
        Delete
      </button>
    </BehaviourPanel>
  );
}

function GroupPanel({
  group,
  cells,
  zones,
  patch,
}: {
  group: BlockGroup;
  cells: number;
  zones: Zone[];
  patch: (p: BehaviourPatch) => void;
}) {
  return (
    <BehaviourPanel
      heading="Block group"
      note={`${cells} blocks`}
      behaviour={group}
      shouldOptions={[...SHOULDS]}
      zones={zones}
      patch={patch}
    >
      <button onClick={() => bus.emit('ungroupSelected')}>Ungroup</button>
      <button className="danger" onClick={() => bus.emit('deleteSelected')}>
        Delete blocks
      </button>
    </BehaviourPanel>
  );
}

/** Several blocks selected: tag them as one group. */
function MultiPanel({ count }: { count: number }) {
  const [groupName, setGroupName] = useState('');
  return (
    <div className="panel">
      <h4>Selection</h4>
      <p className="kind">{count} blocks selected</p>
      <label>
        Group name{' '}
        <input value={groupName} maxLength={20} placeholder="Auto" onChange={(e) => setGroupName(e.target.value)} />
      </label>
      <button onClick={() => bus.emit('groupSelected', groupName)}>Group these blocks</button>
      <p className="hint">Shift+click to add or remove blocks. Click a block that is in a group to edit the group.</p>
    </div>
  );
}

function ZonePanel({ zone, patch }: { zone: Zone; patch: (p: { name?: string }) => void }) {
  return (
    <div className="panel">
      <h4>Zone</h4>
      <label>
        Name <input value={zone.name} maxLength={20} onChange={(e) => patch({ name: e.target.value })} />
      </label>
      <p className="hint">
        {zone.w} × {zone.h} tiles. Select an object and choose this zone under When.
      </p>
      <button className="danger" onClick={() => bus.emit('deleteSelected')}>
        Delete zone
      </button>
    </div>
  );
}
