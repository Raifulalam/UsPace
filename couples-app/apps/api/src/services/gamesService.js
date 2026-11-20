const DailyAnswer = require('../models/DailyAnswer');
const Quiz = require('../models/Quiz');
const LoveNote = require('../models/LoveNote');
const Milestone = require('../models/Milestone');
const Mood = require('../models/Mood');
const AppError = require('../utils/AppError');
const realtime = require('./realtime');
const media = require('./mediaService');
const { requireActiveCouple } = require('./access');

// Everything here is ciphertext. This service enforces the RULES of the games (who may see what, and when), never the content.
const DAY_MS = 86400000;
const stale = (couple, v) => { if (v !== couple.keyVersion) throw new AppError(409, 'KEY_VERSION_STALE', 'The room key changed; fetch the new key and retry', { currentKeyVersion: couple.keyVersion }); };
const partnerOf = (couple, user) => couple.members.find((m) => !m.equals(user._id));
const sealedView = (d) => ({ keyVersion: d.keyVersion, nonce: d.nonce, ciphertext: d.ciphertext });
const toUser = (id, event, payload) => realtime.emitToUser(String(id), event, payload);

// ---------- daily question ----------
const answerView = (a) => ({ userId: String(a.userId), day: a.day, ...sealedView(a), updatedAt: a.updatedAt });
/** People answer for roughly "today" (any time zone): yesterday, today or tomorrow in UTC. No back-filling old days. */
function assertDayInRange(day, at = Date.now()) {
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Math.floor(at / DAY_MS) * DAY_MS) / DAY_MS);
  if (diff < -1 || diff > 1) throw new AppError(400, 'DAY_OUT_OF_RANGE', 'You can only answer today’s question');
}

async function getDaily(user, day) {
  const couple = await requireActiveCouple(user);
  const partnerId = partnerOf(couple, user);
  const [mine, theirs] = await Promise.all([
    DailyAnswer.findOne({ coupleId: couple._id, userId: user._id, day }),
    partnerId ? DailyAnswer.findOne({ coupleId: couple._id, userId: partnerId, day }) : null,
  ]);
  // Your partner's answer is only released once YOU have answered, so nobody can copy the other's answer.
  return { day, mine: mine ? answerView(mine) : null, partnerAnswered: Boolean(theirs), partner: mine && theirs ? answerView(theirs) : null, locked: Boolean(mine && theirs) };
}

async function putDaily(user, day, input) {
  const couple = await requireActiveCouple(user);
  assertDayInRange(day);
  stale(couple, input.keyVersion);
  const partnerId = partnerOf(couple, user);
  const [mine, theirs] = await Promise.all([
    DailyAnswer.exists({ coupleId: couple._id, userId: user._id, day }),
    DailyAnswer.exists({ coupleId: couple._id, userId: partnerId, day }),
  ]);
  if (mine && theirs) throw new AppError(409, 'ANSWER_LOCKED', 'Both of you have answered, so this answer is now final');
  const doc = await DailyAnswer.findOneAndUpdate({ coupleId: couple._id, userId: user._id, day }, { $set: sealedView(input) }, { upsert: true, new: true });
  toUser(partnerId, 'daily:answered', { day, userId: String(user._id) });
  return getDaily(user, day).then((r) => ({ ...r, mine: answerView(doc) }));
}

