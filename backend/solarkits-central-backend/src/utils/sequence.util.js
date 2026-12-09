const mongoose = require('mongoose');
const { USER_DB: db } = require('../config/databases');

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { collection: 'system_sequence_counters', versionKey: false }
);

const SequenceCounter = db.models.system_sequence_counters || db.model('system_sequence_counters', counterSchema);

/**
 * Atomically increments and returns the next sequence number or formatted code.
 * Prevents race conditions from Date.now() slices or countDocuments() + 1.
 */
async function nextSequenceValue(counterKey) {
  const doc = await SequenceCounter.findOneAndUpdate(
    { _id: String(counterKey) },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  ).lean();
  return doc.seq;
}

async function nextFormattedCode(counterKey, prefix = '', padLength = 5) {
  const seq = await nextSequenceValue(counterKey);
  return `${prefix}${String(seq).padStart(padLength, '0')}`;
}

module.exports = {
  SequenceCounter,
  nextSequenceValue,
  nextFormattedCode,
};

