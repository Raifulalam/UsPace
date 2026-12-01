'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Heart, Phone, PhoneIncoming, PhoneOutgoing, Trash2, Video } from 'lucide-react';
import { TTL_OPTIONS, anniversaryInfo, formatDuration, formatRelative, localTodayMs } from '@couples/space-core';
import type { E2EE } from '@/lib/e2ee';
import type { Couple, User } from '@/lib/types';
import { api } from '@/lib/api';
import { friendly } from '@/lib/mediaClient';
import { Avatar } from './Avatar';
import { useCalls } from './CallLayer';

type Props = {
  user: User; couple: Couple; e2ee: E2EE; keyTick: number; unread: number; visible: boolean;
  go: (view: 'chat' | 'canvas' | 'memories') => void; onCoupleChanged: () => void;
};

const THEMES = [
  { id: 'rose', label: 'Rose', swatch: '#ec4899' },
  { id: 'lavender', label: 'Lavender', swatch: '#a855f7' },
  { id: 'midnight', label: 'Midnight', swatch: '#0b1030' },
] as const;

export default function Home({ user, couple }: Props) {
  const me = couple.members.find((m) => m.id === user.id);
  const partner = couple.members.find((m) => m.id !== user.id);
  const myName = me?.displayName ?? user.displayName;
  const partnerName = partner?.displayName ?? partner?.username ?? 'Your partner';
  const anniversary = couple.anniversaryDate ? anniversaryInfo(couple.anniversaryDate.slice(0, 10), localTodayMs()) : null;

  return (
    <div className="grid w-full gap-4 px-3 pb-10 sm:px-6 lg:px-10">
      <section className="card text-center" aria-label="Anniversary">
        <div className="flex items-center justify-center">
          <Avatar name={myName} size={72} />
          <Heart className="-mx-2 z-10 h-7 w-7 fill-accent text-accent drop-shadow" aria-hidden />
          <Avatar name={partnerName} size={72} />
        </div>
        <h2 className="mt-3 text-xl font-semibold">{couple.name}</h2>
        <p className="text-sm text-muted">{myName} &amp; {partnerName}</p>
        {anniversary ? (
          <div className="mt-3 rounded-2xl bg-accent2/10 px-4 py-3" aria-live="polite">
            {anniversary.upcoming ? <p><strong>{anniversary.daysToNext}</strong> {anniversary.daysToNext === 1 ? 'day' : 'days'} until your special day 💜</p>
              : anniversary.isToday ? <p className="font-medium">🎉 {anniversary.years > 0 ? `Happy ${anniversary.years}${anniversary.years === 1 ? ' year' : ' years'} together!` : 'Day one. Welcome to your space!'}</p>
              : <><p><strong>{anniversary.daysTogether.toLocaleString()}</strong> days together</p><p className="text-sm text-muted">{anniversary.daysToNext} {anniversary.daysToNext === 1 ? 'day' : 'days'} until your {anniversary.years}{ordinal(anniversary.years)} anniversary</p></>}
          </div>
        ) : <p className="mt-3 text-sm text-muted">Add your anniversary date in Chat → More.</p>}
      </section>
    </div>
  );
}

const ordinal = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');

export function RoomSettings({ couple, onSaved }: { couple: Couple; onSaved: () => void }) {
  const [name, setName] = useState(couple.name);
  const [theme, setTheme] = useState<string>(couple.theme);
  const [date, setDate] = useState(couple.anniversaryDate?.slice(0, 10) ?? '');
  const [ttl, setTtl] = useState(couple.messageTtlSec || 0);
  const [acceptJoinMessages, setAcceptJoinMessages] = useState(couple.acceptJoinMessages);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setErr(null);
    const patch: Record<string, unknown> = {};
    if (name.trim() && name.trim() !== couple.name) patch.name = name.trim();
    if (theme !== couple.theme) patch.theme = theme;
    if (date && date !== couple.anniversaryDate?.slice(0, 10)) patch.anniversaryDate = date;
    if (ttl !== (couple.messageTtlSec || 0)) patch.messageTtlSec = ttl;
    if (acceptJoinMessages !== couple.acceptJoinMessages) patch.acceptJoinMessages = acceptJoinMessages;
    if (Object.keys(patch).length === 0) { setMsg('Nothing to change.'); return; }
    setBusy(true);
    try { await api('/couples/me', { method: 'PATCH', body: patch }); setMsg('Saved. Your partner sees the changes too.'); onSaved(); }
    catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  };
  return (
    <section className="card" aria-labelledby="h-room">
      <h3 id="h-room" className="mb-3 font-medium">Room settings</h3>
      <form onSubmit={submit} className="grid gap-3">
        <div><label className="label" htmlFor="rm-name">Room name</label><input id="rm-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <fieldset><legend className="label">Theme</legend><div className="flex gap-3">{THEMES.map((t) => (
          <label key={t.id} className="flex cursor-pointer flex-col items-center gap-1 text-xs"><input type="radio" name="theme" className="sr-only" checked={theme === t.id} onChange={() => setTheme(t.id)} /><span className={`h-10 w-10 rounded-full border-2 ${theme === t.id ? 'border-ink' : 'border-transparent'}`} style={{ background: t.swatch }} aria-hidden />{t.label}</label>
        ))}</div></fieldset>
        <div><label className="label" htmlFor="rm-date">Anniversary / first-met date</label><input id="rm-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div><label className="label" htmlFor="rm-ttl">Disappearing messages</label><select id="rm-ttl" className="input" value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>{TTL_OPTIONS.map((o) => <option key={o.sec} value={o.sec}>{o.label}</option>)}</select></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={acceptJoinMessages} onChange={(e) => setAcceptJoinMessages(e.target.checked)} /><span>Accept anonymous join-interest messages<br /><span className="text-xs text-muted">People can send an inquiry, but cannot join your couple automatically.</span></span></label>
        {err && <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">{err}</p>}
        {msg && <p role="status" className="text-sm text-accent2">{msg}</p>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </section>
  );
}

