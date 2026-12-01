const mongoose = require('mongoose');
const config = require('../config/env');
const SocialPost = require('../models/SocialPost');
const SocialComment = require('../models/SocialComment');
const SocialReaction = require('../models/SocialReaction');
const SocialJoinMessage = require('../models/SocialJoinMessage');
const SocialMediaAsset = require('../models/SocialMediaAsset');
const Couple = require('../models/Couple');
const Block = require('../models/Block');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { getStorage, createSocialMediaStorageKey } = require('../storage');
const safety = require('./safetyService');

const DAY = 86400000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const DAILY_MEDIA_BYTES = 100 * 1024 * 1024;
const MEDIA_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
const signatures = {
  'image/jpeg': (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  'video/mp4': (bytes) => bytes.length >= 8 && bytes.toString('ascii', 4, 8) === 'ftyp',
  'video/webm': (bytes) => bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
};

const userView = (user) => user && ({
  id: user.id,
  username: user.username,
  displayName: user.displayName || user.username,
});

function assertLimitExceeded(count, max, code, message) {
  if (count >= max) throw new AppError(429, code, message);
}

function assertVerified(user) {
  if (config.REQUIRE_EMAIL_VERIFICATION && !user.emailVerifiedAt) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email first');
  }
}

async function findVisiblePost(user, postId) {
  const post = await SocialPost.findOne({ _id: postId, deletedAt: null }).select('authorId');
  if (!post || !(await User.exists({ _id: post.authorId, status: 'active' })) ||
    await safety.isBlockedEitherWay(user._id, post.authorId)) {
    throw new AppError(404, 'POST_NOT_FOUND', 'No such post');
  }
  return post;
}

async function createPost(user, input) {
  assertVerified(user);
  assertLimitExceeded(
    await SocialPost.countDocuments({ authorId: user._id, createdAt: { $gt: new Date(Date.now() - DAY) } }),
    20,
    'TOO_MANY_POSTS',
    'You have posted several times today. Try again tomorrow.'
  );

  let attachedMedia = null;
  if (input.mediaId) {
    const asset = await SocialMediaAsset.findOne({ _id: input.mediaId, ownerId: user._id });
    const expectedMime = input.kind === 'reel' ? /^video\// : input.kind === 'post' ? /^image\// : null;
    if (!asset || !expectedMime || !expectedMime.test(asset.mime) || asset.status === 'deleted') {
      throw new AppError(400, 'BAD_MEDIA', 'Attach an uploaded video to a reel or an image to a post');
    }
    if (asset.status !== 'ready') {
      throw new AppError(409, 'MEDIA_IN_USE', 'This upload is already attached to a post');
    }
    attachedMedia = await SocialMediaAsset.findOneAndUpdate(
      { _id: asset._id, ownerId: user._id, status: 'ready' },
      { $set: { status: 'attached' } },
      { new: true }
    );
    if (!attachedMedia) throw new AppError(409, 'MEDIA_IN_USE', 'This upload is already attached to a post');
  } else if (input.kind === 'reel') {
    throw new AppError(400, 'REEL_VIDEO_REQUIRED', 'A reel needs a video');
  }

  let post;
  try {
    post = await SocialPost.create({ authorId: user._id, ...input });
  } catch (error) {
    if (attachedMedia) {
      await SocialMediaAsset.updateOne({ _id: attachedMedia._id, ownerId: user._id, status: 'attached' }, { $set: { status: 'ready' } });
    }
    throw error;
  }
  return getPost(post._id, user);
}

async function getPost(id, user) {
  const post = await SocialPost.findOne({ _id: id, deletedAt: null })
    .populate({ path: 'authorId', match: { status: 'active' }, select: 'username displayName' })
    .populate('mediaId', 'mime');
  if (!post?.authorId) throw new AppError(404, 'POST_NOT_FOUND', 'No such post');
  if (await safety.isBlockedEitherWay(user._id, post.authorId._id)) {
    throw new AppError(404, 'POST_NOT_FOUND', 'No such post');
  }
  const [likes, comments] = await Promise.all([
    SocialReaction.countDocuments({ postId: post._id }),
    SocialComment.countDocuments({ postId: post._id, deletedAt: null }),
  ]);
  const liked = await SocialReaction.exists({ postId: post._id, userId: user._id });
  return postView(post, likes, comments, Boolean(liked));
}

