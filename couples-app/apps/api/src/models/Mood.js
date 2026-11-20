const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    keyVersion: { type: Number, required: true },
    nonce: { type: String, required: true },
    ciphertext: { type: String, required: true },
  },
  { timestamps: true }
);
schema.index({ coupleId: 1, userId: 1 }, { unique: true });
module.exports = mongoose.model('Mood', schema);
