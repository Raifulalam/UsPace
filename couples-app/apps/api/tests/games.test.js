const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { createApp } = require('../src/app');
const games = require('../src/services/gamesService');
const settings = require('../src/services/settingsService');
const retention = require('../src/services/retentionService');
const Couple = require('../src/models/Couple');
const LoveNote = require('../src/models/LoveNote');
const Quiz = require('../src/models/Quiz');
const DailyAnswer = require('../src/models/DailyAnswer');
const Milestone = require('../src/models/Milestone');
const Mood = require('../src/models/Mood');
const MediaAsset = require('../src/models/MediaAsset');
const { startDb, stopDb, registerUser, authed, makeCouple } = require('./helpers');

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

const rnd = (n) => crypto.randomBytes(n).toString('base64');
const uuid = () => crypto.randomUUID();
const enc = (over = {}) => ({ keyVersion: 1, nonce: rnd(24), ciphertext: rnd(60), ...over });
const dayOffset = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const oid = (id) => new mongoose.Types.ObjectId(id);
const G = '/api/v1/games';

describe('daily question', () => {
  test('the partner\'s answer is released only after you answer yours, and answers lock once both are in', async () => {
    const { A, B } = await makeCouple(app);
    const day = dayOffset(0);
    const a1 = enc();
    expect((await A.put(`${G}/daily/${day}`, a1)).status).toBe(200);
    const aView = (await A.get(`${G}/daily/${day}`)).body.data;
    expect(aView).toMatchObject({ partnerAnswered: false, partner: null, locked: false });
    const bView = await B.get(`${G}/daily/${day}`);
    expect(bView.body.data).toMatchObject({ mine: null, partnerAnswered: true, partner: null }); // B can see that A answered, not what
    expect(JSON.stringify(bView.body)).not.toContain(a1.ciphertext);

    const a2 = enc();
    expect((await A.put(`${G}/daily/${day}`, a2)).status).toBe(200); // A can still edit before B answers
    const b1 = await B.put(`${G}/daily/${day}`, enc());
    expect(b1.body.data.partner.ciphertext).toBe(a2.ciphertext); // B answered, so now B sees A's latest
    expect((await A.get(`${G}/daily/${day}`)).body.data).toMatchObject({ partnerAnswered: true, locked: true });
    expect((await A.put(`${G}/daily/${day}`, enc())).body.error.code).toBe('ANSWER_LOCKED');
    expect((await B.put(`${G}/daily/${day}`, enc())).status).toBe(409);
  });

  test('only today (any time zone) can be answered; input is validated', async () => {
    const { A } = await makeCouple(app);
    expect((await A.put(`${G}/daily/${dayOffset(-5)}`, enc())).body.error.code).toBe('DAY_OUT_OF_RANGE');
    expect((await A.put(`${G}/daily/${dayOffset(3)}`, enc())).status).toBe(400);
    expect((await A.put(`${G}/daily/${dayOffset(1)}`, enc())).status).toBe(200);
    expect((await A.put(`${G}/daily/${dayOffset(-1)}`, enc())).status).toBe(200);
    expect((await A.put(`${G}/daily/2026-13-40`, enc())).status).toBe(400);
    expect((await A.put(`${G}/daily/${dayOffset(0)}`, enc({ keyVersion: 9 }))).status).toBe(409);
    expect((await A.put(`${G}/daily/${dayOffset(0)}`, { ...enc(), text: 'plaintext!' })).status).toBe(400);
    const outsider = authed(app, await registerUser(app));
    expect((await outsider.put(`${G}/daily/${dayOffset(0)}`, enc())).status).toBe(404);
    expect((await outsider.get(`${G}/daily/${dayOffset(0)}`)).status).toBe(404);
  });

  test('history only lists days you answered, shows the partner when both did, and favourites are personal', async () => {
    const { A, B } = await makeCouple(app);
    const yesterday = dayOffset(-1), today = dayOffset(0);
    await A.put(`${G}/daily/${yesterday}`, enc());
    await B.put(`${G}/daily/${yesterday}`, enc());
    await A.put(`${G}/daily/${today}`, enc());

    const ha = (await A.get(`${G}/daily-history`)).body.data.entries;
    expect(ha.map((e) => e.day)).toEqual([today, yesterday]);
    expect(ha[0].partner).toBeNull();
    expect(ha[1].partner).not.toBeNull();
    expect((await B.get(`${G}/daily-history`)).body.data.entries.map((e) => e.day)).toEqual([yesterday]); // B has not answered today, so today is not in B's history
    expect((await A.get(`${G}/daily-history?before=${today}`)).body.data.entries.map((e) => e.day)).toEqual([yesterday]);

    expect((await A.put(`${G}/daily/${yesterday}/favorite`, { favorite: true })).status).toBe(204);
    expect((await A.get(`${G}/daily-history?favorite=true`)).body.data.entries.map((e) => e.day)).toEqual([yesterday]);
    expect((await B.get(`${G}/daily-history?favorite=true`)).body.data.entries).toHaveLength(0);
    expect((await B.put(`${G}/daily/${today}/favorite`, { favorite: true })).status).toBe(404); // you can only favourite a day you answered
  });
});