function postView(post, likes, comments, liked) {
  return {
    id: post.id,
    author: userView(post.authorId),
    kind: post.kind,
    text: post.text,
    mediaId: post.mediaId ? String(post.mediaId._id ?? post.mediaId) : null,
    mediaMime: post.mediaId?.mime ?? null,
    likes,
    comments,
    liked,
    createdAt: post.createdAt,
  };
}

async function listFeed(user, { kind, offset }) {
  const blocks = await Block.find({ $or: [{ blockerId: user._id }, { blockedId: user._id }] }).select('blockerId blockedId');
  const blockedIds = new Set(blocks.map((b) => String(b.blockerId) === String(user._id) ? String(b.blockedId) : String(b.blockerId)));
  const filter = { deletedAt: null, authorId: { $nin: [...blockedIds] } };
  if (kind) filter.kind = kind;
  const posts = await SocialPost.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip(offset)
    .limit(30)
    .populate({ path: 'authorId', match: { status: 'active' }, select: 'username displayName' })
    .populate('mediaId', 'mime');
  const visiblePosts = posts.filter((post) => post.authorId);
  if (!visiblePosts.length) return { posts: [], hasMore: posts.length === 30 };
  const postIds = visiblePosts.map((p) => p._id);
  const [reactionRows, commentRows] = await Promise.all([
    SocialReaction.aggregate([
      { $match: { postId: { $in: postIds } } },
      { $group: { _id: '$postId', count: { $sum: 1 }, mine: { $sum: { $cond: [{ $eq: ['$userId', user._id] }, 1, 0] } } } },
    ]),
    SocialComment.aggregate([
      { $match: { postId: { $in: postIds }, deletedAt: null } },
      { $group: { _id: '$postId', count: { $sum: 1 } } },
    ]),
  ]);
  const reactions = new Map(reactionRows.map((r) => [String(r._id), r]));
  const comments = new Map(commentRows.map((r) => [String(r._id), r.count]));
  const items = visiblePosts.map((post) => {
    const r = reactions.get(String(post._id));
    return postView(post, r?.count ?? 0, comments.get(String(post._id)) ?? 0, Boolean(r?.mine));
  });
  return { posts: items, hasMore: posts.length === 30 };
}

async function setLike(user, postId, liked) {
  assertVerified(user);
  const post = await findVisiblePost(user, postId);
  if (liked) {
    try { await SocialReaction.create({ postId: post._id, userId: user._id }); }
    catch (error) {
      if (error.code !== 11000) throw error;
    }
  } else {
    await SocialReaction.deleteOne({ postId: post._id, userId: user._id });
  }
  return { liked, likes: await SocialReaction.countDocuments({ postId: post._id }) };
}

async function listComments(user, postId) {
  await findVisiblePost(user, postId);
  const rows = await SocialComment.find({ postId, deletedAt: null })
    .sort({ createdAt: 1 })
    .limit(100)
    .populate({ path: 'authorId', match: { status: 'active' }, select: 'username displayName' });
  const blocks = await Block.find({ $or: [{ blockerId: user._id }, { blockedId: user._id }] }).select('blockerId blockedId');
  const blockedIds = new Set(blocks.map((block) => String(block.blockerId) === String(user._id) ? String(block.blockedId) : String(block.blockerId)));
  return rows.filter((row) => row.authorId && !blockedIds.has(String(row.authorId._id))).map((row) => ({
    id: row.id,
    author: userView(row.authorId),
    text: row.text,
    createdAt: row.createdAt,
  }));
}

