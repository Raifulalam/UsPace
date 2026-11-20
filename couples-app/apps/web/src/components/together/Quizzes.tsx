'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { QUIZ_PACKS, scoreQuiz, validateGuess, validateQuiz, validateQuizKey, type Quiz, type QuizQ } from '@couples/space-core';
import { api } from '@/lib/api';
import type { QuizWire } from '@/lib/types';
import { G, useRun, type Ctx } from './shared';

type Mode = { k: 'list' } | { k: 'create' } | { k: 'take'; quiz: QuizWire };
const blank = (): QuizQ => ({ q: '', options: ['', ''] });

export default function Quizzes({ ctx }: { ctx: Ctx }) {
  const { user, e2ee, keyTick, keyVersion, partnerName, visible } = ctx;
  const [quizzes, setQuizzes] = useState<QuizWire[]>([]);
  const [mode, setMode] = useState<Mode>({ k: 'list' });
  const { busy, err, setErr, run } = useRun();

  const load = useCallback(async () => {
    try { setQuizzes((await api<{ quizzes: QuizWire[] }>(`${G}/quizzes`)).quizzes); } catch { setErr('Could not load quizzes.'); }
  }, [setErr]);
  useEffect(() => { if (!visible) return; void load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [visible, load]);

  const content = useCallback((q: QuizWire): Quiz | null => { void keyTick; return validateQuiz(e2ee.openGeneric('quiz', [q.clientQuizId, q.createdBy], q)); }, [e2ee, keyTick]);
  const answers = useCallback((q: QuizWire, c: Quiz) => (q.key ? validateQuizKey(e2ee.openGeneric('quizkey', [q.clientQuizId, q.createdBy], { keyVersion: q.keyVersion, ...q.key }), c)?.answers ?? null : null), [e2ee]);
  const guesses = useCallback((q: QuizWire, c: Quiz) => (q.guess ? validateGuess(e2ee.openGeneric('quizguess', [q.clientQuizId, q.createdBy], q.guess), c)?.guesses ?? null : null), [e2ee]);
  const who = (id: string) => (id === user.id ? 'You' : partnerName);

  if (mode.k === 'create') return <Create ctx={ctx} onDone={() => { setMode({ k: 'list' }); void load(); }} />;
  if (mode.k === 'take') return <Take ctx={ctx} quiz={mode.quiz} content={content(mode.quiz)} onDone={() => { setMode({ k: 'list' }); void load(); }} />;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Quizzes</h2><button className="btn-primary" onClick={() => setMode({ k: 'create' })}><Plus className="h-4 w-4" aria-hidden />New quiz</button></div>
      <p className="text-sm text-muted">Answer questions about yourself, then your partner guesses. It’s for fun, not a compatibility test. Your true answers stay locked until their guesses are in.</p>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {quizzes.length === 0 && <p className="card text-center text-muted">No quizzes yet. Make the first one 💜</p>}
      <ul className="grid gap-3">
        {quizzes.map((q) => {
          const c = content(q);
          const a = c ? answers(q, c) : null;
          const g = c ? guesses(q, c) : null;
          const score = c && a && g ? scoreQuiz(a, g) : null;
          return (
            <li key={q.id} className="card">
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="font-medium">{c?.title ?? '🔒 Waiting for the key…'}</h3>
                  <p className="text-xs text-muted">{c ? `${c.questions.length} questions · ` : ''}by {who(q.createdBy)}</p></div>
                {q.mine && <button className="btn-ghost px-2 py-1" aria-label="Delete quiz" disabled={busy} onClick={() => { if (confirm('Delete this quiz for both of you?')) void run(async () => { await api(`${G}/quizzes/${q.id}`, { method: 'DELETE' }); await load(); }); }}><Trash2 className="h-4 w-4" /></button>}
              </div>
              {q.status === 'open' && !q.mine && c && <button className="btn-primary mt-2" onClick={() => setMode({ k: 'take', quiz: q })}>Take this quiz</button>}
              {q.status === 'open' && q.mine && <p className="mt-2 text-sm text-muted">Waiting for {partnerName} to guess.</p>}
              {q.status === 'completed' && c && a && g && score && (
                <div className="mt-2">
                  <p className="font-medium">{q.mine ? `${partnerName} guessed` : 'You guessed'} {score.correct} of {score.total} ({score.percent}%) {score.percent >= 75 ? '🎉' : score.percent >= 40 ? '😊' : '😅'}</p>
                  <details className="mt-1 text-sm"><summary className="cursor-pointer text-accent2">See the answers</summary>
                    <ul className="mt-2 grid gap-2">{c.questions.map((qq, i) => (
                      <li key={i} className="rounded-xl border border-line p-2"><p className="font-medium">{qq.q}</p>
                        <p>{who(q.createdBy)}: {qq.options[a[i]]}</p>
                        <p className={a[i] === g[i] ? 'text-emerald-600' : 'text-red-500'}>{who(q.guess!.userId)} guessed: {qq.options[g[i]]} {a[i] === g[i] ? '✓' : '✗'}</p></li>
                    ))}</ul></details>
                </div>
              )}
              {q.status === 'completed' && !score && <p className="mt-2 text-sm text-muted">🔒 Waiting for the key…</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Create({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const { user, e2ee, keyVersion } = ctx;
  const [title, setTitle] = useState('');
  const [qs, setQs] = useState<QuizQ[]>([]);
  const [mine, setMine] = useState<number[]>([]);
  const { busy, err, run } = useRun();
  const pick = (id: string) => { const p = QUIZ_PACKS.find((x) => x.id === id)!; setTitle(p.title); setQs(p.questions.map((q) => ({ q: q.q, options: [...q.options] }))); setMine(p.questions.map(() => 0)); };
  const quiz = useMemo(() => validateQuiz({ title, questions: qs }), [title, qs]);
  const setQ = (i: number, f: (q: QuizQ) => QuizQ) => setQs((l) => l.map((x, j) => (j === i ? f(x) : x)));

  const submit = () => run(async () => {
    if (!quiz) throw new Error('Give the quiz a title, and every question at least two options.');
    const clientQuizId = crypto.randomUUID();
    const content = e2ee.sealGeneric('quiz', [clientQuizId, user.id], keyVersion, quiz);
    const key = e2ee.sealGeneric('quizkey', [clientQuizId, user.id], keyVersion, { answers: mine });
    await api(`${G}/quizzes`, { method: 'POST', body: { clientQuizId, ...content, key: { nonce: key.nonce, ciphertext: key.ciphertext } } });
    onDone();
  });

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">New quiz</h2><button className="btn-ghost" onClick={onDone}>Cancel</button></div>
      <div className="card flex flex-wrap gap-2" role="group" aria-label="Start from a set of questions">
        {QUIZ_PACKS.map((p) => <button key={p.id} className="btn-ghost" onClick={() => pick(p.id)}>{p.title}</button>)}
        <button className="btn-ghost" onClick={() => { setTitle(''); setQs([blank()]); setMine([0]); }}>Write my own</button>
      </div>
      {qs.length > 0 && (
        <>
          <div><label className="label" htmlFor="qz-title">Title</label><input id="qz-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <p className="text-sm text-muted">Pick <strong>your own</strong> answer to each question. Your partner will try to guess them.</p>
          <ol className="grid gap-3">
            {qs.map((q, i) => (
              <li key={i} className="card grid gap-2">
                <label className="label" htmlFor={`qz-q${i}`}>Question {i + 1}</label>
                <input id={`qz-q${i}`} className="input" maxLength={140} value={q.q} onChange={(e) => setQ(i, (x) => ({ ...x, q: e.target.value }))} />
                <fieldset className="grid gap-1.5"><legend className="sr-only">Options (select your answer)</legend>
                  {q.options.map((o, j) => (
                    <div key={j} className="flex items-center gap-2">
                      <input type="radio" name={`ans-${i}`} aria-label={`My answer is option ${j + 1}`} checked={mine[i] === j} onChange={() => setMine((m) => m.map((v, k) => (k === i ? j : v)))} />
                      <input className="input py-2" aria-label={`Option ${j + 1}`} maxLength={60} value={o} onChange={(e) => setQ(i, (x) => ({ ...x, options: x.options.map((y, k) => (k === j ? e.target.value : y)) }))} />
                      {q.options.length > 2 && <button type="button" className="text-xs underline" onClick={() => { setQ(i, (x) => ({ ...x, options: x.options.filter((_, k) => k !== j) })); setMine((m) => m.map((v, k) => (k === i ? Math.min(v, q.options.length - 2) : v))); }}>remove</button>}
                    </div>
                  ))}
                  {q.options.length < 4 && <button type="button" className="w-fit text-xs underline" onClick={() => setQ(i, (x) => ({ ...x, options: [...x.options, ''] }))}>+ add option</button>}
                </fieldset>
                {qs.length > 1 && <button type="button" className="w-fit text-xs underline" onClick={() => { setQs((l) => l.filter((_, k) => k !== i)); setMine((m) => m.filter((_, k) => k !== i)); }}>Remove question</button>}
              </li>
            ))}
          </ol>
          {qs.length < 12 && <button className="btn-ghost w-fit" onClick={() => { setQs((l) => [...l, blank()]); setMine((m) => [...m, 0]); }}><Plus className="h-4 w-4" aria-hidden />Add question</button>}
          {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
          <button className="btn-primary" disabled={busy || !quiz} onClick={submit}>{busy ? 'Sending…' : 'Send quiz'}</button>
        </>
      )}
    </div>
  );
}

function Take({ ctx, quiz, content, onDone }: { ctx: Ctx; quiz: QuizWire; content: Quiz | null; onDone: () => void }) {
  const { e2ee, keyVersion, partnerName } = ctx;
  const [picks, setPicks] = useState<number[]>(() => (content ? content.questions.map(() => -1) : []));
  const { busy, err, run } = useRun();
  if (!content) return <div className="card"><p>🔒 Waiting for the key…</p><button className="btn-ghost mt-2" onClick={onDone}>Back</button></div>;
  const ready = picks.every((p) => p >= 0);
  const submit = () => run(async () => {
    const sealed = e2ee.sealGeneric('quizguess', [quiz.clientQuizId, quiz.createdBy], keyVersion, { guesses: picks });
    await api(`${G}/quizzes/${quiz.id}/guess`, { method: 'POST', body: sealed });
    onDone();
  });
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{content.title}</h2><button className="btn-ghost" onClick={onDone}>Cancel</button></div>
      <p className="text-sm text-muted">Guess what {partnerName} answered. Your guesses are final once you send them.</p>
      <ol className="grid gap-3">
        {content.questions.map((q, i) => (
          <li key={i} className="card"><fieldset><legend className="mb-2 font-medium">{i + 1}. {q.q}</legend>
            <div className="grid gap-1.5">{q.options.map((o, j) => <label key={j} className="flex items-center gap-2"><input type="radio" name={`g-${i}`} checked={picks[i] === j} onChange={() => setPicks((p) => p.map((v, k) => (k === i ? j : v)))} />{o}</label>)}</div></fieldset></li>
        ))}
      </ol>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <button className="btn-primary" disabled={busy || !ready} onClick={submit}>{busy ? 'Sending…' : 'Lock in my guesses'}</button>
    </div>
  );
}