describe('quizzes', () => {
  const quizBody = () => ({ clientQuizId: uuid(), ...enc(), key: { nonce: rnd(24), ciphertext: rnd(40) } });

  test('the true answers reach the guesser only after their guesses are stored', async () => {
    const { A, B } = await makeCouple(app);
    const body = quizBody();
    const created = await A.post(`${G}/quizzes`, body);
    expect(created.status).toBe(201);
    expect(created.body.data.quiz.key.ciphertext).toBe(body.key.ciphertext); // the creator always has their own answers

    const before = await B.get(`${G}/quizzes`);
    const seen = before.body.data.quizzes[0];
    expect(seen).toMatchObject({ mine: false, status: 'open', key: null, guess: null });
    expect(JSON.stringify(before.body)).not.toContain(body.key.ciphertext); // not in the response at all

    expect((await A.post(`${G}/quizzes/${seen.id}/guess`, enc())).body.error.code).toBe('CANNOT_GUESS'); // you cannot guess your own quiz
    const guess = enc();
    const done = await B.post(`${G}/quizzes/${seen.id}/guess`, guess);
    expect(done.status).toBe(200);
    expect(done.body.data.quiz).toMatchObject({ status: 'completed', key: { ciphertext: body.key.ciphertext } }); // released now
    const after = (await A.get(`${G}/quizzes`)).body.data.quizzes[0];
    expect(after).toMatchObject({ status: 'completed', guess: { ciphertext: guess.ciphertext } });
    expect((await B.post(`${G}/quizzes/${seen.id}/guess`, enc())).status).toBe(409); // guesses are final
  });

  test('limits, idempotency, deleting, stale keys and isolation', async () => {
    const { A, B } = await makeCouple(app);
    const other = await makeCouple(app);
    const first = quizBody();
    const id1 = (await A.post(`${G}/quizzes`, first)).body.data.quiz.id;
    expect((await A.post(`${G}/quizzes`, first)).body.data.quiz.id).toBe(id1); // retry-safe
    for (let i = 0; i < 4; i++) expect((await A.post(`${G}/quizzes`, quizBody())).status).toBe(201);
    expect((await A.post(`${G}/quizzes`, quizBody())).body.error.code).toBe('TOO_MANY_OPEN');
    expect((await A.post(`${G}/quizzes`, { ...quizBody(), keyVersion: 9 })).status).toBe(409);
    expect((await other.A.get(`${G}/quizzes`)).body.data.quizzes).toHaveLength(0);
    expect((await other.A.post(`${G}/quizzes/${id1}/guess`, enc())).status).toBe(409);
    expect((await B.del(`${G}/quizzes/${id1}`)).status).toBe(404); // only the creator can delete
    expect((await A.del(`${G}/quizzes/${id1}`)).status).toBe(204);
    expect(await Quiz.countDocuments({ _id: oid(id1) })).toBe(0);
  });
});

