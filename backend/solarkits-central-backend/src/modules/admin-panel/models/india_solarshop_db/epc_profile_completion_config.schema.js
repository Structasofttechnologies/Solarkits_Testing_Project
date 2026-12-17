const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  step_key: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  step_number: {
    type: Number,
    required: true,
    min: 1,
    max: 100
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    default: '',
    trim: true
  },
  data_source: {
    type: String,
    default: '',
    trim: true
  },
  is_custom_question: {
    type: Boolean,
    default: false
  },
  question_type: {
    type: String,
    enum: ['system_step', 'text', 'textarea', 'number', 'yes_no', 'single_select', 'multi_select', 'date', 'file_upload', 'location'],
    default: 'system_step'
  },
  field_category: {
    type: String,
    enum: ['company', 'contact', 'business', 'location', 'documents', 'preferences'],
    default: 'business'
  },
  options: [{
    type: String,
    trim: true
  }],
  is_required: {
    type: Boolean,
    default: true
  },
  is_active: {
    type: Boolean,
    default: true
  },
  visibility: {
    type: String,
    enum: ['show', 'hide'],
    default: 'show'
  },
  editable_by: {
    type: String,
    enum: ['epc', 'admin_only'],
    default: 'epc'
  },
  verification_required: {
    type: Boolean,
    default: false
  },
  completion_weight: {
    type: Number,
    default: 1,
    min: 0,
    max: 100
  },
  validation: {
    min_length: { type: Number, default: null },
    max_length: { type: Number, default: null },
    pattern: { type: String, default: '' }
  },
  updated_at: {
    type: Date,
    default: Date.now
  }
}, {
  collection: 'epc_profile_completion_config',
  timestamps: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

schema.index({ step_number: 1 });
schema.virtual('id').get(function () { return this._id; });

module.exports = db.model('epc_profile_completion_config', schema);
