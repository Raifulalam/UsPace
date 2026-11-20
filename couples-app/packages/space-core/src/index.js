// Pure helpers for the Our Space home screen and chat extras (no dependencies, testable without a browser).
const DAY = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- anniversary maths (calendar dates, UTC arithmetic so there are no daylight-saving surprises) ----------
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? { y, mo, d } : null;
}
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Today's CALENDAR day in the user's own time zone, as a timestamp the maths above understands. */
const localTodayMs = (d = new Date()) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * @param dateStr  YYYY-MM-DD the couple chose
 * @param todayMs  midnight-UTC timestamp of the calendar day to measure from (use localTodayMs())
 * Feb 29 anniversaries fall on Feb 28 in non-leap years. A date in the future counts down to that date.
 */
function anniversaryInfo(dateStr, todayMs = localTodayMs()) {
  const p = parseDate(dateStr);
  if (!p) return null;
  const start = Date.UTC(p.y, p.mo - 1, p.d);
  const today = new Date(todayMs);
  const ty = today.getUTCFullYear();
  if (start > todayMs) return { upcoming: true, daysTogether: Math.floor((todayMs - start) / DAY), daysToNext: Math.round((start - todayMs) / DAY), years: 0, isToday: false, nextDate: iso(start) };
  const on = (year) => Date.UTC(year, p.mo - 1, p.mo === 2 && p.d === 29 && !isLeap(year) ? 28 : p.d);
  let year = ty;
  let next = on(year);
  if (next < todayMs) { year += 1; next = on(year); }
  return {
    upcoming: false, daysTogether: Math.floor((todayMs - start) / DAY), daysToNext: Math.round((next - todayMs) / DAY),
    years: year - p.y, isToday: next === todayMs, nextDate: iso(next),
  };
}

// ---------- display helpers ----------
const initialsOf = (name) => {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = (w) => Array.from(w)[0].toUpperCase();
  return words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
};
/** Stable colour for an avatar, derived from a username. */
function hueOf(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 360;
}
function formatRelative(thenMs, nowMs = Date.now()) {
  const s = Math.max(0, Math.round((nowMs - thenMs) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : new Date(thenMs).toISOString().slice(0, 10);
}
/** 'YYYY-MM-DD' of an instant in a given time zone offset (minutes east of UTC). Used for date dividers in chat. */
const dayKey = (isoString, offsetMinutes = 0) => new Date(Date.parse(isoString) + offsetMinutes * 60000).toISOString().slice(0, 10);
function groupByDay(items, getIso, offsetMinutes = 0) {
  const groups = [];
  for (const item of items) {
    const key = dayKey(getIso(item), offsetMinutes);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item); else groups.push({ key, items: [item] });
  }
  return groups;
}

// ---------- chat extras ----------
const TTL_OPTIONS = [
  { sec: 0, label: 'Off' }, { sec: 3600, label: '1 hour' }, { sec: 86400, label: '24 hours' }, { sec: 604800, label: '7 days' }, { sec: 2592000, label: '30 days' },
];
const ALLOWED_TTL = TTL_OPTIONS.map((o) => o.sec);
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const STICKERS = ['💜', '🥰', '😘', '🤗', '😍', '🎉', '✨', '🌹', '🍕', '🎶', '🏖️', '🌙'];

/** Decrypted reaction payloads are untrusted: only allow-listed emoji get through. */
const validateReaction = (p) => (p && typeof p === 'object' && REACTIONS.includes(p.emoji) ? p.emoji : null);
const GIFTS = ['🌹', '💐', '🍫', '🧸', '💎', '🎁', '🍰', '☕']; // gifts are stickers that also play a small animation when they arrive
const validateSticker = (p) => (p && typeof p === 'object' && (STICKERS.includes(p.sticker) || GIFTS.includes(p.sticker)) ? p.sticker : null);
/** A reply points at another message by its client id; anything else is ignored. */
const validateReplyTo = (v) => (typeof v === 'string' && UUID.test(v) ? v : null);

/** Walks the list from newest to oldest and returns the newest message this person sent that the partner has seen. */
function lastSeenMessageId(messages, partnerLastReadId, myId) {
  if (!partnerLastReadId) return null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.id && m.senderId === myId && m.id <= partnerLastReadId) return m.id; // ObjectIds sort by creation time
  }
  return null;
}


