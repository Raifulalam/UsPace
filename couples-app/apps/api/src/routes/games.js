const router = require('express').Router();
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const S = require('../schemas/games');
const svc = require('../services/gamesService');

const json = (fn, status = 200) => asyncHandler(async (req, res) => res.status(status).json({ data: await fn(req) }));
const none = (fn) => asyncHandler(async (req, res) => { await fn(req); res.status(204).end(); });
router.use(authenticate);

// Daily question. The history route is registered first so "history" is never mistaken for a day.
router.get('/daily-history', validate(S.dailyHistory, 'query'), json((req) => svc.dailyHistory(req.user, req.query)));
router.get('/daily/:day', validate(S.dayParam, 'params'), json((req) => svc.getDaily(req.user, req.params.day)));
router.put('/daily/:day', validate(S.dayParam, 'params'), validate(S.dailyPut), json((req) => svc.putDaily(req.user, req.params.day, req.body)));
router.put('/daily/:day/favorite', validate(S.dayParam, 'params'), validate(S.favorite), none((req) => svc.favoriteDaily(req.user, req.params.day, req.body.favorite)));

router.get('/quizzes', json((req) => svc.listQuizzes(req.user).then((quizzes) => ({ quizzes }))));
router.post('/quizzes', validate(S.quizCreate), json((req) => svc.createQuiz(req.user, req.body).then((quiz) => ({ quiz })), 201));
router.post('/quizzes/:id/guess', validate(S.idParam, 'params'), validate(S.quizGuess), json((req) => svc.submitGuess(req.user, req.params.id, req.body).then((quiz) => ({ quiz }))));
router.delete('/quizzes/:id', validate(S.idParam, 'params'), none((req) => svc.deleteQuiz(req.user, req.params.id)));

router.get('/notes', validate(S.noteList, 'query'), json((req) => svc.listNotes(req.user, req.query)));
router.post('/notes', validate(S.noteCreate), json((req) => svc.createNote(req.user, req.body).then((note) => ({ note })), 201));
router.put('/notes/:id/read', validate(S.idParam, 'params'), none((req) => svc.markNoteRead(req.user, req.params.id)));
router.delete('/notes/:id', validate(S.idParam, 'params'), none((req) => svc.deleteNote(req.user, req.params.id)));

router.get('/milestones', json((req) => svc.listMilestones(req.user).then((milestones) => ({ milestones }))));
router.post('/milestones', validate(S.milestoneCreate), json((req) => svc.createMilestone(req.user, req.body).then((milestone) => ({ milestone })), 201));
router.delete('/milestones/:id', validate(S.idParam, 'params'), none((req) => svc.deleteMilestone(req.user, req.params.id)));

router.get('/mood', json((req) => svc.getMood(req.user)));
router.put('/mood', validate(S.moodPut), json((req) => svc.putMood(req.user, req.body).then((mood) => ({ mood }))));
router.delete('/mood', none((req) => svc.clearMood(req.user)));

module.exports = router;
