import { useEffect, useState } from 'react';
import { Editor } from './screens/Editor';
import { Landing } from './screens/Landing';
import { Play } from './screens/Play';
import { decodeLevel, type Level } from './game/format';

type Route =
  | { kind: 'landing' }
  | { kind: 'editor'; notice?: string }
  | { kind: 'play'; hash: string; level: Level };

function readRoute(): Route {
  // A shared link always plays, wherever it was opened.
  const shared = location.hash.match(/^#\/play\/(.+)$/);
  if (shared) {
    const level = decodeLevel(shared[1]);
    return level
      ? { kind: 'play', hash: location.hash, level }
      : { kind: 'editor', notice: 'That challenge link is broken.' };
  }
  if (location.pathname.replace(/\/+$/, '') === '/editor') return { kind: 'editor' };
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
//   /                 landing page
//   /editor           the level editor (User A)
//   /#/play/<data>    play a shared level (User B), from any page
export default function App() {
  const route = useRoute();

  if (route.kind === 'play') {
    return <Play key={route.hash} level={route.level} />;
  }
  if (route.kind === 'editor') {
    return <Editor key={route.notice ?? 'editor'} notice={route.notice} />;
  }
  return <Landing />;
}