describe('love notes', () => {
  const noteBody = (over = {}) => ({ clientNoteId: uuid(), ...enc(), deliverAt: new Date(Date.now() + 3600e3).toISOString(), ...over });
  async function upload(U, user) {
    const asset = (await U.post('/api/v1/media', { kind: 'image', sizeBytes: 100 })).body.data.asset;
    await request(app).put(`/api/v1/media/${asset.id}/blob`).set('Authorization', `Bearer ${user.token}`).set('Content-Type', 'application/octet-stream').send(crypto.randomBytes(100));
    return asset;
  }

  test('a scheduled note is invisible to the recipient until its time, then delivered once', async () => {
    const { A, B } = await makeCouple(app);
    const body = noteBody();
    const created = await A.post(`${G}/notes`, body);
    expect(created.status).toBe(201);
    expect(created.body.data.note.delivered).toBe(false);
    const inbox = await B.get(`${G}/notes`);
    expect(inbox.body.data.notes).toHaveLength(0);
    expect(JSON.stringify(inbox.body)).not.toContain(body.ciphertext); // withheld, not just hidden in the UI
    const sent = await A.get(`${G}/notes?box=sent`);
    expect(sent.body.data.notes[0]).toMatchObject({ delivered: false, ciphertext: body.ciphertext }); // the author always sees their own

    expect((await games.deliverDue()).delivered).toBe(0);
    await LoveNote.collection.updateOne({ clientNoteId: body.clientNoteId }, { $set: { deliverAt: new Date(Date.now() - 1000) } });
    expect((await games.deliverDue()).delivered).toBe(1);
    expect((await games.deliverDue()).delivered).toBe(0); // exactly once
    const now = (await B.get(`${G}/notes`)).body.data.notes;
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ delivered: true, ciphertext: body.ciphertext, fromId: created.body.data.note.fromId });

    expect((await B.put(`${G}/notes/${now[0].id}/read`)).status).toBe(204);
    expect((await A.get(`${G}/notes?box=sent`)).body.data.notes[0].readAt).toBeTruthy();
    expect((await A.del(`${G}/notes/${now[0].id}`)).body.error.code).toBe('ALREADY_DELIVERED'); // a delivered note cannot be unsent
    expect((await B.del(`${G}/notes/${now[0].id}`)).status).toBe(204); // but the recipient can hide their copy
    expect((await B.get(`${G}/notes`)).body.data.notes).toHaveLength(0);
    expect((await A.get(`${G}/notes?box=sent`)).body.data.notes).toHaveLength(1);
  });

  test('immediate delivery, cancelling before delivery, and time limits', async () => {
    const { A, B } = await makeCouple(app);
    const now = await A.post(`${G}/notes`, noteBody({ deliverAt: new Date().toISOString() }));
    expect(now.body.data.note.delivered).toBe(true);
    expect((await B.get(`${G}/notes`)).body.data.notes).toHaveLength(1);

    const later = (await A.post(`${G}/notes`, noteBody())).body.data.note;
    expect((await B.del(`${G}/notes/${later.id}`)).status).toBe(404); // the recipient cannot even see it exists
    expect((await A.del(`${G}/notes/${later.id}`)).status).toBe(204); // the author cancels the surprise
    await LoveNote.updateMany({}, { deliverAt: new Date(0) }); // nothing is left to deliver
    expect((await games.deliverDue()).delivered).toBe(0);

    expect((await A.post(`${G}/notes`, noteBody({ deliverAt: new Date(Date.now() + 2 * 366 * 86400000).toISOString() }))).body.error.code).toBe('BAD_TIME');
    expect((await A.post(`${G}/notes`, noteBody({ deliverAt: new Date(Date.now() - 600000).toISOString() }))).body.error.code).toBe('BAD_TIME');
    expect((await A.post(`${G}/notes`, noteBody({ deliverAt: 'tomorrow' }))).status).toBe(400);
    expect((await A.post(`${G}/notes`, noteBody({ keyVersion: 9 }))).status).toBe(409);
    expect((await A.post(`${G}/notes`, { ...noteBody(), text: 'plaintext' })).status).toBe(400);
  });

  test('at most 20 notes waiting; a note\'s photo is protected, then freed when the note is cancelled', async () => {
    const { a, A } = await makeCouple(app);
    for (let i = 0; i < 20; i++) expect((await A.post(`${G}/notes`, noteBody())).status).toBe(201);
    expect((await A.post(`${G}/notes`, noteBody())).body.error.code).toBe('TOO_MANY_SCHEDULED');

    const c = await makeCouple(app);
    const pending = (await c.A.post('/api/v1/media', { kind: 'image', sizeBytes: 100 })).body.data.asset;
    expect((await c.A.post(`${G}/notes`, noteBody({ mediaIds: [pending.id] }))).status).toBe(400); // only finished uploads
    const asset = await upload(c.A, c.a);
    const note = (await c.A.post(`${G}/notes`, noteBody({ mediaIds: [asset.id] }))).body.data.note;
    await MediaAsset.collection.updateOne({ _id: oid(asset.id) }, { $set: { readyAt: new Date(Date.now() - 25 * 3600000) } });
    await require('../src/services/mediaService').sweep();
    expect((await MediaAsset.findById(asset.id)).status).toBe('ready'); // referenced by the note, so the sweep leaves it
    await c.A.del(`${G}/notes/${note.id}`);
    expect((await MediaAsset.findById(asset.id)).status).toBe('deleted');
    expect(a.user.id).toBeTruthy();
  });
});