// ============================================================================
// Couple experiences: daily questions, quizzes, love notes, milestones, mood, gifts
// ============================================================================
const QUESTIONS = [
  'What is a small thing I do that always makes you smile?', 'What is your happiest memory of us so far?', 'What song reminds you of me?',
  'Where would you take us for a surprise weekend away?', 'What is something you have never told me you admire about me?', 'What was your first impression of me?',
  'What is your favourite way for us to spend a lazy Sunday?', 'What is one thing you would love us to try together this year?', 'When did you first realise you cared about me?',
  'What is a meal that feels like home to you?', 'What is a dream you have that you rarely talk about?', 'What is your favourite photo of us, and why?',
  'What makes you feel most loved by me?', 'What is a tradition you would like us to start?', 'If we could live anywhere for a year, where would it be?',
  'What is something I taught you without meaning to?', 'What is your favourite thing about how we talk to each other?', 'What is the kindest thing someone has done for you recently?',
  'What would our perfect ordinary day look like?', 'What is a fear you would like me to know about?', 'What is something you are proud of this week?',
  'Which of my habits do you secretly find adorable?', 'What is a place that feels like “ours”?', 'What is the best gift you have ever received, and why?',
  'What is one thing you want us to never stop doing?', 'What is a movie we should watch together soon?', 'How do you like to be comforted on a hard day?',
  'What is a funny memory that still makes you laugh?', 'What is something new you would like to learn together?', 'What was the best part of your day today?',
  'What does “home” mean to you?', 'What is something you are looking forward to?', 'If you could relive one day with me, which would it be?',
  'What is a compliment you never get tired of hearing?', 'What is a small luxury you could not live without?', 'What is your idea of a perfect date night?',
  'What is something you would like to say thank you for?', 'Which season reminds you most of us?', 'What is a goal you would like my help with?',
  'What is the bravest thing you have done?', 'What is one thing you would change about the world, if you could?', 'What is a smell or sound that brings back a lovely memory?',
  'What is your favourite thing about waking up next to (or calling) me?', 'What is a skill you wish you had?', 'What do you think we will be doing in ten years?',
  'What is a joke only the two of us understand?', 'What is a quality you hope we always share?', 'What is the most spontaneous thing you would do with me?',
  'What is something on your wish list that costs nothing?', 'What do you love most about the way we handle disagreements?', 'What is a book, show or game you want to share with me?',
  'What is a perfect gift that is not an object?', 'What is something you do to relax that I may not know about?', 'Who in your life are you most grateful for, and why?',
  'What is something small we could do this week to make it special?', 'What is your favourite childhood memory?', 'What is something you want me to remember about today?',
  'What is a place you want to visit before anywhere else?', 'What is something you have learned about love?', 'If our relationship were a song, what would it be called?',
].map((text, i) => ({ id: `q${String(i + 1).padStart(2, '0')}`, text }));

