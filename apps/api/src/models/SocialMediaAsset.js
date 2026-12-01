const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    mime: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'], required: true },
    sizeBytes: { type: Number, required: true },
    storageKey: { type: String, required: true },
    status: { type: String, enum: ['pending', 'uploading', 'ready', 'attached', 'deleting', 'deleted'], default: 'pending' },
  },
  { timestamps: true }
);
schema.index({ ownerId: 1, status: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: 1 });
module.exports = mongoose.model('SocialMediaAsset', schema);
