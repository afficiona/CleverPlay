import { useEffect } from 'react';
import { loadSaved } from './Editor';

/** /play/editor when the user already has levels: their levels, each with an Edit button. */
export function EditorList({ notice }: { notice?: string }) {
  const levels = loadSaved();
  useEffect(() => {
    document.title = 'CleverPlay · Your levels';
  }, []);
  return (
    <div className="landing">
      <header className="lp-nav">
        <a className="brand" href="/"><span className="brand-clever">Clever</span><span className="brand-dot" aria-hidden="true" /><span className="brand-play">Play</span></a>
        <nav className="lp-links" aria-label="Page sections">
          <a className="lp-btn" href="/play">Back</a>
          <a className="lp-btn lp-btn-primary" href="/play/editor/new">New level</a>
        </nav>
      </header>

      <section className="lp-section" aria-labelledby="mine-title">
        <h2 id="mine-title" className="lp-h2">
          Your levels
        </h2>
        {notice && <p className="lp-lead">{notice}</p>}
        <ul className="lp-levels">
          {levels.map((l) => (
            <li key={l.id} className="lp-level">
              <div className="lp-level-body">
                <h3>{l.name}</h3>
                <p>By {l.author}</p>
                <a className="lp-btn" href={`/play/editor/${l.id}`}>Edit</a>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
