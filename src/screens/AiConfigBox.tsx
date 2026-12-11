import { useState, type FormEvent } from 'react';
import type { Behaviour, Cell, ObstacleKind } from '../game/format';

/** What the box needs to describe the selection to the server. */
export interface AiTarget {
  kind: ObstacleKind;
  /** Human label, for example "block group of 5 blocks". */
  target: string;
  /** Grid position of the object, or null for groups and the exit door. */
  position: Cell | null;
}

/**
 * Plain-words input shown above the settings of the selected object, group or exit door.
 * The reply is handed to onApply, which patches the same fields the panel's dropdowns change.
 */
export function AiConfigBox({
  target,
  current,
  onApply,
}: {
  target: AiTarget;
  current: Behaviour;
  onApply: (next: Behaviour) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/configure-object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: text,
          kind: target.kind,
          target: target.target,
          position: target.position,
          current,
        }),
      });
      const data = (await res.json()) as { behaviour?: Behaviour; explanation?: string; error?: string };
      if (!res.ok || !data.behaviour) throw new Error(data.error ?? 'The AI could not set this.');
      onApply(data.behaviour);
      setNote({ text: data.explanation ?? 'Set.', error: false });
      setPrompt('');
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : 'The AI could not set this.', error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ai-config" onSubmit={submit}>
      <textarea
        aria-label="Describe what this should do"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="e.g. Move two blocks to the right when the character enters area C. Make it fast."
        disabled={busy}
        onKeyDown={(e) => {
          // Enter sends; Shift+Enter makes a new line.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <button type="submit" disabled={busy || !prompt.trim()}>
        {busy ? 'Setting…' : 'Set with AI'}
      </button>
      {note && <p className={note.error ? 'hint ai-error' : 'hint'}>{note.text}</p>}
    </form>
  );
}
