const mongoose = require('mongoose');

// The date and repeat rule are readable (needed for ordering and, later, reminders); the title and emoji are encrypted.
const schema = new mongoose.Schema(
  {
    coupleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Couple', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientId: { type: String, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    repeat: { type: String, enum: ['none', 'yearly'], default: 'none' },
    keyVersion: { type: Number, required: true },
    nonce: { type: String, required: true },
    ciphertext: { type: String, required: true },
  },
  { timestamps: true }
);
schema.index({ createdBy: 1, clientId: 1 }, { unique: true });
schema.index({ coupleId: 1, date: 1 });
module.exports = mongoose.model('Milestone', schema);
