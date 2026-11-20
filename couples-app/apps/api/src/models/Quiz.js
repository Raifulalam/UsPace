const mongoose = require('mongoose');

// The questions (`ciphertext`) are visible to both partners. The creator's TRUE answers (`key`) are released to the partner only
// after the partner's guesses have been stored, so the answers cannot be peeked at before guessing.
const sealed = { keyVersion: { type: Number }, nonce: { type: String }, ciphertext: { type: String } };
const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientQuizId: { type: String, required: true },
    ...sealed,
    key: { nonce: String, ciphertext: String },
    guess: { userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, ...sealed, at: Date },
    status: { type: String, enum: ['open', 'completed'], default: 'open' },
  },
  { timestamps: true }
);
schema.index({ createdBy: 1, clientQuizId: 1 }, { unique: true });
schema.index({ coupleId: 1, createdAt: -1 });
module.exports = mongoose.model('Quiz', schema);