async function addComment(user, postId, text) {
  assertVerified(user);
  await findVisiblePost(user, postId);
  assertLimitExceeded(
    await SocialComment.countDocuments({ authorId: user._id, createdAt: { $gt: new Date(Date.now() - DAY) } }),
    50,
    'TOO_MANY_COMMENTS',
    'You have commented several times today. Try again tomorrow.'
  );
  const comment = await SocialComment.create({ postId, authorId: user._id, text });
  await comment.populate('authorId', 'username displayName');
  return { id: comment.id, author: userView(comment.authorId), text: comment.text, createdAt: comment.createdAt };
}

async function deleteComment(user, commentId) {
  const deleted = await SocialComment.findOneAndUpdate(
    { _id: commentId, authorId: user._id, deletedAt: null },
    { $set: { deletedAt: new Date() } }
  );
  if (!deleted) throw new AppError(404, 'COMMENT_NOT_FOUND', 'No such comment');
}

async function deletePost(user, postId) {
  const post = await SocialPost.findOneAndUpdate(
    { _id: postId, authorId: user._id, deletedAt: null },
    { $set: { deletedAt: new Date() } },
    { new: true }
  );
  if (!post) throw new AppError(404, 'POST_NOT_FOUND', 'No such post');
  await Promise.all([
    SocialComment.updateMany({ postId: post._id, deletedAt: null }, { $set: { deletedAt: new Date() } }),
    SocialReaction.deleteMany({ postId: post._id }),
  ]);
  if (post.mediaId) await removeMediaAsset(post.mediaId, user._id);
}

async function createMediaAsset(user, { mime, sizeBytes }) {
  assertVerified(user);
  if (!MEDIA_MIMES.includes(mime) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
    throw new AppError(400, 'BAD_MEDIA', 'Use a supported image or video up to 30 MB');
  }
  const day = new Date().toISOString().slice(0, 10);
  const pending = await SocialMediaAsset.countDocuments({ ownerId: user._id, status: { $in: ['pending', 'uploading'] } });
  if (pending >= 3) throw new AppError(429, 'TOO_MANY_UPLOADS', 'Finish or remove your pending uploads first');
  await User.updateOne(
    { _id: user._id, socialUploadDay: { $ne: day } },
    { $set: { socialUploadDay: day, socialUploadBytes: 0, socialUploadCount: 0 } }
  );
  const quota = await User.findOneAndUpdate(
    {
      _id: user._id,
      socialUploadDay: day,
      socialUploadBytes: { $lte: DAILY_MEDIA_BYTES - sizeBytes },
      socialUploadCount: { $lt: 20 },
    },
    { $inc: { socialUploadBytes: sizeBytes, socialUploadCount: 1 } },
    { new: true }
  );
  if (!quota) {
    throw new AppError(429, 'DAILY_UPLOAD_LIMIT', 'You have reached today’s upload limit');
  }
  const id = new mongoose.Types.ObjectId();
  try {
    const asset = await SocialMediaAsset.create({
      _id: id,
      ownerId: user._id,
      mime,
      sizeBytes,
      storageKey: createSocialMediaStorageKey(user.id, id, mime),
    });
    return { id: asset.id, mime: asset.mime, sizeBytes: asset.sizeBytes };
  } catch (error) {
    await User.updateOne({ _id: user._id, socialUploadDay: day }, { $inc: { socialUploadBytes: -sizeBytes, socialUploadCount: -1 } });
    throw error;
  }
}