describe('milestones and mood', () => {
  test('milestones are shared, idempotent, capped, and either partner can remove one', async () => {
    const { A, B } = await makeCouple(app);
    const m = { clientId: uuid(), date: '2024-06-10', repeat: 'yearly', ...enc() };
    const made = await A.post(`${G}/milestones`, m);
    expect(made.status).toBe(201);
    expect((await A.post(`${G}/milestones`, m)).body.data.milestone.id).toBe(made.body.data.milestone.id);
    expect((await B.get(`${G}/milestones`)).body.data.milestones).toHaveLength(1);
    expect((await A.post(`${G}/milestones`, { ...m, clientId: uuid(), keyVersion: 9 })).status).toBe(409);
    expect((await A.post(`${G}/milestones`, { ...m, clientId: uuid(), repeat: 'monthly' })).status).toBe(400);
    expect((await A.post(`${G}/milestones`, { ...m, clientId: uuid(), date: '2024-02-31' })).status).toBe(400);
    for (let i = 0; i < 49; i++) expect((await A.post(`${G}/milestones`, { clientId: uuid(), date: '2025-01-01', repeat: 'none', ...enc() })).status).toBe(201);
    expect((await A.post(`${G}/milestones`, { clientId: uuid(), date: '2025-01-01', ...enc() })).body.error.code).toBe('TOO_MANY_MILESTONES');
    expect((await B.del(`${G}/milestones/${made.body.data.milestone.id}`)).status).toBe(204);
    expect((await B.del(`${G}/milestones/${made.body.data.milestone.id}`)).status).toBe(404);
  });

  test('mood: each person sets their own, the partner sees it, and it can be cleared', async () => {
    const { a, b, A, B } = await makeCouple(app);
    const mine = enc();
    expect((await A.put(`${G}/mood`, mine)).status).toBe(200);
    expect((await A.put(`${G}/mood`, enc({ keyVersion: 9 }))).status).toBe(409);
    const bView = (await B.get(`${G}/mood`)).body.data;
    expect(bView.mine).toBeNull();
    expect(bView.partner).toMatchObject({ userId: a.user.id, ciphertext: mine.ciphertext });
    expect((await B.put(`${G}/mood`, enc())).status).toBe(200);
    expect((await A.get(`${G}/mood`)).body.data.partner.userId).toBe(b.user.id);
    expect((await A.del(`${G}/mood`)).status).toBe(204);
    expect((await B.get(`${G}/mood`)).body.data.partner).toBeNull();
    const outsider = authed(app, await registerUser(app));
    expect((await outsider.get(`${G}/mood`)).status).toBe(404);
  });
});

test('the admin "games" switch turns all of it off immediately', async () => {
  const { A } = await makeCouple(app);
  try {
    await settings.update({ features: { games: false } }, 'test');
    for (const path of ['/mood', '/quizzes', '/milestones', '/notes', `/daily/${dayOffset(0)}`]) {
      const r = await A.get(`${G}${path}`);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('FEATURE_DISABLED');
    }
  } finally { await settings.update({ features: { games: true } }, 'test'); }
  expect((await A.get(`${G}/mood`)).status).toBe(200);
});

test('everything is erased with a closed room', async () => {
  const { A, B, b } = await makeCouple(app);
  const coupleId = (await A.get('/api/v1/couples/me')).body.data.couple.id;
  await A.put(`${G}/daily/${dayOffset(0)}`, enc());
  await A.post(`${G}/quizzes`, { clientQuizId: uuid(), ...enc(), key: { nonce: rnd(24), ciphertext: rnd(40) } });
  await A.post(`${G}/notes`, { clientNoteId: uuid(), ...enc(), deliverAt: new Date(Date.now() + 3600e3).toISOString() });
  await A.post(`${G}/milestones`, { clientId: uuid(), date: '2025-05-05', ...enc() });
  await B.put(`${G}/mood`, enc());
  await A.post('/api/v1/couples/me/leave');
  await Couple.collection.updateOne({ _id: oid(coupleId) }, { $set: { closedAt: new Date(Date.now() - 40 * 86400000) } });
  await retention.sweep();
  const q = { coupleId: oid(coupleId) };
  expect([await DailyAnswer.countDocuments(q), await Quiz.countDocuments(q), await LoveNote.countDocuments(q), await Milestone.countDocuments(q), await Mood.countDocuments(q)]).toEqual([0, 0, 0, 0, 0]);
  expect(b.user.id).toBeTruthy();
});
