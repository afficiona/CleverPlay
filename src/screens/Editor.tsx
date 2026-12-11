import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PhaserHost } from '../components/PhaserHost';
import { bus } from '../game/bus';
import { PRESETS } from '../game/presets';
import {
  CELLS_DEFAULT,
  GRID_ROWS,
  KIND_LABELS,
  MAX_CELLS,
  SPEED_DEFAULT,
  SPEED_MAX,
  SPEED_MIN,
  TILE,
  collidesOf,
  deadlyOf,
  defaultLayout,
  encodeLevel,
  movementOf,
  parseLayout,
  type Behaviour,
  type BlockGroup,
  type How,
  type Layer,
  type Layout,
  type Level,
  type Obstacle,
  type ObstacleKind,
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

/** Arrow icons point up; this turns each one to its direction. */
const ARROW_TURN: Record<How, number> = { up: 0, right: 90, down: 180, left: 270 };

/** Icons drawn on a 24 × 24 grid. Each tool's name shows on hover. */
const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
  {
    tool: 'select',
    label: 'Select / edit',
    icon: <path d="M5 3v17l4.6-4.1 2.9 6.1 2.6-1.2-2.9-6h6.1z" />,
  },
  {
    tool: 'zone',
    label: 'Trigger (drag to draw)',
    // A thunder bolt: the trigger's area is drawn by dragging.
    icon: <path d="M13.5 2 4 14h7l-1.5 8L20 10h-7z" />,
  },
  {
    tool: 'action',
    label: 'Action: click a trigger, then the object it moves',
    icon: (
      <>
        <circle cx="5" cy="5" r="3" />
        <path d="M7.5 7.5 16 16" fill="none" stroke="currentColor" strokeWidth="2" />
        <rect x="14" y="14" width="7" height="7" />
      </>
    ),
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

  // The scene says which layer it is on, and the toolbar button shows it.
  const [layer, setLayer] = useState<Layer>(1);
  useEffect(() => {
    bus.on('layer', setLayer);
    return () => {
      bus.off('layer', setLayer);
    };
  }, []);

  // The Action tool tells the user what to click next.
  useEffect(() => {
    const show = (text: string) => setToast({ text, id: Date.now() });
    bus.on('actionStep', show);
    return () => {
      bus.off('actionStep', show);
    };
  }, []);

  // Escape closes the settings box and puts the cursor back on Select. A field being typed in loses focus first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const active = document.activeElement as HTMLElement | null;
      if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) active.blur();
      setTool('select');
      bus.emit('deselect');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
          <button
            type="button"
            className="tool layer-toggle"
            onClick={() => bus.emit('toggleLayer')}
            title={`Layer ${layer}. Click to switch to layer ${layer === 1 ? 2 : 1}. Objects on the two layers can share a cell.`}
            aria-label={`Layer ${layer}, switch to layer ${layer === 1 ? 2 : 1}`}
          >
            L{layer}
          </button>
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
          kind="block"
          behaviour={selection.behaviour}
          visibilityOnly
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
  className = "small",
}: {
  value: number;
  min: number;
  max?: number;
  onChange: (n: number) => void;
  className?: string;
}) {
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      className={className}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isInteger(n)) onChange(Math.max(min, max === undefined ? n : Math.min(max, n)));
      }}
    />
  );
}

/** A toggle: the label on the left, On or Off on the right. */
function Switch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="switch-row">
      <div>
        <span>{label}</span>
        <p className="hint">{hint}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
        {on ? 'On' : 'Off'}
      </button>
    </div>
  );
}

/**
 * The settings box for the selected object, block group or exit door. Changes apply as they are set.
 * Properties: Visibility, Collision, Deadly. Movement: hidden until set. Distance (cells), Direction, Speed 1 to 6.
 */