async function uploadMedia(user, id, req) {
  const asset = await SocialMediaAsset.findOneAndUpdate(
    { _id: id, ownerId: user._id, status: 'pending' },
    { $set: { status: 'uploading' } },
    { new: true }
  );
  if (!asset) throw new AppError(404, 'MEDIA_NOT_FOUND', 'No such pending upload');
  const reset = () => SocialMediaAsset.updateOne({ _id: id, status: 'uploading' }, { $set: { status: 'pending' } });
  if (!(req.headers['content-type'] || '').startsWith('application/octet-stream')) {
    await reset();
    throw new AppError(415, 'BAD_CONTENT_TYPE', 'Upload must be application/octet-stream');
  }
  if (Number(req.headers['content-length']) !== asset.sizeBytes) {
    await reset();
    throw new AppError(400, 'SIZE_MISMATCH', 'Upload size does not match the reservation');
  }
  try {
    await getStorage().put(asset.storageKey, req, asset.sizeBytes);
  } catch (error) {
    await reset();
    if (error.code === 'SIZE_EXCEEDED' || error.code === 'SIZE_MISMATCH') {
      throw new AppError(400, 'SIZE_MISMATCH', 'Upload size does not match the reservation');
    }
    if (req.aborted) throw new AppError(499, 'UPLOAD_ABORTED', 'Upload interrupted');
    console.error('Social media storage upload failed', { code: error.code, httpCode: error.http_code });
    throw new AppError(503, 'MEDIA_STORAGE_UNAVAILABLE', 'Could not save your media right now. Please try again.');
  }
  const stream = getStorage().createReadStream(asset.storageKey);
  let valid = false;
  try {
    for await (const chunk of stream) {
      valid = signatures[asset.mime](Buffer.from(chunk));
      break;
    }
  } finally {
    stream.destroy();
  }
  if (!valid) {
    await getStorage().delete(asset.storageKey);
    await SocialMediaAsset.updateOne({ _id: id, ownerId: user._id, status: 'uploading' }, { $set: { status: 'pending' } });
    throw new AppError(415, 'BAD_MEDIA_CONTENT', 'The uploaded file does not match its declared type');
  }
  const ready = await SocialMediaAsset.findOneAndUpdate(
    { _id: id, ownerId: user._id, status: 'uploading' },
    { $set: { status: 'ready' } },
    { new: true }
  );
  if (!ready) {
    await getStorage().delete(asset.storageKey);
    throw new AppError(409, 'UPLOAD_CANCELLED', 'Upload was cancelled');
  }
  return { id: ready.id, mime: ready.mime, sizeBytes: ready.sizeBytes };
}

async function openMedia(user, id) {
  const post = await SocialPost.findOne({ mediaId: id, deletedAt: null }).select('authorId');
  if (!post || !(await User.exists({ _id: post.authorId, status: 'active' })) ||
    await safety.isBlockedEitherWay(user._id, post.authorId)) {
    throw new AppError(404, 'MEDIA_NOT_FOUND', 'No such media');
  }
  const asset = await SocialMediaAsset.findOne({ _id: id, status: 'attached' });
  if (!asset) throw new AppError(404, 'MEDIA_NOT_FOUND', 'No such media');
  return { asset, stream: getStorage().createReadStream(asset.storageKey) };
}

async function removeMediaAsset(id, ownerId) {
  const asset = await SocialMediaAsset.findOne({ _id: id, ownerId, status: { $ne: 'deleted' } });
  if (!asset) return false;
  if (await SocialPost.exists({ mediaId: asset._id, deletedAt: null })) {
    throw new AppError(409, 'MEDIA_IN_USE', 'This media is attached to a post');
  }
  const claimed = await SocialMediaAsset.findOneAndUpdate(
    { _id: asset._id, ownerId, status: asset.status },
    { $set: { status: 'deleting' } },
    { new: true }
  );
  if (!claimed) return false;
  await getStorage().delete(asset.storageKey);
  await SocialMediaAsset.updateOne({ _id: asset._id, ownerId, status: 'deleting' }, { $set: { status: 'deleted' } });
  return true;
}

