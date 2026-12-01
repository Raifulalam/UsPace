const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true, index: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    deletedAt: Date,
  },
  { timestamps: true }
);
schema.index({ coupleId: 1, deletedAt: 1, createdAt: -1 });
schema.index({ senderId: 1, createdAt: -1 });
module.exports = mongoose.model('SocialJoinMessage', schema);
