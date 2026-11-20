'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { questionForDay, validateAnswer } from '@couples/space-core';
import { api } from '@/lib/api';
import type { DailyEntry, DailyView, DailyWire } from '@/lib/types';
import { G, fmtDay, localDay, useRun, type Ctx } from './shared';

const draftKey = (coupleId: string, day: string) => `couples:draft:${coupleId}:${day}`;
const readDraft = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const saveDraft = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* drafts are a convenience only */ } };

export default function DailyQuestion({ ctx }: { ctx: Ctx }) {
  const { user, couple, e2ee, keyTick, keyVersion, partnerName, visible } = ctx;
  const [day, setDay] = useState(localDay);
  const [view, setView] = useState<DailyView | null>(null);
  const [history, setHistory] = useState<DailyEntry[]>([]);
  const [favOnly, setFavOnly] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const { busy, err, setErr, run } = useRun();
  const question = useMemo(() => questionForDay(day, couple.id), [day, couple.id]);

  const open = useCallback((w: DailyWire | null): string | null => {
    if (!w) return null;
    const a = validateAnswer(e2ee.openGeneric('answer', [w.userId, w.day], w));
    return a ? a.text : null;
  }, [e2ee]);
  const load = useCallback(async () => {
    try {
      const [v, h] = await Promise.all([
        api<DailyView>(`${G}/daily/${day}`),
        api<{ entries: DailyEntry[] }>(`${G}/daily-history`, { query: { limit: 30, favorite: favOnly ? 'true' : undefined } }),
      ]);
      setView(v); setHistory(h.entries);
    } catch { setErr('Could not load today’s question.'); }
  }, [day, favOnly, setErr]);

  useEffect(() => { setText(readDraft(draftKey(couple.id, day))); }, [couple.id, day]);
  useEffect(() => { // new day at midnight
    const t = setInterval(() => setDay((d) => (localDay() !== d ? localDay() : d)), 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!visible) return;
    void load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [visible, load]);

  const mine = useMemo(() => { void keyTick; return open(view?.mine ?? null); }, [view, keyTick, open]);
  const theirs = useMemo(() => { void keyTick; return open(view?.partner ?? null); }, [view, keyTick, open]);
  const answered = Boolean(view?.mine);

  const submit = () => run(async () => {
    const value = text.trim();
    if (!value) return;
    const sealed = e2ee.sealGeneric('answer', [user.id, day], keyVersion, { text: value });
    await api(`${G}/daily/${day}`, { method: 'PUT', body: sealed });
    saveDraft(draftKey(couple.id, day), '');
    setEditing(false);
    await load();
  });
  const toggleFav = (e: DailyEntry) => run(async () => {
    await api(`${G}/daily/${e.day}/favorite`, { method: 'PUT', body: { favorite: !e.favorite } });
    setHistory((l) => l.map((x) => (x.day === e.day ? { ...x, favorite: !e.favorite } : x)));
  });

  return (
    <div className="grid gap-4">
      <section className="card" aria-labelledby="dq-h">
        <p className="text-xs uppercase tracking-wide text-muted">{fmtDay(day)}</p>
        <h2 id="dq-h" className="my-2 text-xl font-semibold">{question?.text ?? 'No question today.'}</h2>

        {(!answered || editing) && (
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <label className="label" htmlFor="dq-a">Your answer {answered ? '(you can edit it until both of you have answered)' : ''}</label>
            <textarea id="dq-a" className="input min-h-[110px]" maxLength={1000} value={text} onChange={(e) => { setText(e.target.value); saveDraft(draftKey(couple.id, day), e.target.value); }} placeholder="Take your time. Only you see this until you send it." />
            <p className="text-xs text-muted">Your draft stays on this device until you send it. {partnerName} sees your answer only once they have answered too.</p>
            <div className="flex gap-2">
              <button className="btn-primary" disabled={busy || !text.trim()}>{answered ? 'Save changes' : 'Send my answer'}</button>
              {editing && <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setText(readDraft(draftKey(couple.id, day))); }}>Cancel</button>}
            </div>
          </form>
        )}
        {err && <p role="alert" className="mt-2 text-sm text-red-500">{err}</p>}

        {answered && !editing && (
          <div className="grid gap-3" aria-live="polite">
            <div className="rounded-2xl border border-line p-3"><p className="text-xs text-muted">You</p><p className="whitespace-pre-wrap">{mine ?? '🔒 Waiting for the key…'}</p>
              {!view?.locked && <button className="mt-1 text-xs underline" onClick={() => { setText(mine ?? ''); setEditing(true); }}>Edit</button>}</div>
            {view?.partner ? (
              <div className="rounded-2xl border border-accent2/50 bg-accent2/10 p-3"><p className="text-xs text-muted">{partnerName}</p><p className="whitespace-pre-wrap">{theirs ?? '🔒 Waiting for the key…'}</p></div>
            ) : (
              <p className="rounded-2xl bg-line/30 p-3 text-sm text-muted">{view?.partnerAnswered ? `${partnerName} has answered. Your answer is in, so you will see theirs in a moment.` : `Waiting for ${partnerName} to answer. You will see their answer as soon as they do.`}</p>
            )}
            {view?.locked && <p className="text-xs text-muted">You have both answered, so today’s answers are final.</p>}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="dq-hist">
        <div className="mb-2 flex items-center justify-between"><h3 id="dq-hist" className="font-medium">Past answers</h3>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} />★ Favourites only</label></div>
        {history.filter((h) => h.day !== day || h.partner).length === 0 ? <p className="text-sm text-muted">{favOnly ? 'No favourites yet. Tap ★ on an answer you love.' : 'Your answered questions will collect here.'}</p> : (
          <ul className="grid gap-3">
            {history.filter((h) => h.day !== day || h.partner).map((h) => {
              const q = questionForDay(h.day, couple.id);
              return (
                <li key={h.day} className="rounded-2xl border border-line p-3 text-sm">
                  <div className="flex items-start justify-between gap-2"><div><p className="text-xs text-muted">{fmtDay(h.day)}</p><p className="font-medium">{q?.text}</p></div>
                    <button className="btn-ghost px-2 py-1" aria-label={h.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={h.favorite} onClick={() => toggleFav(h)}><Star className={`h-4 w-4 ${h.favorite ? 'fill-accent text-accent' : ''}`} /></button></div>
                  <p className="mt-1"><span className="text-muted">You: </span>{open(h.mine) ?? '🔒'}</p>
                  <p><span className="text-muted">{partnerName}: </span>{h.partner ? (open(h.partner) ?? '🔒') : <em className="text-muted">not answered yet</em>}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