async function dailyHistory(user, { before, limit, favorite }) {
  const couple = await requireActiveCouple(user);
  const partnerId = partnerOf(couple, user);
  const q = { coupleId: couple._id, userId: user._id };
  if (before) q.day = { $lt: before };
  if (favorite) q.favoritedBy = user._id;
  const rows = await DailyAnswer.find(q).sort({ day: -1 }).limit(limit + 1);
  const page = rows.slice(0, limit);
  const theirs = partnerId && page.length ? await DailyAnswer.find({ coupleId: couple._id, userId: partnerId, day: { $in: page.map((r) => r.day) } }) : [];
  const byDay = Object.fromEntries(theirs.map((t) => [t.day, t]));
  return {
    entries: page.map((m) => ({ day: m.day, mine: answerView(m), partner: byDay[m.day] ? answerView(byDay[m.day]) : null, favorite: m.favoritedBy.some((u) => u.equals(user._id)) })),
    nextBefore: rows.length > limit ? page[page.length - 1].day : null,
  };
}
async function favoriteDaily(user, day, favorite) {
  const couple = await requireActiveCouple(user);
  const r = await DailyAnswer.updateOne({ coupleId: couple._id, userId: user._id, day }, favorite ? { $addToSet: { favoritedBy: user._id } } : { $pull: { favoritedBy: user._id } });
  if (r.matchedCount === 0) throw new AppError(404, 'NOT_FOUND', 'Answer the question first');
}

// ---------- quizzes ----------
const MAX_OPEN_QUIZZES = 5;
const MAX_QUIZZES = 100;
function quizView(q, viewerId) {
  const creator = String(q.createdBy) === String(viewerId);
  const guesser = q.guess?.userId && String(q.guess.userId) === String(viewerId);
  return {
    id: q.id, createdBy: String(q.createdBy), clientQuizId: q.clientQuizId, status: q.status, createdAt: q.createdAt, mine: creator, ...sealedView(q),
    // The true answers go to the creator always, and to the guesser only AFTER their guesses are locked in.
    key: creator || (q.status === 'completed' && guesser) ? { nonce: q.key.nonce, ciphertext: q.key.ciphertext } : null,
    guess: q.status === 'completed' ? { userId: String(q.guess.userId), ...sealedView(q.guess), at: q.guess.at } : null,
  };
}
async function createQuiz(user, input) {
  const couple = await requireActiveCouple(user);
  stale(couple, input.keyVersion);
  if ((await Quiz.countDocuments({ coupleId: couple._id })) >= MAX_QUIZZES) throw new AppError(409, 'TOO_MANY_QUIZZES', 'Delete an old quiz first');
  if ((await Quiz.countDocuments({ coupleId: couple._id, createdBy: user._id, status: 'open' })) >= MAX_OPEN_QUIZZES) throw new AppError(409, 'TOO_MANY_OPEN', 'Wait for your partner to answer some of your quizzes first');
  let q;
  try {
    q = await Quiz.create({ coupleId: couple._id, createdBy: user._id, clientQuizId: input.clientQuizId, ...sealedView(input), key: input.key });
  } catch (e) {
    if (e.code === 11000) { const ex = await Quiz.findOne({ createdBy: user._id, clientQuizId: input.clientQuizId, coupleId: couple._id }); if (ex) return quizView(ex, user._id); }
    throw e;
  }
  toUser(partnerOf(couple, user), 'quiz:new', { id: q.id });
  return quizView(q, user._id);
}
async function listQuizzes(user) {
  const couple = await requireActiveCouple(user);
  return (await Quiz.find({ coupleId: couple._id }).sort({ createdAt: -1 }).limit(100)).map((q) => quizView(q, user._id));
}
async function submitGuess(user, id, input) {
  const couple = await requireActiveCouple(user);
  stale(couple, input.keyVersion);
  // Atomic: only the PARTNER (not the creator) can guess, and only once.
  const q = await Quiz.findOneAndUpdate(
    { _id: id, coupleId: couple._id, createdBy: { $ne: user._id }, status: 'open' },
    { $set: { status: 'completed', guess: { userId: user._id, ...sealedView(input), at: new Date() } } },
    { new: true }
  );
  if (!q) throw new AppError(409, 'CANNOT_GUESS', 'This quiz is not open for your guesses');
  toUser(q.createdBy, 'quiz:completed', { id: q.id });
  return quizView(q, user._id); // the key is included now, because the guess is stored
}
async function deleteQuiz(user, id) {
  const couple = await requireActiveCouple(user);
  const r = await Quiz.deleteOne({ _id: id, coupleId: couple._id, createdBy: user._id });
  if (r.deletedCount === 0) throw new AppError(404, 'NOT_FOUND', 'No such quiz');
}