function hash32(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/**
 * The question of the day. Both partners get the same one (same couple seed + same date) and no question repeats
 * until all of them have been asked once: each cycle of N days is a different shuffle of the bank.
 */
function questionForDay(day, seed) {
  const p = parseDate(day);
  if (!p) return null;
  const dayNumber = Math.floor(Date.UTC(p.y, p.mo - 1, p.d) / DAY);
  const n = QUESTIONS.length;
  const cycle = Math.floor(dayNumber / n);
  const rand = mulberry32(hash32(`${seed}|${cycle}`));
  const order = QUESTIONS.map((_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return QUESTIONS[order[((dayNumber % n) + n) % n]];
}

// ---------- quizzes: guess each other's answers (for fun, not a scientific compatibility test) ----------
const QUIZ_PACKS = [
  { id: 'favourites', title: 'Favourites', questions: [
    { q: 'Favourite way to spend a lazy Sunday?', options: ['Movie marathon', 'A long walk', 'Sleeping in', 'Cooking something nice'] },
    { q: 'Favourite season?', options: ['Spring', 'Summer', 'Autumn', 'Winter'] },
    { q: 'Ideal breakfast?', options: ['Something sweet', 'Something savoury', 'Just coffee', 'Skip it'] },
    { q: 'Favourite kind of music right now?', options: ['Pop', 'Rock', 'Chill / acoustic', 'Dance'] },
    { q: 'Best holiday?', options: ['Beach', 'City break', 'Mountains', 'Staying home'] },
    { q: 'Favourite dessert type?', options: ['Chocolate', 'Fruity', 'Ice cream', 'Not a dessert person'] },
    { q: 'Preferred way to travel?', options: ['Plane', 'Train', 'Car', 'Walking / cycling'] },
    { q: 'Favourite time of day?', options: ['Early morning', 'Afternoon', 'Evening', 'Late night'] },
  ] },
  { id: 'us', title: 'About us', questions: [
    { q: 'Who said “I love you” first?', options: ['Me', 'You', 'At the same time', 'We never worked it out'] },
    { q: 'Who is more likely to be late?', options: ['Me', 'You', 'Both of us', 'Neither'] },
    { q: 'Who plans the surprises?', options: ['Me', 'You', 'Both of us', 'We are bad at surprises'] },
    { q: 'Who falls asleep first?', options: ['Me', 'You', 'It varies', 'We stay up too late'] },
    { q: 'Who is the better cook?', options: ['Me', 'You', 'Equal', 'We order in'] },
    { q: 'Who texts back faster?', options: ['Me', 'You', 'Equal', 'It depends on the day'] },
    { q: 'Who cries at movies?', options: ['Me', 'You', 'Both of us', 'Neither'] },
    { q: 'Who is the bigger romantic?', options: ['Me', 'You', 'Both of us', 'We are both secretly soft'] },
  ] },
  { id: 'dreams', title: 'Dreams and plans', questions: [
    { q: 'A dream trip?', options: ['Japan', 'Italy', 'A road trip close to home', 'Somewhere remote and quiet'] },
    { q: 'A skill to learn together?', options: ['Dancing', 'Cooking a new cuisine', 'A language', 'An outdoor sport'] },
    { q: 'Where would you like to live someday?', options: ['By the sea', 'In a big city', 'In the countryside', 'Wherever we are together'] },
    { q: 'A pet you would love?', options: ['A dog', 'A cat', 'Something else', 'No pets, thanks'] },
    { q: 'Ideal weekend plan?', options: ['An adventure', 'Friends and family', 'Just the two of us', 'A project at home'] },
    { q: 'What would you do with a surprise day off?', options: ['Explore somewhere new', 'Rest completely', 'Be with loved ones', 'Work on a hobby'] },
    { q: 'A tradition to start?', options: ['A yearly trip', 'A weekly date night', 'Letters to each other', 'A special holiday ritual'] },
    { q: 'A goal for next year?', options: ['Travel more', 'Get fitter', 'Save together', 'Learn something new'] },
  ] },
];

const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const isStr = (s, min, max) => typeof s === 'string' && s.trim().length >= min && s.length <= max;

const validateAnswer = (p) => (p && typeof p === 'object' && isStr(p.text, 1, 1000) ? { text: p.text } : null);

function validateQuiz(p) {
  if (!p || typeof p !== 'object' || !isStr(p.title, 1, 80) || !Array.isArray(p.questions) || p.questions.length < 1 || p.questions.length > 12) return null;
  const questions = [];
  for (const q of p.questions) {
    if (!q || !isStr(q.q, 1, 140) || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4 || q.options.some((o) => !isStr(o, 1, 60))) return null;
    questions.push({ q: q.q, options: q.options.slice() });
  }
  return { title: p.title, questions };
}
/** One chosen option per question, each within range. Used for both the creator's true answers and the partner's guesses. */
function validateChoices(list, quiz) {
  if (!Array.isArray(list) || !quiz || list.length !== quiz.questions.length) return null;
  return list.every((v, i) => isInt(v, 0, quiz.questions[i].options.length - 1)) ? list.slice() : null;
}
const validateQuizKey = (p, quiz) => { const a = p && typeof p === 'object' ? validateChoices(p.answers, quiz) : null; return a ? { answers: a } : null; };
const validateGuess = (p, quiz) => { const g = p && typeof p === 'object' ? validateChoices(p.guesses, quiz) : null; return g ? { guesses: g } : null; };
function scoreQuiz(answers, guesses) {
  const total = Math.min(answers.length, guesses.length);
  const correct = answers.slice(0, total).filter((a, i) => a === guesses[i]).length;
  return { correct, total, percent: total ? Math.round((correct / total) * 100) : 0 };
}

// ---------- love notes, milestones, mood, gifts ----------
const validateNote = (p) => {
  if (!p || typeof p !== 'object' || !isStr(p.text, 1, 5000)) return null;
  const out = { text: p.text };
  if (p.sticker !== undefined) { if (!STICKERS.includes(p.sticker) && !GIFTS.includes(p.sticker)) return null; out.sticker = p.sticker; }
  if (p.media !== undefined) { if (!Array.isArray(p.media) || p.media.length > 1) return null; out.media = p.media; } // the web app checks each descriptor with media-core
  return out;
};
const EMOJI_LABEL = /^[^\u0000-\u001f\u007f<>]{1,8}$/u;
const validateMilestone = (p) => (p && typeof p === 'object' && isStr(p.title, 1, 80) && (p.emoji === undefined || (typeof p.emoji === 'string' && EMOJI_LABEL.test(p.emoji))) ? { title: p.title, ...(p.emoji ? { emoji: p.emoji } : {}) } : null);

const MOODS = [
  { emoji: '😊', label: 'Happy' }, { emoji: '🥰', label: 'In love' }, { emoji: '😴', label: 'Sleepy' }, { emoji: '😎', label: 'Chilling' }, { emoji: '🤒', label: 'Unwell' }, { emoji: '😢', label: 'Sad' },
  { emoji: '😤', label: 'Frustrated' }, { emoji: '🤯', label: 'Overwhelmed' }, { emoji: '🥳', label: 'Celebrating' }, { emoji: '🤗', label: 'Need a hug' }, { emoji: '🍕', label: 'Hungry' }, { emoji: '💪', label: 'Motivated' },
];
const validateMood = (p) => (p && typeof p === 'object' && MOODS.some((m) => m.emoji === p.emoji) && (p.text === undefined || isStr(p.text, 0, 60)) ? { emoji: p.emoji, ...(p.text ? { text: p.text } : {}) } : null);

/** Next time a milestone date comes around. Yearly ones repeat (Feb 29 falls on Feb 28 in non-leap years); one-off dates in the past return null. */
function nextOccurrence(dateStr, repeat, todayMs = localTodayMs()) {
  const p = parseDate(dateStr);
  if (!p) return null;
  const start = Date.UTC(p.y, p.mo - 1, p.d);
  if (repeat !== 'yearly') return start >= todayMs ? { date: iso(start), daysAway: Math.round((start - todayMs) / DAY), isToday: start === todayMs, years: 0 } : null;
  const ty = new Date(todayMs).getUTCFullYear();
  const on = (year) => Date.UTC(year, p.mo - 1, p.mo === 2 && p.d === 29 && !isLeap(year) ? 28 : p.d);
  let year = Math.max(ty, p.y);
  let next = on(year);
  if (next < todayMs) { year += 1; next = on(year); }
  return { date: iso(next), daysAway: Math.round((next - todayMs) / DAY), isToday: next === todayMs, years: year - p.y };
}

// ---------- calls ----------
const formatDuration = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

/**
 * Call-setup messages (SDP offers/answers and ICE candidates) arrive from the partner's device, decrypted.
 * Treat them as untrusted: only these exact shapes with sane sizes get through to the browser's WebRTC stack.
 */
function validateCallSignal(p) {
  if (!p || typeof p !== 'object') return null;
  if (p.t === 'offer' || p.t === 'answer') return typeof p.sdp === 'string' && p.sdp.length > 0 && p.sdp.length <= 30000 ? { t: p.t, sdp: p.sdp } : null;
  if (p.t === 'ice') {
    const c = p.candidate;
    if (!c || typeof c !== 'object' || typeof c.candidate !== 'string' || c.candidate.length > 2000) return null; // '' marks the end of candidates
    const mid = c.sdpMid == null ? null : typeof c.sdpMid === 'string' && c.sdpMid.length <= 64 ? c.sdpMid : undefined;
    const idx = c.sdpMLineIndex == null ? null : Number.isInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 && c.sdpMLineIndex <= 64 ? c.sdpMLineIndex : undefined;
    return mid === undefined || idx === undefined ? null : { t: 'ice', candidate: { candidate: c.candidate, sdpMid: mid, sdpMLineIndex: idx } };
  }
  return null;
}

module.exports = {
  QUESTIONS, questionForDay, QUIZ_PACKS, validateAnswer, validateQuiz, validateQuizKey, validateGuess, validateChoices, scoreQuiz,
  validateNote, validateMilestone, MOODS, validateMood, GIFTS, nextOccurrence,
  formatDuration, validateCallSignal,
  DAY, anniversaryInfo, localTodayMs, parseDate, isLeap, initialsOf, hueOf, formatRelative, dayKey, groupByDay,
  TTL_OPTIONS, ALLOWED_TTL, REACTIONS, STICKERS, validateReaction, validateSticker, validateReplyTo, lastSeenMessageId,
};