type CallRow = { id: string; direction: 'outgoing' | 'incoming'; type: 'audio' | 'video'; status: string; startedAt: string; durationSec: number; reason: string | null };

export function CallCard({ partnerName, visible, showActions = true }: { partnerName: string; visible: boolean; showActions?: boolean }) {
  const { start, busy, available } = useCalls();
  const [rows, setRows] = useState<CallRow[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setErr(null); setLoading(true);
    try { setRows((await api<{ calls: CallRow[] }>('/calls/history', { query: { limit: 5 } })).calls); }
    catch (e) { setErr(friendly(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (!visible) return; void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [visible, load]);
  useEffect(() => { if (!busy) void load(); }, [busy, load]);
  const describe = (c: CallRow) => {
    const kind = c.type === 'video' ? 'video' : 'voice';
    if (c.status === 'missed') return c.direction === 'incoming' ? { text: `Missed ${kind} call`, bad: true } : { text: c.reason === 'offline' ? `${partnerName} wasn’t online` : `No answer (${kind})`, bad: false };
    if (c.status === 'rejected') return { text: c.direction === 'incoming' ? `You declined a ${kind} call` : `${partnerName} declined`, bad: false };
    if (c.status === 'canceled') return { text: c.direction === 'incoming' ? `Missed ${kind} call` : `Canceled ${kind} call`, bad: c.direction === 'incoming' };
    const length = c.durationSec ? ` · ${formatDuration(c.durationSec)}` : '';
    return { text: `${c.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} ${kind} call${length}`, bad: false };
  };
  const hide = async (id: string) => { try { await api(`/calls/history/${id}`, { method: 'DELETE' }); setRows((r) => r.filter((x) => x.id !== id)); } catch (e) { setErr(friendly(e)); } };
  return (
    <section className="card" aria-labelledby="h-calls">
      <div className={`flex items-center justify-between gap-2 ${minimized ? '' : 'mb-3'}`}>
        <h3 id="h-calls" className="font-semibold">Calls</h3>
        <div className="flex shrink-0 items-center gap-2">
          {showActions && <>
            <button className="btn-ghost px-3 py-1.5 text-sm" disabled={!available || busy} onClick={() => start('audio')}><Phone className="h-4 w-4" aria-hidden />Voice</button>
            <button className="btn-primary px-3 py-1.5 text-sm" disabled={!available || busy} onClick={() => start('video')}><Video className="h-4 w-4" aria-hidden />Video</button>
          </>}
          <button className="btn-ghost h-9 w-9 p-0" aria-label={minimized ? 'Expand call history' : 'Minimize call history'} aria-expanded={!minimized} aria-controls="call-history-list" onClick={() => setMinimized((value) => !value)}>
            {minimized ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronUp className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      </div>
      <div id="call-history-list" hidden={minimized}>
        {err && <p role="alert" className="mb-2 text-sm text-red-500">{err} <button className="font-medium underline" onClick={() => void load()}>Retry</button></p>}
        {loading && rows.length === 0 ? <p role="status" className="text-sm text-muted">Loading calls…</p>
          : rows.length === 0 && !err ? <p className="text-sm text-muted">No calls yet.</p>
            : (
              <ul className="max-h-64 divide-y divide-line overflow-y-auto border-t border-line">
                {rows.map((c) => {
                  const d = describe(c);
                  const DirectionIcon = c.direction === 'incoming' ? PhoneIncoming : PhoneOutgoing;
                  return (
                    <li key={c.id} className="group flex items-center gap-3 py-3">
                      <div className="relative shrink-0">
                        <Avatar name={partnerName} size={44} />
                        <span className={`absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border-2 border-surface ${d.bad ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'}`}>
                          <DirectionIcon className="h-3 w-3" aria-hidden />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`truncate font-medium ${d.bad ? 'text-red-500' : ''}`}>{partnerName}</p>
                        <p className={`truncate text-sm ${d.bad ? 'text-red-500' : 'text-muted'}`}>{d.text}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <time className="text-xs text-muted" dateTime={c.startedAt}>{formatRelative(Date.parse(c.startedAt))}</time>
                        <button className="rounded-full p-1.5 text-muted hover:bg-line/50 hover:text-ink focus-visible:text-ink" aria-label={`Remove ${d.text} from my history`} onClick={() => hide(c.id)}>
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
      </div>
    </section>
  );
}
