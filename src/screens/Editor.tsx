import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { PhaserHost } from '../components/PhaserHost';
import { bus } from '../game/bus';
import { PRESETS, type Preset } from '../game/presets';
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
  /** The editor address the Play test started from, so the Editor button on the play page goes back to it. */
  returnTo?: string;
}
/** Where the editor was when a Play test started, if a Play test is in progress. */
export function playTestReturn(): string | null {
  return readResume()?.returnTo ?? null;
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

/** Each tool's icon is a pack icon. Each tool's name shows on hover. */
const TOOLS: { tool: Tool; label: string; icon: IconName }[] = [
  { tool: 'select', label: 'Select', icon: 'select' },
  { tool: 'action', label: 'Connect', icon: 'action' },
  { tool: 'erase', label: 'Erase', icon: 'erase' },
  // The objects shown in the bottom bar, left to right.
  { tool: 'block', label: 'Tile', icon: 'block' },
  { tool: 'door', label: 'Door', icon: 'door' },
  { tool: 'start', label: 'Hero', icon: 'start' },
  { tool: 'spikes', label: 'Spike', icon: 'spikes' },
  { tool: 'axe', label: 'Sawblade', icon: 'axe' },
  { tool: 'spring', label: 'Spring', icon: 'spring' },
  // The trigger is a thunder bolt: its area is drawn by dragging.
  { tool: 'zone', label: 'Trigger', icon: 'zone' },
  { tool: 'small-spike', label: 'Small spike', icon: 'small-spike' },
  { tool: 'coin', label: 'Coin', icon: 'coin' },
  { tool: 'lifter', label: 'One-way', icon: 'lifter' },
];

/** The objects in the bottom bar, in order. */
const BAR_TOOLS: Tool[] = ['block', 'door', 'start', 'spikes', 'axe', 'spring', 'zone', 'small-spike', 'coin', 'lifter'];



function loadDraft(): Layout {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? localStorage.getItem(LEGACY_DRAFT_KEY) ?? 'null')) ?? defaultLayout();
  } catch {
    return defaultLayout();
  }
}

