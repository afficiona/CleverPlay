import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { LevelThumb } from '../components/LevelThumb';
import { encodeLevel } from '../game/format';
import { PRESETS, type Preset } from '../game/presets';

// The skyline along the bottom of the red band: orange peaks of varying height.
const EDGE = [
  '0,40',
  ...Array.from({ length: 61 }, (_, i) => {
    const x = ((i * 1000) / 60).toFixed(1);
    const h = 6 + ((i * 37 + 11) % 13) * 2.4;
    return `${x},${(40 - h).toFixed(1)}`;
  }),
  '1000,40',
].join(' ');

/** /play: the featured levels. Play one, copy its challenge link, edit a copy, or create a new level. */
export function Select({ notice }: { notice?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    document.title = 'CleverPlay · Featured levels';
  }, []);

  const copyLink = (p: Preset) => {
    const url = `${location.origin}/#/play/${encodeLevel({ v: 1, name: p.name, author: p.author, ...p.layout })}`;
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(p.id);
      window.setTimeout(() => setCopied((c) => (c === p.id ? null : c)), 1500);
    });
  };

  const shuffle = () => {
    if (PRESETS.length === 0) return;
    const p = PRESETS[Math.floor(Math.random() * PRESETS.length)];
    location.assign(`/play/level/${p.id}`);
  };

  return (
    <div className="featured">
      <div className="featured-band">
        <a className="featured-back" href="/" aria-label="Back" title="Back to the start page">
          <Icon name="back" />
        </a>
        <h1 className="featured-title">Featured levels</h1>
        <svg className="featured-edge" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={EDGE} />
        </svg>
      </div>

      {notice && <p className="featured-notice">{notice}</p>}

      <ul className="featured-list">
        {PRESETS.map((p) => (
          <li key={p.id} className="featured-row">
            <LevelThumb layout={p.layout} label={`${p.name} preview`} />
            <div className="featured-info">
              <h2>{p.name}</h2>
              <p>{p.author}</p>
              {copied === p.id && <span className="featured-copied">Link copied</span>}
            </div>
            <button type="button" className="featured-btn" aria-label={`Copy challenge link for ${p.name}`} title="Copy challenge link" onClick={() => copyLink(p)}>
              <Icon name="action" />
            </button>
            <a className="featured-btn featured-play" href={`/play/level/${p.id}`} aria-label={`Play ${p.name}`} title="Play">
              <Icon name="play" />
            </a>
            <a className="featured-edit" href={`/play/editor/featured/${p.id}`} title="Open a copy in the editor">
              Edit
            </a>
          </li>
        ))}
      </ul>
      {PRESETS.length === 0 && <p className="featured-empty">No featured levels yet.</p>}

      <a className="featured-create" href="/play/editor/new">
        Create
      </a>
      <button type="button" className="featured-shuffle" aria-label="Random level" title="Random level" onClick={shuffle} disabled={PRESETS.length === 0}>
        <Icon name="shuffle" />
      </button>
    </div>
  );
}