// ---------- love notes ----------
const MAX_SCHEDULED = 20;
const noteView = (n) => ({
  id: n.id, fromId: String(n.fromId), toId: String(n.toId), clientNoteId: n.clientNoteId, ...sealedView(n), mediaIds: n.mediaIds.map(String),
  deliverAt: n.deliverAt, deliveredAt: n.deliveredAt || null, readAt: n.readAt || null, delivered: Boolean(n.deliveredAt), createdAt: n.createdAt,
});
async function createNote(user, input) {
  const couple = await requireActiveCouple(user);
  stale(couple, input.keyVersion);
  const partnerId = partnerOf(couple, user);
  const deliverAt = new Date(input.deliverAt);
  if (deliverAt.getTime() < Date.now() - 60000) throw new AppError(400, 'BAD_TIME', 'Choose a time in the future');
  if (deliverAt.getTime() > Date.now() + 366 * DAY_MS) throw new AppError(400, 'BAD_TIME', 'Notes can be scheduled up to a year ahead');
  if ((await LoveNote.countDocuments({ fromId: user._id, deliveredAt: null })) >= MAX_SCHEDULED) throw new AppError(409, 'TOO_MANY_SCHEDULED', 'You have many notes waiting to be delivered');
  if (input.mediaIds?.length) await media.assertAttachable(couple._id, input.mediaIds);
  const immediate = deliverAt.getTime() <= Date.now();
  let n;
  try {
    n = await LoveNote.create({ coupleId: couple._id, fromId: user._id, toId: partnerId, clientNoteId: input.clientNoteId, ...sealedView(input), mediaIds: input.mediaIds || [], deliverAt, deliveredAt: immediate ? new Date() : undefined });
  } catch (e) {
    if (e.code === 11000) { const ex = await LoveNote.findOne({ fromId: user._id, clientNoteId: input.clientNoteId }); if (ex) return noteView(ex); }
    throw e;
  }
  if (immediate) toUser(partnerId, 'note:delivered', { id: n.id, from: String(user._id) });
  return noteView(n);
}
/** Inbox: delivered notes only, so a scheduled note's content (and even its existence) stays hidden. Sent: all of yours. */
async function listNotes(user, { box, before, limit }) {
  const couple = await requireActiveCouple(user);
  const q = box === 'sent' ? { coupleId: couple._id, fromId: user._id } : { coupleId: couple._id, toId: user._id, deliveredAt: { $ne: null }, recipientHidden: { $ne: true } };
  if (before) q._id = { $lt: before };
  const rows = await LoveNote.find(q).sort({ _id: -1 }).limit(limit + 1);
  const page = rows.slice(0, limit);
  return { notes: page.map(noteView), nextBefore: rows.length > limit ? String(page[page.length - 1]._id) : null };
}
async function markNoteRead(user, id) {
  const couple = await requireActiveCouple(user);
  const n = await LoveNote.findOneAndUpdate({ _id: id, coupleId: couple._id, toId: user._id, deliveredAt: { $ne: null }, readAt: null }, { $set: { readAt: new Date() } }, { new: true });
  if (n) toUser(n.fromId, 'note:read', { id: n.id });
  return Boolean(n);
}
async function deleteNote(user, id) {
  const couple = await requireActiveCouple(user);
  const n = await LoveNote.findOne({ _id: id, coupleId: couple._id, $or: [{ fromId: user._id }, { toId: user._id }] });
  if (!n) throw new AppError(404, 'NOT_FOUND', 'No such note');
  if (String(n.fromId) === String(user._id)) {
    if (n.deliveredAt) throw new AppError(409, 'ALREADY_DELIVERED', 'A delivered note cannot be taken back');
    await LoveNote.deleteOne({ _id: n._id, deliveredAt: null }); // cancels the scheduled delivery
    await media.releaseIfUnreferenced(couple._id, n.mediaIds);
  } else {
    await LoveNote.updateOne({ _id: n._id }, { $set: { recipientHidden: true } }); // hides YOUR copy only
  }
}
/** Runs every 30 seconds: delivers every note whose time has come. Safe to run twice; each note flips exactly once. */
async function deliverDue(at = Date.now()) {
  const due = await LoveNote.find({ deliveredAt: null, deliverAt: { $lte: new Date(at) } }).limit(200);
  let delivered = 0;
  for (const d of due) {
    const n = await LoveNote.findOneAndUpdate({ _id: d._id, deliveredAt: null }, { $set: { deliveredAt: new Date() } }, { new: true });
    if (n) { delivered++; toUser(n.toId, 'note:delivered', { id: n.id, from: String(n.fromId) }); }
  }
  return { delivered };
}

