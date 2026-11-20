const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../src');

const day = (str) => Date.UTC(...str.split('-').map((n, i) => (i === 1 ? +n - 1 : +n)));

test('days together and the next anniversary', () => {
  const a = s.anniversaryInfo('2024-03-15', day('2026-03-10'));
  assert.deepEqual({ t: a.daysTogether, n: a.daysToNext, y: a.years, today: a.isToday, d: a.nextDate }, { t: 725, n: 5, y: 2, today: false, d: '2026-03-15' });
  const same = s.anniversaryInfo('2024-03-15', day('2026-03-15'));
  assert.equal(same.isToday, true);
  assert.equal(same.daysToNext, 0);
  assert.equal(same.years, 2);
  const after = s.anniversaryInfo('2024-03-15', day('2026-03-16'));
  assert.equal(after.nextDate, '2027-03-15');
  assert.equal(after.daysToNext, 364);
  assert.equal(after.years, 3);
  assert.equal(s.anniversaryInfo('2026-01-01', day('2026-01-31')).daysTogether, 30);
});

test('Feb 29 anniversaries land on Feb 28 in non-leap years and Feb 29 in leap years', () => {
  assert.equal(s.anniversaryInfo('2020-02-29', day('2023-02-27')).nextDate, '2023-02-28');
  assert.equal(s.anniversaryInfo('2020-02-29', day('2023-02-27')).daysToNext, 1);
  assert.equal(s.anniversaryInfo('2020-02-29', day('2024-02-28')).nextDate, '2024-02-29');
  assert.equal(s.anniversaryInfo('2020-02-29', day('2024-02-28')).years, 4);
  assert.equal(s.anniversaryInfo('2020-02-29', day('2023-02-28')).isToday, true);
});

test('a date in the future counts down to that date', () => {
  const f = s.anniversaryInfo('2030-01-01', day('2026-01-01'));
  assert.equal(f.upcoming, true);
  assert.equal(f.daysToNext, 1461);
  assert.equal(f.years, 0);
  assert.ok(f.daysTogether < 0);
});

test('invalid dates are rejected', () => {
  for (const bad of ['', 'nope', '2024-13-01', '2024-02-30', '2023-02-29', '24-01-01', null, undefined]) assert.equal(s.anniversaryInfo(bad, day('2026-01-01')), null);
  assert.equal(s.isLeap(2000), true); assert.equal(s.isLeap(1900), false); assert.equal(s.isLeap(2024), true);
  assert.equal(s.localTodayMs(new Date(2026, 5, 7, 23, 59)), Date.UTC(2026, 5, 7)); // the user's calendar day, not UTC's
});

test('initials and avatar colours', () => {
  assert.equal(s.initialsOf('alex'), 'A');
  assert.equal(s.initialsOf('  alex   morgan '), 'AM');
  assert.equal(s.initialsOf('Mary Jane Watson'), 'MW');
  assert.equal(s.initialsOf('💜 Sam'), '💜S');
  assert.equal(s.initialsOf(''), '?');
  assert.equal(s.hueOf('alex'), s.hueOf('alex'));
  assert.notEqual(s.hueOf('alex'), s.hueOf('sam'));
  for (const n of ['a', 'zzzz', '💜']) assert.ok(s.hueOf(n) >= 0 && s.hueOf(n) < 360);
});

test('relative times', () => {
  const now = Date.UTC(2026, 0, 20, 12);
  assert.equal(s.formatRelative(now - 10_000, now), 'just now');
  assert.equal(s.formatRelative(now - 5 * 60_000, now), '5 min ago');
  assert.equal(s.formatRelative(now - 3 * 3600_000, now), '3 h ago');
  assert.equal(s.formatRelative(now - 26 * 3600_000, now), 'yesterday');
  assert.equal(s.formatRelative(now - 5 * 86400_000, now), '5 days ago');
  assert.equal(s.formatRelative(now - 30 * 86400_000, now), '2025-12-21');
  assert.equal(s.formatRelative(now + 5000, now), 'just now'); // clock skew never shows the future
});