export function loadSaved(): SavedLevel[] {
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
/**
 * /play/editor. `levelId` opens one of the user's levels (Edit); 'new' starts a blank level.
 * `builtinId` opens a copy of a built-in level. With none of these, the working copy (draft) opens, or any Play test that was just returned from.
 */
export function Editor({ notice, levelId, builtinId }: { notice?: string; levelId?: string; builtinId?: string }) {
  const [saved, setSaved] = useState<SavedLevel[]>(loadSaved);
  const fresh = levelId === 'new';
  const [opened] = useState<SavedLevel | null>(() => (levelId && !fresh ? loadSaved().find((l) => l.id === levelId) ?? null : null));
  const [resumeRaw] = useState<Resume | null>(readResume);
  const [builtin] = useState<Preset | null>(() => (builtinId ? PRESETS.find((p) => p.id === builtinId) ?? null : null));
  // A return from a Play test restores the working copy, unsaved changes included.
  const resume = resumeRaw;
  // The resume note is only for the first return to the editor.
  useEffect(() => {
    sessionStorage.removeItem(RESUME_KEY);
  }, []);
  const [currentId, setCurrentId] = useState<string | null>(resume ? resume.currentId : opened?.id ?? null);
  // A built-in level that is open. Saving it makes a copy, so the built-in stays unchanged.
  const [presetId, setPresetId] = useState<string | null>(resume ? resume.presetId : builtin?.id ?? null);
  const [name, setName] = useState(resume ? resume.name : builtin?.name ?? opened?.name ?? 'My level');
  // The browser tab shows the level being edited.
  useEffect(() => {
    document.title = `${name.trim() || 'Untitled'} · CleverPlay Editor`;
    return () => {
      document.title = 'CleverPlay';
    };
  }, [name]);
  const [author, setAuthor] = useState(resume ? resume.author : builtin?.author ?? opened?.author ?? 'User A');

  // The scene is created from `initial`. Bumping `session` remounts it with a new layout.
  // A built-in level is copied, so editing never changes the built-in itself.
  const [initial, setInitial] = useState<Layout>(() => {
    if (resume) return loadDraft();
    if (builtin) return JSON.parse(JSON.stringify(builtin.layout));
    return opened?.layout ?? (fresh ? defaultLayout() : loadDraft());
  });
  const [session, setSession] = useState(0);
  const layoutRef = useRef<Layout>(initial);
  // Undo and redo: each change pushes the layout from before it. Changes within half a second (a drag) count as one.
  const undoStack = useRef<Layout[]>([]);
  const redoStack = useRef<Layout[]>([]);
  const lastChange = useRef(0);
  const [zones, setZones] = useState<Zone[]>(initial.zones);

  const [tool, setTool] = useState<Tool>('select');
  const [selection, setSelection] = useState<Selection>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapSize, setWrapSize] = useState({ w: 0, h: 0 });
  // One square cell: the grid's full height fills the viewport.
  // The canvas area has a 12 px margin inside it (see .canvas-wrap), so the grid's height is 24 px less.
  const cell = wrapSize.h ? (wrapSize.h - 24) / GRID_ROWS : TILE;
  // Short notes appear as a small toast at the bottom left, not in the footer.
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const notify = (text: string) => setToast({ text, id: Date.now() });

  // The name dialog: opened by Save or Danger Save, asks for the level's name, then runs that save.
  const [nameDialog, setNameDialog] = useState<'save' | 'danger' | null>(null);
  const [draftName, setDraftName] = useState('');
  const [nameError, setNameError] = useState('');
  const openNameDialog = (mode: 'save' | 'danger') => {
    setDraftName(name);
    setNameError('');
    setNameDialog(mode);
  };
  const confirmName = () => {
    const chosen = draftName.trim();
    if (!chosen) {
      setNameError('Give the level a name.');
      return;
    }
    const mode = nameDialog;
    setNameDialog(null);
    if (mode === 'danger') void dangerSave(chosen);
    else saveLevel(chosen);
  };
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

  /** Restores a layout: the scene is rebuilt from it. */
  const restoreLayout = (layout: Layout) => {
    layoutRef.current = layout;
    lastChange.current = 0;
    setInitial(layout);
    setZones(layout.zones);
    localStorage.setItem(DRAFT_KEY, JSON.stringify(layout));
    setSession((n) => n + 1);
  };
  const undo = () => {
    const previous = undoStack.current.pop();
    if (!previous) return;
    redoStack.current.push(layoutRef.current);
    restoreLayout(previous);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(layoutRef.current);
    restoreLayout(next);
  };

  useEffect(() => {
    const onLayout = (layout: Layout) => {
      const before = layoutRef.current;
      if (JSON.stringify(before) !== JSON.stringify(layout)) {
        const now = Date.now();
        if (now - lastChange.current > 500) {
          undoStack.current.push(before);
          if (undoStack.current.length > 200) undoStack.current.shift();
          redoStack.current = [];
        }
        lastChange.current = now;
      }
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
    notify(`Loaded featured "${preset.name}". Save to keep your own copy.`);
  };

  // Save asks for the name first (see the name dialog), so the chosen name is passed in.
  const saveLevel = (levelName: string = name) => {
    setName(levelName.trim());
    if (presetId) {
      // Built-in levels are locked: saving makes a clone, and the clone needs a new name.
      const original = PRESETS.find((p) => p.id === presetId);
      const newName = levelName.trim();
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
      notify(`Saved a copy of "${original?.name ?? 'the featured level'}" as "${clone.name}".`);
      return;
    }
    const entry: SavedLevel = {
      id: currentId ?? String(Date.now()),
      name: levelName.trim() || 'Untitled',
      author: author.trim() || 'anonymous',
      layout: layoutRef.current,
    };
    const next = currentId ? saved.map((l) => (l.id === currentId ? entry : l)) : [...saved, entry];
    setSaved(next);
    persistSaved(next);
    setCurrentId(entry.id);
    notify(`Saved "${entry.name}".`);
  };

  // Development only: saves locally as Save does, then adds or replaces the level in the built-in list.
  const dangerSave = async (levelName: string) => {
    saveLevel(levelName);
    const res = await fetch('/api/builtin-level', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: levelName.trim(), author: author.trim(), layout: layoutRef.current }),
    });
    const data = (await res.json().catch(() => ({}))) as { name?: string; replaced?: boolean; error?: string };
    if (!res.ok) return notify(data.error ?? 'Danger Save failed.');
    notify(`${data.replaced ? 'Replaced' : 'Added'} featured "${data.name}". Reload the page to see it in the list.`);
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
    const note: Resume = { currentId, presetId, name, author, returnTo: location.pathname };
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

  // The header is removed for now, so these are not reachable from the page. Kept so they are not lost.
  void [newLevel, loadLevel, loadPreset, deleteLevel];

  /** A tool button in the menu, placed by its style. */
  const menuTool = (t: Tool, style: CSSProperties) => {
    const info = TOOLS.find((x) => x.tool === t);
    if (!info) return null;
    return (
      <button
        key={t}
        type="button"
        className={`menu-btn${tool === t ? ' active' : ''}`}
        aria-label={info.label}
        title={info.label}
        style={style}
        onClick={() => setTool(t)}
      >
        <Icon name={info.icon} />
      </button>
    );
  };

  return (
    <div className="editor theme-menu">

      <div
        className="canvas-wrap"
        ref={wrapRef}
        style={{
          ['--cell-x' as string]: `${cell}px`,
          ['--cell-y' as string]: `${cell}px`,
        }}
      >
        <PhaserHost key={session} fill createScene={() => new EditorScene(initial, tool)} />
        {toast && (
          <div className="toast" key={toast.id} role="status">
            {toast.text}
          </div>
        )}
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
            <Icon name="trash" />
          </button>
        )}
      </div>


      {/* Left column, as in the reference: back, select, marquee, undo, redo, connect, erase; trash at the bottom. */}
      <div className="menu-col menu-left" aria-hidden="true" />
      <a className="menu-btn orange" href="/play" aria-label="Back" title="Back to the level select" style={{ left: 25, top: 26 }}>
        <Icon name="back" />
      </a>
      {menuTool('select', { left: 25, top: 128 })}
      <button type="button" className="menu-btn" aria-label="Marquee" title="Marquee: drag to select several" style={{ left: 25, top: 185 }} onClick={() => setTool('select')}>
        <Icon name="marquee" />
      </button>
      <button type="button" className="menu-btn" aria-label="Undo" title="Undo" style={{ left: 25, top: 249 }} onClick={undo}>
        <Icon name="undo" />
      </button>
      <button type="button" className="menu-btn" aria-label="Redo" title="Redo" style={{ left: 25, top: 313 }} onClick={redo}>
        <Icon name="redo" />
      </button>
      {menuTool('action', { left: 25, top: 376 })}
      {menuTool('erase', { left: 25, top: 438 })}
      <button type="button" className="menu-btn danger" aria-label="Clear the whole level" title="Clear the whole level" style={{ left: 25, bottom: 147 }} onClick={() => bus.emit('clearAll')}>
        <Icon name="trash" />
      </button>

      {/* Right column: palette at the top (no action yet); save and share at the bottom. */}
      <div className="menu-col menu-right" aria-hidden="true" />
      <button type="button" className="menu-btn" aria-label="Palette" title="Palette" style={{ right: 47, top: 26 }}>
        <Icon name="palette" />
      </button>
      <button type="button" className="menu-btn orange" aria-label="Save" title="Save" style={{ right: 47, bottom: 210 }} onClick={() => openNameDialog('save')}>
        <Icon name="save" />
      </button>
      {import.meta.env.DEV && (
        <button type="button" className="menu-btn danger" aria-label="Danger Save" title="Danger Save: also adds this level to the featured levels" style={{ right: 47, bottom: 273 }} onClick={() => openNameDialog('danger')}>
          <Icon name="save" />
        </button>
      )}
      <button type="button" className="menu-btn orange soft" aria-label="Share" title="Get challenge link" style={{ right: 47, bottom: 147 }} onClick={shareLink}>
        <Icon name="share" />
      </button>

      {/* Bottom bar: layer on the left, the objects centred (95.4 px apart), play on the right. */}
      {nameDialog && (
        <div className="name-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setNameDialog(null)}>
          <form
            className="name-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="name-dialog-title"
            onSubmit={(e) => {
              e.preventDefault();
              confirmName();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setNameDialog(null);
            }}
          >
            <h2 id="name-dialog-title">{nameDialog === 'danger' ? 'Danger Save' : 'Save level'}</h2>
            <label className="name-dialog-field">
              Level name
              <input
                autoFocus
                value={draftName}
                maxLength={40}
                placeholder="Name your level"
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setNameError('');
                }}
              />
            </label>
            {nameError && <p className="name-dialog-error">{nameError}</p>}
            <div className="name-dialog-actions">
              <button type="button" onClick={() => setNameDialog(null)}>
                Cancel
              </button>
              <button type="submit" className="primary">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
      <div className="palette palette-bar" aria-label="Objects">
        <button
          type="button"
          className="menu-btn layer"
          onClick={() => bus.emit('toggleLayer')}
          title={`Layer ${layer}. Click to switch to layer ${layer === 1 ? 2 : 1}. Objects on the two layers can share a cell.`}
          aria-label={`Layer ${layer}, switch to layer ${layer === 1 ? 2 : 1}`}
        >
          {/* Two stacked rectangles: the top is layer 1's colour, the bottom is layer 2's. */}
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <rect x="3" y="3" width="18" height="8" fill="#109eb7" />
            <rect x="3" y="13" width="18" height="8" fill="#2e2e2e" />
          </svg>
        </button>
        {BAR_TOOLS.map((t, i) => {
          const info = TOOLS.find((x) => x.tool === t);
          if (!info) return null;
          const k = i - 5; // Tile is 5 steps left of the centre; One-way is 4 steps right
          return (
            <div key={t} className="bar-item" style={{ left: `calc(50% + ${k * 95.4 - 32}px)` }}>
              <span className="bar-label">{info.label}</span>
              <button
                type="button"
                className={`menu-btn${tool === t ? ' active' : ''}${t === 'zone' ? ' trigger' : ''}${t === 'coin' ? ' coin' : ''}`}
                aria-label={info.label}
                title={info.label}
                onClick={() => setTool(t)}
              >
                <Icon name={info.icon} />
              </button>
            </div>
          );
        })}
        <button type="button" className="menu-btn orange play" onClick={playTest} title="Play test" aria-label="Play">
          <Icon name="play" />
          <span>Play</span>
        </button>
      </div>
      {shareUrl && (
        <footer className="status">
          <input className="share" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
          <button onClick={copyLink}>Copy</button>
        </footer>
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
              <Icon name="cross" />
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
                  <Icon name="left" />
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
                  <Icon name="right" />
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
                    <Icon name={dir} />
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
          <Icon name="movement" />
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
