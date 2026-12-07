const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    unique: true,
    index: true,
  },
  source: {
    type: String,
    default: 'solar_store_footer',
  },
  is_active: {
    type: Boolean,
    default: true,
  },
  subscribed_at: {
    type: Date,
    default: Date.now,
  },
}, {
  collection: 'newsletter_subscribers',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

module.exports = db.model('newsletter_subscribers', schema);
