'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { GIFTS, STICKERS, formatRelative, localTodayMs, nextOccurrence, validateNote } from '@couples/space-core';
import { mediaIdsOf, validateDescriptor, type Descriptor } from '@couples/media-core';
import { api } from '@/lib/api';
import { friendly, prepareFile } from '@/lib/mediaClient';
import type { NoteWire } from '@/lib/types';
import MediaView from '../MediaView';
import { G, useRun, type Ctx } from './shared';

type Box = 'inbox' | 'sent' | 'write';
type When = 'now' | 'tomorrow' | 'custom' | 'anniversary';
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export default function LoveNotes({ ctx }: { ctx: Ctx }) {
  const { user, couple, e2ee, keyTick, keyVersion, partnerName, visible } = ctx;
  const [box, setBox] = useState<Box>('inbox');
  const [inbox, setInbox] = useState<NoteWire[]>([]);
  const [sent, setSent] = useState<NoteWire[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const { busy, err, setErr, run } = useRun();

  const load = useCallback(async () => {
    try {
      const [i, s] = await Promise.all([api<{ notes: NoteWire[] }>(`${G}/notes`, { query: { box: 'inbox', limit: 30 } }), api<{ notes: NoteWire[] }>(`${G}/notes`, { query: { box: 'sent', limit: 30 } })]);
      setInbox(i.notes); setSent(s.notes);
    } catch { setErr('Could not load your notes.'); }
  }, [setErr]);
  useEffect(() => { if (!visible) return; void load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [visible, load]);

  const decode = useCallback((n: NoteWire) => {
    void keyTick;
    const p = validateNote(e2ee.openGeneric('note', [n.fromId, n.clientNoteId], n));
    if (!p) return null;
    const media = (Array.isArray(p.media) ? p.media : []).map(validateDescriptor).filter((d): d is Descriptor => d !== null);
    return { text: p.text, sticker: p.sticker, media: media[0] };
  }, [e2ee, keyTick]);

  const openNote = (n: NoteWire) => {
    setOpenId((cur) => (cur === n.id ? null : n.id));
    if (n.toId === user.id && !n.readAt) {
      setInbox((l) => l.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      api(`${G}/notes/${n.id}/read`, { method: 'PUT' }).catch(() => {});
    }
  };
  const unread = inbox.filter((n) => !n.readAt).length;

  const Note = ({ n, mine }: { n: NoteWire; mine: boolean }) => {
    const d = decode(n);
    const open = openId === n.id;
    const fresh = !mine && !n.readAt;
    return (
      <li className={`card ${fresh ? 'border-accent' : ''}`}>
        <button className="flex w-full items-start justify-between gap-2 text-left" aria-expanded={open} onClick={() => openNote(n)}>
          <span className="min-w-0"><span className="block text-sm font-medium">{mine ? `To ${partnerName}` : `From ${partnerName}`} {fresh && <span className="ml-1 rounded-full bg-accent px-2 text-xs text-white">new</span>}</span>
            <span className="block truncate text-sm text-muted">{open ? '' : d ? `${d.sticker ?? '💌'} ${d.text}` : '🔒 Waiting for the key…'}</span></span>
          <span className="shrink-0 text-xs text-muted">{n.delivered ? formatRelative(Date.parse(n.deliveredAt ?? n.deliverAt)) : `arrives ${fmt(n.deliverAt)}`}</span>
        </button>
        {open && d && (
          <div className="mt-2 grid gap-2">
            {d.sticker && <p className="text-6xl" role="img" aria-label="Sticker">{d.sticker}</p>}
            <p className="whitespace-pre-wrap">{d.text}</p>
            {d.media && <MediaView desc={d.media} />}
          </div>
        )}
        {mine && <p className="mt-1 text-xs text-muted">{n.delivered ? (n.readAt ? `Delivered · read ${formatRelative(Date.parse(n.readAt))}` : 'Delivered · not read yet') : '⏳ Scheduled, a surprise until then'}</p>}
        <div className="mt-1 flex gap-3 text-xs">
          {mine && !n.delivered && <button className="underline" disabled={busy} onClick={() => { if (confirm('Cancel this note? It will never be delivered.')) void run(async () => { await api(`${G}/notes/${n.id}`, { method: 'DELETE' }); await load(); }); }}>Cancel delivery</button>}
          {!mine && <button className="underline" disabled={busy} onClick={() => run(async () => { await api(`${G}/notes/${n.id}`, { method: 'DELETE' }); await load(); })}>Remove from my inbox</button>}
        </div>
      </li>
    );
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2" role="tablist" aria-label="Love notes">
          {(['inbox', 'sent'] as const).map((b) => <button key={b} role="tab" aria-selected={box === b} className={`btn-ghost px-3 py-1.5 ${box === b ? 'border-accent2 bg-accent2/20' : ''}`} onClick={() => setBox(b)}>{b === 'inbox' ? `Inbox${unread ? ` (${unread})` : ''}` : 'Sent'}</button>)}
        </div>
        <button className="btn-primary" onClick={() => setBox('write')}>Write a note</button>
      </div>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {box === 'inbox' && (inbox.length === 0 ? <p className="card text-center text-muted">No notes from {partnerName} yet. When one arrives, you’ll see it here 💌</p> : <ul className="grid gap-3">{inbox.map((n) => <Note key={n.id} n={n} mine={false} />)}</ul>)}
      {box === 'sent' && (sent.length === 0 ? <p className="card text-center text-muted">You haven’t written any notes yet.</p> : <ul className="grid gap-3">{sent.map((n) => <Note key={n.id} n={n} mine />)}</ul>)}
      {box === 'write' && <Write ctx={ctx} onDone={() => { setBox('sent'); void load(); }} onCancel={() => setBox('inbox')} />}
    </div>
  );
}

function Write({ ctx, onDone, onCancel }: { ctx: Ctx; onDone: () => void; onCancel: () => void }) {
  const { user, couple, e2ee, keyVersion, partnerName } = ctx;
  const [text, setText] = useState('');
  const [sticker, setSticker] = useState<string | null>(null);
  const [media, setMedia] = useState<Descriptor | null>(null);
  const [uploading, setUploading] = useState(false);
  const [when, setWhen] = useState<When>('now');
  const [custom, setCustom] = useState(() => localInput(new Date(Date.now() + 3600000)));
  const file = useRef<HTMLInputElement>(null);
  const { busy, err, setErr, run } = useRun();
  const anniv = couple.anniversaryDate ? nextOccurrence(couple.anniversaryDate.slice(0, 10), 'yearly', localTodayMs()) : null;

  const deliverAt = (): Date => {
    if (when === 'tomorrow') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; }
    if (when === 'custom') return new Date(custom);
    if (when === 'anniversary' && anniv) { const d = new Date(`${anniv.date}T08:00:00`); return d.getTime() > Date.now() ? d : new Date(); }
    return new Date();
  };
  const attach = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setUploading(true);
    try { setMedia(await prepareFile(f, { name: f.name })); } catch (e) { setErr(friendly(e)); } finally { setUploading(false); if (file.current) file.current.value = ''; }
  };
  const send = () => run(async () => {
    const at = deliverAt();
    if (Number.isNaN(at.getTime())) throw new Error('Choose a date and time.');
    if (when === 'custom' && at.getTime() < Date.now() + 30000) throw new Error('Choose a time in the future.');
    const clientNoteId = crypto.randomUUID();
    const sealed = e2ee.sealGeneric('note', [user.id, clientNoteId], keyVersion, { text: text.trim(), ...(sticker ? { sticker } : {}), ...(media ? { media: [media] } : {}) });
    await api(`${G}/notes`, { method: 'POST', body: { clientNoteId, ...sealed, deliverAt: at.toISOString(), ...(media ? { mediaIds: mediaIdsOf([media]) } : {}) } });
    onDone();
  });

  return (
    <form className="card grid gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2 className="text-lg font-semibold">A note for {partnerName}</h2>
      <div><label className="label" htmlFor="ln-text">Your letter</label><textarea id="ln-text" className="input min-h-[140px]" maxLength={5000} required value={text} onChange={(e) => setText(e.target.value)} placeholder="Write something only they will read…" /></div>
      <fieldset><legend className="label">Add a sticker or gift (optional)</legend>
        <div className="flex flex-wrap gap-1">{[...STICKERS, ...GIFTS].map((s) => <button type="button" key={s} className={`rounded-xl p-1 text-2xl ${sticker === s ? 'bg-accent2/30' : 'hover:bg-line/50'}`} aria-pressed={sticker === s} aria-label={`Sticker ${s}`} onClick={() => setSticker(sticker === s ? null : s)}>{s}</button>)}</div></fieldset>
      <div>
        <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" aria-hidden tabIndex={-1} onChange={(e) => attach(e.target.files?.[0])} />
        {media ? <div><MediaView desc={media} /><button type="button" className="text-xs underline" onClick={() => setMedia(null)}>Remove photo</button></div>
          : <button type="button" className="btn-ghost" disabled={uploading} onClick={() => file.current?.click()}><Paperclip className="h-4 w-4" aria-hidden />{uploading ? 'Uploading…' : 'Attach a photo'}</button>}
      </div>
      <fieldset className="grid gap-1.5"><legend className="label">When should it arrive?</legend>
        {([['now', 'Right now'], ['tomorrow', 'Tomorrow morning (9:00)'], ...(anniv ? [['anniversary', `On our anniversary (${anniv.date})`]] : []), ['custom', 'Pick a date and time']] as [When, string][]).map(([v, label]) => (
          <label key={v} className="flex items-center gap-2 text-sm"><input type="radio" name="when" checked={when === v} onChange={() => setWhen(v)} />{label}</label>
        ))}
        {when === 'custom' && <><label className="sr-only" htmlFor="ln-when">Delivery date and time</label><input id="ln-when" type="datetime-local" className="input" min={localInput(new Date())} value={custom} onChange={(e) => setCustom(e.target.value)} /></>}
        {when !== 'now' && <p className="text-xs text-muted">{partnerName} won’t see this note, or know it exists, until then. You can cancel it any time before it arrives.</p>}
      </fieldset>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <div className="flex gap-2"><button className="btn-primary" disabled={busy || uploading || !text.trim()}>{busy ? 'Sending…' : when === 'now' ? 'Send now' : 'Schedule'}</button><button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