test('date dividers follow the viewer’s time zone', () => {
  const items = [{ t: '2026-03-01T23:30:00.000Z' }, { t: '2026-03-02T00:10:00.000Z' }, { t: '2026-03-02T10:00:00.000Z' }];
  assert.deepEqual(s.groupByDay(items, (x) => x.t, 0).map((g) => [g.key, g.items.length]), [['2026-03-01', 1], ['2026-03-02', 2]]);
  assert.deepEqual(s.groupByDay(items, (x) => x.t, 120).map((g) => [g.key, g.items.length]), [['2026-03-02', 3]]); // UTC+2
  assert.deepEqual(s.groupByDay([], (x) => x, 0), []);
});

test('reactions, stickers and replies accept only what we allow', () => {
  assert.equal(s.validateReaction({ emoji: '❤️' }), '❤️');
  for (const bad of [null, {}, { emoji: 'x' }, { emoji: '<script>' }, { emoji: ['❤️'] }, { emoji: '❤️❤️' }, 'a', 5]) assert.equal(s.validateReaction(bad), null);
  assert.equal(s.validateSticker({ sticker: '💜' }), '💜');
  assert.equal(s.validateSticker({ sticker: 'hello' }), null);
  const id = '00000000-0000-4000-8000-000000000001';
  assert.equal(s.validateReplyTo(id), id);
  for (const bad of ['x', '', null, 5, `${id}extra`, { id }]) assert.equal(s.validateReplyTo(bad), null);
});

test('disappearing timer options', () => {
  assert.deepEqual(s.ALLOWED_TTL, [0, 3600, 86400, 604800, 2592000]);
  assert.equal(s.TTL_OPTIONS[0].label, 'Off');
});

test('"Seen" marks the newest of MY messages that the partner has read', () => {
  const m = (id, sender) => ({ id, senderId: sender });
  const list = [m('a1', 'me'), m('a2', 'them'), m('a3', 'me'), m('a4', 'me'), m('a5', 'them')];
  assert.equal(s.lastSeenMessageId(list, 'a4', 'me'), 'a4');
  assert.equal(s.lastSeenMessageId(list, 'a3', 'me'), 'a3');
  assert.equal(s.lastSeenMessageId(list, 'a2', 'me'), 'a1');
  assert.equal(s.lastSeenMessageId(list, 'a0', 'me'), null);
  assert.equal(s.lastSeenMessageId(list, null, 'me'), null);
  assert.equal(s.lastSeenMessageId([{ id: null, senderId: 'me' }], 'zz', 'me'), null); // unsent local messages never show "Seen"
});

test('call durations', () => {
  assert.equal(s.formatDuration(0), '0:00');
  assert.equal(s.formatDuration(5), '0:05');
  assert.equal(s.formatDuration(65), '1:05');
  assert.equal(s.formatDuration(3599), '59:59');
  assert.equal(s.formatDuration(3600), '1:00:00');
  assert.equal(s.formatDuration(3725.9), '1:02:05');
  for (const bad of [-5, NaN, undefined, null, 'x']) assert.equal(s.formatDuration(bad), '0:00');
});

test('call-setup messages: only well-formed offers, answers and candidates pass', () => {
  assert.deepEqual(s.validateCallSignal({ t: 'offer', sdp: 'v=0\r\n', extra: 1 }), { t: 'offer', sdp: 'v=0\r\n' });
  assert.deepEqual(s.validateCallSignal({ t: 'answer', sdp: 'v=0' }), { t: 'answer', sdp: 'v=0' });
  const ice = { t: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 10.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'x' } };
  assert.deepEqual(s.validateCallSignal(ice), { t: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 10.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 } });
  assert.deepEqual(s.validateCallSignal({ t: 'ice', candidate: { candidate: '' } }), { t: 'ice', candidate: { candidate: '', sdpMid: null, sdpMLineIndex: null } }); // end of candidates
  for (const bad of [null, 'x', {}, { t: 'offer' }, { t: 'offer', sdp: '' }, { t: 'offer', sdp: 5 }, { t: 'offer', sdp: 'x'.repeat(30001) }, { t: 'hangup' },
    { t: 'ice' }, { t: 'ice', candidate: 'nope' }, { t: 'ice', candidate: { candidate: 'x'.repeat(2001) } }, { t: 'ice', candidate: { candidate: 'a', sdpMid: 5 } },
    { t: 'ice', candidate: { candidate: 'a', sdpMLineIndex: -1 } }, { t: 'ice', candidate: { candidate: 'a', sdpMLineIndex: 1.5 } }]) {
    assert.equal(s.validateCallSignal(bad), null, JSON.stringify(bad)?.slice(0, 60));
  }
});

