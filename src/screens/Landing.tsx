import { useEffect } from 'react';
import { HeroStage } from '../components/HeroStage';
import { LevelScene } from '../components/LevelScene';
import type { Motif } from '../game/levelPreviewScene';
import { encodeLevel } from '../game/format';
import { PRESETS, type Preset } from '../game/presets';

/** Short, honest descriptions of the built-in levels. */
const BLURB: Record<string, string> = {
  'sunken-crossing': 'Spikes, lifters, axes and a spring over a sunken floor. The exit moves when you enter the zone.',
  crossfire: 'A sliding lifter over a pit, a spring ledge, and an axe that drops when you pass.',
  'spring-court': 'Two springs onto ledges, with pits and an axe sliding between them.',
  ambush: 'Hidden traps that appear as you walk into their zones.',
  'lift-bridges': 'Three lifters carry you across three pits, then a spring to the exit.',
  sawmill: 'Axes drop through the lane. Wait for the gap, then move.',
};

/** The object each level card's animation centres on. */
const MOTIF: Record<string, Motif> = {
  'sunken-crossing': 'lifter',
  crossfire: 'axe',
  'spring-court': 'spring',
  ambush: 'spikes',
  'lift-bridges': 'lifter',
  sawmill: 'axe',
};

/** A shared-link address that plays a built-in level. */
function playHref(p: Preset): string {
  return `#/play/${encodeLevel({ v: 1, name: p.name, author: p.author, ...p.layout })}`;
}


export function Landing() {
  useEffect(() => {
    document.title = 'CleverPlay · Build the trap. Send the link.';
  }, []);
  return (
    <div className="landing">
      <header className="lp-nav">
        <a className="brand" href="/"><span className="brand-clever">Clever</span><span className="brand-dot" aria-hidden="true" /><span className="brand-play">Play</span></a>
        <nav className="lp-links" aria-label="Page sections">
          <a className="lp-btn" href="/editor" target="_blank" rel="noopener noreferrer">Open editor</a>
        </nav>
      </header>

      <section className="lp-hero" aria-labelledby="lp-title">
        <div className="lp-hero-copy">
          <h1 id="lp-title">
            <span className="lp-line-1">
              Build <span className="lp-accent">traps</span>.
            </span>
            <span className="lp-line-2">Challenge friends.</span>
          </h1>
          <p className="lp-lead">
            Every obvious move is a trap. Go ahead, design hard.
          </p>
          <div className="lp-cta">
            <a className="lp-btn lp-btn-primary" href="/editor" target="_blank" rel="noopener noreferrer">
              Build a level
            </a>
            <a className="lp-btn lp-btn-xl" href={playHref(PRESETS[0])} target="_blank" rel="noopener noreferrer">
              Go play
            </a>
          </div>
          {/* Phones only: the page is shown as a hero with one button. */}
          <button type="button" className="lp-btn lp-btn-primary lp-mobile-cta">
            View in desktop
          </button>
        </div>

        <div className="lp-hero-art" aria-hidden="true">
          <HeroStage />
        </div>
        <div className="lp-hazard" aria-hidden="true" />
      </section>

      <section id="levels" className="lp-section" aria-labelledby="levels-title">
        <h2 id="levels-title" className="lp-h2">
          Pick your level
        </h2>
        <ul className="lp-levels">
          {PRESETS.map((p, i) => (
            <li key={p.id} className="lp-level">
              <LevelScene motif={MOTIF[p.id] ?? 'spikes'} name={p.name} slot={i} slots={PRESETS.length} />
              <div className="lp-level-body">
                <h3>{p.name}</h3>
                <p>{BLURB[p.id] ?? ''}</p>
                <span className="lp-btn">Play</span>
              </div>
              {/* One link covers the whole card, so clicking anywhere on it plays the level. */}
              <a
                className="lp-level-cover"
                href={playHref(p)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Play ${p.name}`}
              />
            </li>
          ))}
        </ul>
        <div className="lp-cta-centre">
          <a className="lp-btn lp-btn-primary lp-btn-xl" href="/editor" target="_blank" rel="noopener noreferrer">
            Build your own level
          </a>
        </div>
      </section>

      <footer className="lp-foot">
        <span>
          Built for fun by{' '}
          <a href="https://www.linkedin.com/in/afficiona" target="_blank" rel="noopener noreferrer">
            Aman Pandey
          </a>
        </span>
      </footer>
    </div>
  );
}
