import { useEffect } from 'react';
import { HeroStage } from '../components/HeroStage';

/** The landing page has one call to action: it opens the play page. */
export function Landing() {
  useEffect(() => {
    document.title = 'CleverPlay · Build the trap. Send the link.';
  }, []);
  return (
    <div className="landing">
      <header className="lp-nav">
        <a className="brand" href="/"><span className="brand-clever">Clever</span><span className="brand-dot" aria-hidden="true" /><span className="brand-play">Play</span></a>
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
            <a className="lp-btn lp-btn-primary lp-btn-xl" href="/play">
              Play The Game
            </a>
          </div>
        </div>

        <div className="lp-hero-art" aria-hidden="true">
          <HeroStage />
        </div>
        <div className="lp-hazard" aria-hidden="true" />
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