// ---------------- couple experiences ----------------
const dayStr = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

test('the daily question: same for both partners, no repeats within a cycle, different per couple', () => {
  const n = s.QUESTIONS.length;
  assert.equal(n, 60);
  assert.equal(new Set(s.QUESTIONS.map((q) => q.id)).size, n);
  assert.deepEqual(s.questionForDay('2026-03-01', 'couple-A'), s.questionForDay('2026-03-01', 'couple-A'));
  const start = Math.floor(Date.UTC(2026, 0, 1) / 86400000);
  const first = Math.floor(start / n) * n + n; // start of a fresh cycle
  const ids = Array.from({ length: n }, (_, i) => s.questionForDay(dayStr(first + i), 'couple-A').id);
  assert.equal(new Set(ids).size, n); // every question exactly once
  const other = Array.from({ length: n }, (_, i) => s.questionForDay(dayStr(first + i), 'couple-B').id);
  assert.notDeepEqual(ids, other);
  assert.notEqual(ids.join(), Array.from({ length: n }, (_, i) => s.questionForDay(dayStr(first + n + i), 'couple-A').id).join()); // the next cycle is reshuffled
  for (const bad of ['', 'nope', '2026-13-01', null, undefined]) assert.equal(s.questionForDay(bad, 'x'), null);
  assert.ok(s.QUESTIONS.every((q) => q.text.length > 10 && q.text.length < 120));
});

test('quiz packs are well formed and validate', () => {
  assert.equal(s.QUIZ_PACKS.length, 3);
  for (const pack of s.QUIZ_PACKS) {
    assert.equal(pack.questions.length, 8);
    assert.ok(s.validateQuiz({ title: pack.title, questions: pack.questions }), pack.id);
  }
});

test('quizzes: untrusted shapes are rejected, choices must be in range, scoring is simple', () => {
  const quiz = { title: 'Us', questions: [{ q: 'A?', options: ['x', 'y'] }, { q: 'B?', options: ['a', 'b', 'c', 'd'] }] };
  assert.deepEqual(s.validateQuiz({ ...quiz, extra: 1 }), quiz);
  for (const bad of [null, {}, { title: '', questions: quiz.questions }, { title: 'T', questions: [] }, { title: 'T', questions: new Array(13).fill(quiz.questions[0]) },
    { title: 'T', questions: [{ q: 'A?', options: ['only'] }] }, { title: 'T', questions: [{ q: 'A?', options: ['1', '2', '3', '4', '5'] }] },
    { title: 'T', questions: [{ q: 'A?', options: ['1', ''] }] }, { title: 'x'.repeat(81), questions: quiz.questions }]) assert.equal(s.validateQuiz(bad), null);
  assert.deepEqual(s.validateQuizKey({ answers: [1, 3] }, quiz), { answers: [1, 3] });
  assert.deepEqual(s.validateGuess({ guesses: [0, 0] }, quiz), { guesses: [0, 0] });
  for (const bad of [{ answers: [2, 0] }, { answers: [0] }, { answers: [0, 0, 0] }, { answers: [0, '1'] }, { answers: [0, 1.5] }, { answers: [-1, 0] }, {}, null]) assert.equal(s.validateQuizKey(bad, quiz), null);
  assert.deepEqual(s.scoreQuiz([0, 1, 2, 3], [0, 1, 0, 0]), { correct: 2, total: 4, percent: 50 });
  assert.deepEqual(s.scoreQuiz([1], [1]), { correct: 1, total: 1, percent: 100 });
  assert.deepEqual(s.scoreQuiz([], []), { correct: 0, total: 0, percent: 0 });
});