function BehaviourPanel({
  heading,
  note,
  kind,
  behaviour: b,
  visibilityOnly = false,
  triggerName,
  patch,
  children,
}: {
  heading: string;
  note?: string;
  kind: ObstacleKind;
  behaviour: Behaviour;
  visibilityOnly?: boolean;
  /** The trigger that starts this object's movement, if it has one. */
  triggerName?: string;
  patch: (p: BehaviourPatch) => void;
  children?: ReactNode;
}) {
  const move = movementOf(b);
  const moving = move !== null;
  const distance = move?.cells ?? CELLS_DEFAULT;
  const direction: How = move?.how ?? 'up';
  const speed = typeof b.speed === 'number' ? b.speed : SPEED_DEFAULT;
  // Movement is set with the Movement settings. An older level's action is replaced when they are changed.
  const patchMovement = (p: BehaviourPatch) => patch({ ...p, should: undefined });
  const removeMovement = () => patch({ should: undefined, how: undefined, cells: undefined, speed: undefined });

  return (
    <div className="panel">
      <h4>{heading}</h4>
      {note && <p className="kind">{note}</p>}

      {b.when && (
        <div className="trigger-row">
          <span>
            Starts when the hero enters <strong>{triggerName ?? 'a missing trigger'}</strong>
          </span>
          <button type="button" onClick={() => patch({ when: undefined })}>
            Remove
          </button>
        </div>
      )}

      <h5 className="section-title">Properties</h5>
      <Switch
        label="Visibility"
        hint="On: shown from the start."
        on={b.initially === 'visible'}
        onChange={(on) => patch({ initially: on ? 'visible' : 'invisible' })}
      />
      {!visibilityOnly && (
        <>
          <Switch
            label="Collision"
            hint="On: the hero collides with it."
            on={collidesOf(b, kind)}
            onChange={(on) => patch({ collides: on })}
          />
          <Switch label="Deadly" hint="On: touching it kills the hero." on={deadlyOf(b, kind)} onChange={(on) => patch({ deadly: on })} />
        </>
      )}

      {!visibilityOnly && moving && (
        <>
          <div className="movement-head">
            <h5 className="section-title">Movement</h5>
            <button
              type="button"
              className="icon-btn"
              aria-label="Remove movement"
              title="Remove all movement settings"
              onClick={removeMovement}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6 L18 18 M18 6 L6 18" />
              </svg>
            </button>
          </div>
          <div className="mv-rows">
            <div className="mv-row">
              <span className="mv-label">Distance</span>
              <span className="mv-stepper">
                <button
                  type="button"
                  className="mv-step"
                  aria-label="Fewer cells"
                  disabled={distance <= 1}
                  onClick={() => patchMovement({ cells: Math.max(1, distance - 1), how: direction })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 5 L8 12 L15 19" />
                  </svg>
                </button>
                <IntInput
                  value={distance}
                  min={1}
                  max={MAX_CELLS}
                  className="mv-number"
                  onChange={(n) => patchMovement({ cells: n, how: direction })}
                />
                <button
                  type="button"
                  className="mv-step"
                  aria-label="More cells"
                  disabled={distance >= MAX_CELLS}
                  onClick={() => patchMovement({ cells: Math.min(MAX_CELLS, distance + 1), how: direction })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 5 L16 12 L9 19" />
                  </svg>
                </button>
              </span>
            </div>

            <div className="mv-row">
              <span className="mv-label">Direction</span>
              <span className="mv-dirs" role="group" aria-label="Direction">
                {(["up", "down", "left", "right"] as How[]).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    className={`mv-dir${direction === dir ? " on" : ""}`}
                    aria-pressed={direction === dir}
                    aria-label={`Direction ${dir}`}
                    onClick={() => patchMovement({ how: dir })}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${ARROW_TURN[dir]}deg)` }}>
                      <path d="M12 4 L21 17 L3 17 Z" />
                    </svg>
                  </button>
                ))}
              </span>
            </div>

            <div className="mv-row">
              <span className="mv-label" id="speed-label">Speed</span>
              <span className="mv-speed">
                <input
                  type="range"
                  className="mv-slider"
                  min={SPEED_MIN}
                  max={SPEED_MAX}
                  step={1}
                  value={speed}
                  aria-labelledby="speed-label"
                  onChange={(e) => patchMovement({ speed: Number(e.target.value) })}
                />
                <span className="mv-value">{speed}</span>
              </span>
            </div>
          </div>
        </>
      )}

      {children}

      {!visibilityOnly && !moving && (
        <button type="button" className="movement-add" onClick={() => patchMovement({ cells: CELLS_DEFAULT, how: 'up', speed: SPEED_DEFAULT })}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 12 H17 M13 8 L17 12 L13 16" />
          </svg>
          Movement
        </button>
      )}
    </div>
  );
}


function ObjectPanel({ obstacle: o, zones, patch }: { obstacle: Obstacle; zones: Zone[]; patch: (p: BehaviourPatch) => void }) {
  return (
    <BehaviourPanel
      heading={KIND_LABELS[o.kind]}
      kind={o.kind}
      behaviour={o}
      triggerName={o.when ? zones.find((z) => z.id === o.when?.zone)?.name : undefined}
      patch={patch}
    />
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
      kind="block"
      behaviour={group}
      triggerName={group.when ? zones.find((z) => z.id === group.when?.zone)?.name : undefined}
      patch={patch}
    >
      <button onClick={() => bus.emit('ungroupSelected')}>Ungroup</button>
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
      <h4>Trigger</h4>
      <label>
        Name <input value={zone.name} maxLength={20} onChange={(e) => patch({ name: e.target.value })} />
      </label>
      <p className="hint">
        {zone.w} × {zone.h} tiles. Use the Action tool: click this trigger, then the object it should move.
      </p>
      <button className="danger" onClick={() => bus.emit('deleteSelected')}>
        Delete trigger
      </button>
    </div>
  );
}
