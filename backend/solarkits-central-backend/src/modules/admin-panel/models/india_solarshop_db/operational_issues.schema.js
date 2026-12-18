const mongoose = require('mongoose');
const { india_solarshop_db: db } = require('../../config/databases');

const schema = new mongoose.Schema({
  issue_key:          { type: String, required: true, unique: true, trim: true },
  category:           { type: String, default: 'General' },
  severity:           { type: String, enum: ['Critical', 'High', 'Medium', 'Low'], default: 'Medium' },
  status:             { type: String, enum: ['open', 'under_review', 'verified', 'closed'], default: 'open' },
  assigned_to:        { type: String, default: '' },
  due_date:           { type: Date, default: null },
  resolution_remarks: { type: String, default: '' },
  updated_by:         { type: String, default: 'Admin' },
  updated_at:         { type: Date, default: Date.now }
}, { collection: 'operational_issues', timestamps: false });

module.exports = db.model('operational_issues', schema);