test('answers, notes, milestones and moods accept only what we allow', () => {
  assert.deepEqual(s.validateAnswer({ text: 'You', x: 1 }), { text: 'You' });
  for (const bad of [null, {}, { text: '' }, { text: '   ' }, { text: 5 }, { text: 'x'.repeat(1001) }]) assert.equal(s.validateAnswer(bad), null);
  assert.deepEqual(s.validateNote({ text: 'Happy anniversary', sticker: '🌹' }), { text: 'Happy anniversary', sticker: '🌹' });
  assert.deepEqual(s.validateNote({ text: 'hi', media: [] }), { text: 'hi', media: [] });
  for (const bad of [null, { text: '' }, { text: 'x'.repeat(5001) }, { text: 'hi', sticker: 'nope' }, { text: 'hi', media: [1, 2] }, { text: 'hi', media: 'x' }]) assert.equal(s.validateNote(bad), null);
  assert.deepEqual(s.validateMilestone({ title: 'First trip', emoji: '✈️' }), { title: 'First trip', emoji: '✈️' });
  assert.deepEqual(s.validateMilestone({ title: 'Move-in day' }), { title: 'Move-in day' });
  for (const bad of [null, { title: '' }, { title: 'x'.repeat(81) }, { title: 'ok', emoji: '<script>' }, { title: 'ok', emoji: 'way too long emoji' }]) assert.equal(s.validateMilestone(bad), null);
  assert.deepEqual(s.validateMood({ emoji: '🥰', text: 'Missing you' }), { emoji: '🥰', text: 'Missing you' });
  assert.deepEqual(s.validateMood({ emoji: '😴' }), { emoji: '😴' });
  for (const bad of [null, { emoji: '💩' }, { emoji: '😴', text: 'x'.repeat(61) }, { emoji: '😴', text: 5 }, {}]) assert.equal(s.validateMood(bad), null);
});

test('gifts are stickers that arrive with an animation', () => {
  assert.equal(s.GIFTS.length, 8);
  for (const g of s.GIFTS) assert.equal(s.validateSticker({ sticker: g }), g);
  assert.equal(s.validateSticker({ sticker: '💜' }), '💜');
  assert.equal(s.validateSticker({ sticker: '💩' }), null);
});

test('milestone countdowns: yearly repeats, one-off dates, leap days', () => {
  const d = (y, m, dd) => Date.UTC(y, m - 1, dd);
  assert.deepEqual(s.nextOccurrence('2024-06-10', 'yearly', d(2026, 6, 1)), { date: '2026-06-10', daysAway: 9, isToday: false, years: 2 });
  assert.deepEqual(s.nextOccurrence('2024-06-10', 'yearly', d(2026, 6, 10)), { date: '2026-06-10', daysAway: 0, isToday: true, years: 2 });
  assert.deepEqual(s.nextOccurrence('2024-06-10', 'yearly', d(2026, 6, 11)), { date: '2027-06-10', daysAway: 364, isToday: false, years: 3 });
  assert.equal(s.nextOccurrence('2024-06-10', 'none', d(2026, 6, 1)), null); // a past one-off is over
  assert.deepEqual(s.nextOccurrence('2026-12-25', 'none', d(2026, 12, 1)), { date: '2026-12-25', daysAway: 24, isToday: false, years: 0 });
  assert.equal(s.nextOccurrence('2020-02-29', 'yearly', d(2023, 2, 1)).date, '2023-02-28');
  assert.equal(s.nextOccurrence('2020-02-29', 'yearly', d(2024, 2, 1)).date, '2024-02-29');
  assert.equal(s.nextOccurrence('2030-05-05', 'yearly', d(2026, 1, 1)).years, 0); // a future start counts down to its first occurrence
  assert.equal(s.nextOccurrence('garbage', 'yearly', d(2026, 1, 1)), null);
});
