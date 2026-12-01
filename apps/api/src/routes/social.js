const router = require('express').Router();
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { zObjectId } = require('../utils/b64');
const svc = require('../services/socialService');

const kinds = ['post', 'reel', 'wish', 'announcement'];
const mimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
const idParams = z.object({ id: zObjectId }).strict();
const coupleParams = z.object({ coupleId: zObjectId }).strict();
const feedQuery = z.object({
  kind: z.enum(kinds).optional(),
  offset: z.coerce.number().int().min(0).max(500).default(0),
}).strict();
const createPost = z.object({
  kind: z.enum(kinds),
  text: z.string().trim().min(1).max(2000),
  mediaId: zObjectId.optional(),
}).strict().superRefine((post, ctx) => {
  if (post.kind === 'reel' && !post.mediaId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mediaId'], message: 'A reel needs a video' });
  if (['wish', 'announcement'].includes(post.kind) && post.mediaId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mediaId'], message: 'Wishes and announcements are text-only' });
});
const commentSchema = z.object({ text: z.string().trim().min(1).max(1000) }).strict();
const likeSchema = z.object({ liked: z.boolean() }).strict();
const mediaSchema = z.object({
  mime: z.enum(mimeTypes),
  sizeBytes: z.number().int().min(1).max(30 * 1024 * 1024),
}).strict();
const joinMessageSchema = z.object({ text: z.string().trim().min(1).max(1000) }).strict();

router.use(authenticate);
router.get('/feed', validate(feedQuery, 'query'), asyncHandler(async (req, res) => {
  res.json({ data: await svc.listFeed(req.user, req.query) });
}));
router.post('/posts', validate(createPost), asyncHandler(async (req, res) => {
  res.status(201).json({ data: { post: await svc.createPost(req.user, req.body) } });
}));
router.delete('/posts/:id', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  await svc.deletePost(req.user, req.params.id);
  res.status(204).end();
}));
router.put('/posts/:id/like', validate(idParams, 'params'), validate(likeSchema), asyncHandler(async (req, res) => {
  res.json({ data: await svc.setLike(req.user, req.params.id, req.body.liked) });
}));
router.get('/posts/:id/comments', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  res.json({ data: { comments: await svc.listComments(req.user, req.params.id) } });
}));
router.post('/posts/:id/comments', validate(idParams, 'params'), validate(commentSchema), asyncHandler(async (req, res) => {
  res.status(201).json({ data: { comment: await svc.addComment(req.user, req.params.id, req.body.text) } });
}));
router.delete('/comments/:id', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  await svc.deleteComment(req.user, req.params.id);
  res.status(204).end();
}));

router.get('/couples', asyncHandler(async (req, res) => {
  res.json({ data: { couples: await svc.discoverCouples(req.user) } });
}));
router.post('/couples/:coupleId/messages', validate(coupleParams, 'params'), validate(joinMessageSchema), asyncHandler(async (req, res) => {
  await svc.sendJoinMessage(req.user, req.params.coupleId, req.body.text);
  res.status(201).json({ data: { message: 'Anonymous message sent' } });
}));
router.get('/join-messages/inbox', asyncHandler(async (req, res) => {
  res.json({ data: { messages: await svc.listReceivedJoinMessages(req.user) } });
}));
router.get('/join-messages/sent', asyncHandler(async (req, res) => {
  res.json({ data: { messages: await svc.listSentJoinMessages(req.user) } });
}));
router.delete('/join-messages/inbox/:id', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  await svc.deleteReceivedJoinMessage(req.user, req.params.id);
  res.status(204).end();
}));

router.post('/media', validate(mediaSchema), asyncHandler(async (req, res) => {
  res.status(201).json({ data: { asset: await svc.createMediaAsset(req.user, req.body) } });
}));
router.put('/media/:id/blob', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  res.json({ data: { asset: await svc.uploadMedia(req.user, req.params.id, req) } });
}));
router.get('/media/:id/blob', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  const { asset, stream } = await svc.openMedia(req.user, req.params.id);
  res.set({
    'Content-Type': asset.mime,
    'Content-Length': String(asset.sizeBytes),
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=60',
  });
  stream.on('error', (error) => {
    console.error('Unable to stream social media', { mediaId: req.params.id, error });
    if (res.headersSent) {
      res.destroy(error);
      return;
    }

    const missing = error.code === 'ENOENT';
    res.removeHeader('Content-Length');
    res.removeHeader('Content-Disposition');
    res.set({
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    res.status(missing ? 404 : 500).json({
      error: {
        code: missing ? 'MEDIA_FILE_MISSING' : 'MEDIA_READ_FAILED',
        message: missing
          ? 'This photo is missing from storage. Please upload it again.'
          : 'Could not read this photo. Please try again.',
      },
    });
  });
  stream.pipe(res);
}));
router.delete('/media/:id', validate(idParams, 'params'), asyncHandler(async (req, res) => {
  await svc.removeMediaAsset(req.params.id, req.user._id);
  res.status(204).end();
}));

module.exports = router;
