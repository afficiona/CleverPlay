import { useEffect, useState } from 'react';
import { Editor, loadSaved, playTestReturn } from './screens/Editor';
import { EditorList } from './screens/EditorList';
import { Landing } from './screens/Landing';
import { Play } from './screens/Play';
import { Select } from './screens/Select';
import { decodeLevel, type Level } from './game/format';
import { PRESETS } from './game/presets';

type Route =
  | { kind: 'landing' }
  | { kind: 'select'; notice?: string }
  | { kind: 'list'; notice?: string }
  | { kind: 'editor'; levelId?: string; builtinId?: string }
  | { kind: 'play'; key: string; level: Level; returnTo: string };

/** A built-in level as a playable level. */
function presetLevel(id: string): Level | null {
  const p = PRESETS.find((x) => x.id === id);
  return p ? { v: 1, name: p.name, author: p.author, ...p.layout } : null;
}

/** The editor's address: the level list when the user has levels, otherwise the editor itself. */
function editorRoute(): Route {
  return loadSaved().length > 0 ? { kind: 'list' } : { kind: 'editor' };
}

function readRoute(): Route {
  // A shared link always plays, wherever it was opened.
  const shared = location.hash.match(/^#\/play\/(.+)$/);
  if (shared) {
    const level = decodeLevel(shared[1]);
    return level
      ? { kind: 'play', key: location.hash, level, returnTo: playTestReturn() ?? '/play/editor' }
      : { kind: 'select', notice: 'That challenge link is broken.' };
  }

  const path = location.pathname.replace(/\/+$/, '');
  if (path === '/play') return { kind: 'select' };
  // /editor is the old address of the editor; it now opens the same page as /play/editor.
  if (path === '/play/editor' || path === '/editor') return editorRoute();
  if (path === '/play/editor/new') return { kind: 'editor', levelId: 'new' };

  const featured = path.match(/^\/play\/editor\/featured\/(.+)$/);
  if (featured) {
    const id = decodeURIComponent(featured[1]);
    return PRESETS.some((p) => p.id === id)
      ? { kind: 'editor', builtinId: id }
      : { kind: 'select', notice: 'That featured level does not exist.' };
  }

  const edit = path.match(/^\/play\/editor\/(.+)$/);
  if (edit) {
    const id = decodeURIComponent(edit[1]);
    return loadSaved().some((l) => l.id === id)
      ? { kind: 'editor', levelId: id }
      : { kind: 'list', notice: 'That level is no longer saved.' };
  }

  const play = path.match(/^\/play\/level\/(.+)$/);
  if (play) {
    const id = decodeURIComponent(play[1]);
    const level = presetLevel(id);
    return level
      ? { kind: 'play', key: path, level, returnTo: `/play/editor/featured/${id}` }
      : { kind: 'select', notice: 'That level does not exist.' };
  }

  return { kind: 'landing' };
}

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
    };
  }, []);
  return route;
}

// Routes:
//   /                        landing page
//   /play                    pick a featured level, or create one
//   /play/level/<id>         play a featured level
//   /play/editor             your levels (or the editor, when you have none)
//   /play/editor/new         a new level in the editor
//   /play/editor/<id>        edit one of your levels
//   /play/editor/featured/<id> edit a copy of a featured level
//   /#/play/<data>           play a shared level, from any page
export default function App() {
  const route = useRoute();

  if (route.kind === 'play') {
    return <Play key={route.key} level={route.level} returnTo={route.returnTo} />;
  }
  if (route.kind === 'editor') {
    return <Editor key={route.levelId ?? route.builtinId ?? 'editor'} levelId={route.levelId} builtinId={route.builtinId} />;
  }
  if (route.kind === 'list') {
    return <EditorList notice={route.notice} />;
  }
  if (route.kind === 'select') {
    return <Select notice={route.notice} />;
  }
  return <Landing />;
}