// ---------- milestones ----------
const MAX_MILESTONES = 50;
const milestoneView = (m) => ({ id: m.id, createdBy: String(m.createdBy), clientId: m.clientId, date: m.date, repeat: m.repeat, ...sealedView(m) });
async function createMilestone(user, input) {
  const couple = await requireActiveCouple(user);
  stale(couple, input.keyVersion);
  if ((await Milestone.countDocuments({ coupleId: couple._id })) >= MAX_MILESTONES) throw new AppError(409, 'TOO_MANY_MILESTONES', 'You have reached the milestone limit');
  try {
    const m = await Milestone.create({ coupleId: couple._id, createdBy: user._id, clientId: input.clientId, date: input.date, repeat: input.repeat, ...sealedView(input) });
    toUser(partnerOf(couple, user), 'milestones:changed', {});
    return milestoneView(m);
  } catch (e) {
    if (e.code === 11000) { const ex = await Milestone.findOne({ createdBy: user._id, clientId: input.clientId }); if (ex) return milestoneView(ex); }
    throw e;
  }
}
async function listMilestones(user) {
  const couple = await requireActiveCouple(user);
  return (await Milestone.find({ coupleId: couple._id }).sort({ date: 1 })).map(milestoneView);
}
async function deleteMilestone(user, id) {
  const couple = await requireActiveCouple(user);
  const r = await Milestone.deleteOne({ _id: id, coupleId: couple._id }); // either partner may remove a shared milestone
  if (r.deletedCount === 0) throw new AppError(404, 'NOT_FOUND', 'No such milestone');
  toUser(partnerOf(couple, user), 'milestones:changed', {});
}

// ---------- mood ----------
const moodView = (m) => (m ? { userId: String(m.userId), ...sealedView(m), updatedAt: m.updatedAt } : null);
async function getMood(user) {
  const couple = await requireActiveCouple(user);
  const rows = await Mood.find({ coupleId: couple._id });
  const mine = rows.find((r) => r.userId.equals(user._id));
  return { mine: moodView(mine), partner: moodView(rows.find((r) => !r.userId.equals(user._id))) };
}
async function putMood(user, input) {
  const couple = await requireActiveCouple(user);
  stale(couple, input.keyVersion);
  const m = await Mood.findOneAndUpdate({ coupleId: couple._id, userId: user._id }, { $set: sealedView(input) }, { upsert: true, new: true });
  toUser(partnerOf(couple, user), 'mood:changed', { userId: String(user._id) });
  return moodView(m);
}
async function clearMood(user) {
  const couple = await requireActiveCouple(user);
  await Mood.deleteOne({ coupleId: couple._id, userId: user._id });
  toUser(partnerOf(couple, user), 'mood:changed', { userId: String(user._id) });
}

module.exports = {
  getDaily, putDaily, dailyHistory, favoriteDaily, createQuiz, listQuizzes, submitGuess, deleteQuiz,
  createNote, listNotes, markNoteRead, deleteNote, deliverDue, createMilestone, listMilestones, deleteMilestone, getMood, putMood, clearMood, assertDayInRange,
};
