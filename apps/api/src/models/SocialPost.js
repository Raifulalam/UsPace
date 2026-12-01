const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['post', 'reel', 'wish', 'announcement'], required: true, index: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    mediaId: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialMediaAsset' },
    deletedAt: Date,
  },
  { timestamps: true }
);
schema.index({ deletedAt: 1, createdAt: -1, _id: -1 });
schema.index({ authorId: 1, deletedAt: 1, createdAt: -1 });
schema.index({ mediaId: 1 }, { unique: true, partialFilterExpression: { mediaId: { $exists: true }, deletedAt: null } });

module.exports = mongoose.model('SocialPost', schema);
