const mongoose = require('mongoose');

// One person's answer to the day's question. The text is encrypted. The server decides WHO may fetch it, and when.
const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    keyVersion: { type: Number, required: true },
    nonce: { type: String, required: true },
    ciphertext: { type: String, required: true },
    favoritedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);
schema.index({ coupleId: 1, userId: 1, day: 1 }, { unique: true });
schema.index({ coupleId: 1, day: 1 });
module.exports = mongoose.model('DailyAnswer', schema);
