const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    postId: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true, index: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    deletedAt: Date,
  },
  { timestamps: true }
);
schema.index({ postId: 1, deletedAt: 1, createdAt: 1 });
module.exports = mongoose.model('SocialComment', schema);
