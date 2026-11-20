'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MOODS, formatRelative, validateMood } from '@couples/space-core';
import { api } from '@/lib/api';
import type { E2EE } from '@/lib/e2ee';
import type { MoodWire, User } from '@/lib/types';
import { friendly } from '@/lib/mediaClient';

type Props = { user: User; e2ee: E2EE; keyVersion: number; keyTick: number; partnerName: string; visible: boolean };

/** A tiny shared "how are you feeling" status. Each person sets their own; only your partner sees it. */
export default function MoodCard({ user, e2ee, keyVersion, keyTick, partnerName, visible }: Props) {
  const [data, setData] = useState<{ mine: MoodWire | null; partner: MoodWire | null }>({ mine: null, partner: null });
  const [picking, setPicking] = useState(false);
  const [emoji, setEmoji] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ mine: MoodWire | null; partner: MoodWire | null }>('/games/mood').then(setData).catch(() => {}), []);
  useEffect(() => { if (!visible) return; void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [visible, load]);

  const read = (w: MoodWire | null) => { void keyTick; return w ? validateMood(e2ee.openGeneric('mood', [w.userId], w)) : null; };
  const mine = useMemo(() => read(data.mine), [data.mine, keyTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const theirs = useMemo(() => read(data.partner), [data.partner, keyTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!emoji) return;
    setErr(null);
    try { await api('/games/mood', { method: 'PUT', body: e2ee.sealGeneric('mood', [user.id], keyVersion, { emoji, ...(text.trim() ? { text: text.trim() } : {}) }) }); setPicking(false); await load(); }
    catch (e) { setErr(friendly(e)); }
  };
  const clear = async () => { try { await api('/games/mood', { method: 'DELETE' }); setPicking(false); await load(); } catch (e) { setErr(friendly(e)); } };
  const chip = (who: string, m: { emoji: string; text?: string } | null, w: MoodWire | null) => (
    <li className="flex items-center gap-2 text-sm"><span className="text-2xl" aria-hidden>{m?.emoji ?? '·'}</span>
      <span className="min-w-0"><span className="block font-medium">{who}</span><span className="block truncate text-xs text-muted">{m ? `${MOODS.find((x) => x.emoji === m.emoji)?.label ?? ''}${m.text ? ` · ${m.text}` : ''}${w ? ` · ${formatRelative(Date.parse(w.updatedAt))}` : ''}` : w ? '🔒 Waiting for the key…' : 'Not set'}</span></span></li>
  );

  return (
    <section className="card" aria-labelledby="mood-h">
      <div className="mb-2 flex items-center justify-between"><h3 id="mood-h" className="font-medium">How we’re feeling</h3>
        <button className="btn-ghost px-3 py-1 text-sm" aria-expanded={picking} onClick={() => { setPicking((p) => !p); setEmoji(mine?.emoji ?? null); setText(mine?.text ?? ''); }}>{mine ? 'Change mine' : 'Set my mood'}</button></div>
      <ul className="grid grid-cols-2 gap-3">{chip('You', mine, data.mine)}{chip(partnerName, theirs, data.partner)}</ul>
      {picking && (
        <div className="mt-3 grid gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Choose a mood">{MOODS.map((m) => <button key={m.emoji} className={`rounded-xl px-2 py-1 text-2xl ${emoji === m.emoji ? 'bg-accent2/30' : 'hover:bg-line/50'}`} aria-pressed={emoji === m.emoji} aria-label={m.label} title={m.label} onClick={() => setEmoji(m.emoji)}>{m.emoji}</button>)}</div>
          <label className="sr-only" htmlFor="mood-text">Add a few words (optional)</label>
          <input id="mood-text" className="input" maxLength={60} placeholder="Add a few words (optional)" value={text} onChange={(e) => setText(e.target.value)} />
          {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
          <div className="flex gap-2"><button className="btn-primary" disabled={!emoji} onClick={save}>Save</button>{mine && <button className="btn-ghost" onClick={clear}>Clear</button>}</div>
        </div>
      )}
    </section>
  );
}