async function sweepMedia(now = Date.now()) {
  let pending = 0;
  let orphans = 0;
  const pendingAssets = await SocialMediaAsset.find({
    status: { $in: ['pending', 'uploading', 'deleting'] },
    createdAt: { $lt: new Date(now - 60 * 60 * 1000) },
  }).limit(500);
  for (const asset of pendingAssets) {
    if (await removeMediaAsset(asset._id, asset.ownerId)) pending++;
  }
  const oldAssets = await SocialMediaAsset.find({
    status: { $in: ['ready', 'attached'] },
    createdAt: { $lt: new Date(now - 24 * 60 * 60 * 1000) },
  }).limit(500);
  for (const asset of oldAssets) {
    if (await removeMediaAsset(asset._id, asset.ownerId)) orphans++;
  }
  return { pending, orphans };
}

async function discoverCouples(user) {
  const blocks = await Block.find({ $or: [{ blockerId: user._id }, { blockedId: user._id }] }).select('blockerId blockedId');
  const blockedIds = new Set(blocks.map((b) => String(b.blockerId) === String(user._id) ? String(b.blockedId) : String(b.blockerId)));
  const couples = await Couple.find({ status: 'active', acceptJoinMessages: true, members: { $size: 2 } })
    .select('name members')
    .sort({ activatedAt: -1 })
    .limit(100)
    .populate('members', '_id status');
  return couples
    .filter((couple) => String(couple._id) !== String(user.coupleId) && couple.members.every((member) => member.status === 'active' && !blockedIds.has(String(member._id))))
    .map((couple) => ({ id: couple.id, name: couple.name }));
}

async function sendJoinMessage(user, coupleId, text) {
  assertVerified(user);
  if (user.coupleId) throw new AppError(409, 'ALREADY_IN_COUPLE', 'Only users without a couple can send join-interest messages');
  const couple = await Couple.findOne({ _id: coupleId, status: 'active', acceptJoinMessages: true, members: { $size: 2 } }).select('members');
  if (!couple) throw new AppError(404, 'COUPLE_NOT_FOUND', 'This couple is not accepting messages');
  if (await User.countDocuments({ _id: { $in: couple.members }, status: 'active' }) !== 2) {
    throw new AppError(404, 'COUPLE_NOT_FOUND', 'This couple is not accepting messages');
  }
  for (const memberId of couple.members) {
    if (await safety.isBlockedEitherWay(user._id, memberId)) throw new AppError(404, 'COUPLE_NOT_FOUND', 'This couple is not accepting messages');
  }
  assertLimitExceeded(
    await SocialJoinMessage.countDocuments({ senderId: user._id, createdAt: { $gt: new Date(Date.now() - DAY) } }),
    5,
    'TOO_MANY_JOIN_MESSAGES',
    'You have sent several messages today. Try again tomorrow.'
  );
  await SocialJoinMessage.create({ coupleId, senderId: user._id, text });
}

async function listReceivedJoinMessages(user) {
  if (!user.coupleId) return [];
  const couple = await Couple.findOne({ _id: user.coupleId, members: user._id, status: 'active' }).select('_id');
  if (!couple) return [];
  const rows = await SocialJoinMessage.find({ coupleId: couple._id, deletedAt: null }).sort({ createdAt: -1 }).limit(100);
  return rows.map((row) => ({ id: row.id, text: row.text, createdAt: row.createdAt }));
}

async function listSentJoinMessages(user) {
  const rows = await SocialJoinMessage.find({ senderId: user._id, deletedAt: null })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('coupleId', 'name');
  return rows.map((row) => ({
    id: row.id,
    coupleName: row.coupleId?.name ?? 'Couple',
    text: row.text,
    createdAt: row.createdAt,
  }));
}

async function deleteReceivedJoinMessage(user, messageId) {
  const message = await SocialJoinMessage.findOneAndUpdate(
    { _id: messageId, coupleId: user.coupleId, deletedAt: null },
    { $set: { deletedAt: new Date() } }
  );
  if (!message) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'No such message');
}

module.exports = {
  createPost, listFeed, setLike, listComments, addComment, deleteComment, deletePost,
  createMediaAsset, uploadMedia, openMedia, removeMediaAsset,
  sweepMedia, discoverCouples, sendJoinMessage, listReceivedJoinMessages, listSentJoinMessages, deleteReceivedJoinMessage,
};
