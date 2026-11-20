const mongoose = require('mongoose');

// A letter for your partner. Until `deliverAt` the server withholds the ciphertext from the recipient, which is how "surprise" and
// "scheduled" notes work. (The server enforces the timing. It cannot read the note either way.)
const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true },
    fromId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientNoteId: { type: String, required: true },
    keyVersion: { type: Number, required: true },
    nonce: { type: String, required: true },
    ciphertext: { type: String, required: true },
    mediaIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MediaAsset' }],
    deliverAt: { type: Date, required: true },
    deliveredAt: Date,
    readAt: Date,
    recipientHidden: { type: Boolean, default: false },
  },
  { timestamps: true }
);
schema.index({ fromId: 1, clientNoteId: 1 }, { unique: true });
schema.index({ deliveredAt: 1, deliverAt: 1 });
schema.index({ coupleId: 1, toId: 1, deliveredAt: -1 });
schema.index({ coupleId: 1, mediaIds: 1 });
module.exports = mongoose.model('LoveNote', schema);
