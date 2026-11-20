'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { localTodayMs, nextOccurrence, validateMilestone } from '@couples/space-core';
import { api } from '@/lib/api';
import type { MilestoneWire } from '@/lib/types';
import { G, useRun, type Ctx } from './shared';

type Row = { id: string | null; title: string; emoji: string; date: string; repeat: 'none' | 'yearly'; occ: ReturnType<typeof nextOccurrence>; builtin?: boolean };

export default function Milestones({ ctx }: { ctx: Ctx }) {
  const { user, couple, e2ee, keyTick, keyVersion, visible } = ctx;
  const [items, setItems] = useState<MilestoneWire[]>([]);
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('💜');
  const [date, setDate] = useState('');
  const [repeat, setRepeat] = useState<'none' | 'yearly'>('yearly');
  const { busy, err, setErr, run } = useRun();

  const load = useCallback(async () => { try { setItems((await api<{ milestones: MilestoneWire[] }>(`${G}/milestones`)).milestones); } catch { setErr('Could not load milestones.'); } }, [setErr]);
  useEffect(() => { if (!visible) return; void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [visible, load]);

  const rows = useMemo(() => {
    void keyTick;
    const today = localTodayMs();
    const list: Row[] = items.flatMap((m) => {
      const p = validateMilestone(e2ee.openGeneric('milestone', [m.createdBy, m.clientId], m));
      return p ? [{ id: m.id, title: p.title, emoji: p.emoji ?? '💜', date: m.date, repeat: m.repeat, occ: nextOccurrence(m.date, m.repeat, today) }] : [];
    });
    if (couple.anniversaryDate) { const d = couple.anniversaryDate.slice(0, 10); list.push({ id: null, title: 'Our anniversary', emoji: '💞', date: d, repeat: 'yearly', occ: nextOccurrence(d, 'yearly', today), builtin: true }); }
    const upcoming = list.filter((r) => r.occ).sort((a, b) => a.occ!.daysAway - b.occ!.daysAway);
    const past = list.filter((r) => !r.occ).sort((a, b) => b.date.localeCompare(a.date));
    return { upcoming, past };
  }, [items, keyTick, e2ee, couple.anniversaryDate]);

  const add = () => run(async () => {
    const payload = validateMilestone({ title: title.trim(), emoji: emoji.trim() || undefined });
    if (!payload || !date) throw new Error('Give it a title and a date.');
    const clientId = crypto.randomUUID();
    await api(`${G}/milestones`, { method: 'POST', body: { clientId, date, repeat, ...e2ee.sealGeneric('milestone', [user.id, clientId], keyVersion, payload) } });
    setTitle(''); setDate('');
    await load();
  });
  const label = (r: Row) => (r.occ!.isToday ? '🎉 Today!' : r.occ!.daysAway === 1 ? 'Tomorrow' : `in ${r.occ!.daysAway} days`);
  const line = (r: Row) => (
    <li key={r.id ?? 'anniversary'} className="flex items-center justify-between gap-3 text-sm">
      <span className="min-w-0"><span className="mr-1" aria-hidden>{r.emoji}</span><span className="font-medium">{r.title}</span>
        <span className="block text-xs text-muted">{r.occ ? `${r.occ.date}${r.repeat === 'yearly' && r.occ.years > 0 ? ` · ${r.occ.years}${r.occ.years === 1 ? ' year' : ' years'}` : ''}` : r.date}</span></span>
      <span className="flex shrink-0 items-center gap-2"><strong>{r.occ ? label(r) : 'past'}</strong>
        {!r.builtin && r.id && <button className="btn-ghost px-2 py-1" aria-label={`Delete ${r.title}`} disabled={busy} onClick={() => { if (confirm(`Delete “${r.title}” for both of you?`)) void run(async () => { await api(`${G}/milestones/${r.id}`, { method: 'DELETE' }); await load(); }); }}><Trash2 className="h-4 w-4" /></button>}</span>
    </li>
  );

  return (
    <div className="grid gap-4">
      <section className="card" aria-labelledby="ms-h">
        <h2 id="ms-h" className="mb-2 text-lg font-semibold">Our milestones</h2>
        {err && <p role="alert" className="mb-2 text-sm text-red-500">{err}</p>}
        {rows.upcoming.length === 0 ? <p className="text-sm text-muted">Add your first milestone below: a first date, a trip, moving in together…</p> : <ul className="grid gap-3">{rows.upcoming.map(line)}</ul>}
        {rows.past.length > 0 && <><h3 className="mb-1 mt-4 text-sm font-medium text-muted">Past one-off dates</h3><ul className="grid gap-2 opacity-80">{rows.past.map(line)}</ul></>}
        {!couple.anniversaryDate && <p className="mt-3 text-xs text-muted">Tip: set your anniversary on the Home screen and it shows up here too.</p>}
      </section>
      <form className="card grid gap-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <h3 className="font-medium">Add a milestone</h3>
        <div className="grid grid-cols-[4.5rem_1fr] gap-2">
          <div><label className="label" htmlFor="ms-emoji">Icon</label><input id="ms-emoji" className="input text-center" maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} /></div>
          <div><label className="label" htmlFor="ms-title">Title</label><input id="ms-title" className="input" maxLength={80} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Our first trip" /></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="ms-date">Date</label><input id="ms-date" type="date" className="input" required value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><label className="label" htmlFor="ms-rep">Repeats</label><select id="ms-rep" className="input" value={repeat} onChange={(e) => setRepeat(e.target.value as 'none' | 'yearly')}><option value="yearly">Every year</option><option value="none">Just once</option></select></div>
        </div>
        <button className="btn-primary" disabled={busy || !title.trim() || !date}>{busy ? 'Saving…' : 'Add milestone'}</button>
      </form>
    </div>
  );
}
