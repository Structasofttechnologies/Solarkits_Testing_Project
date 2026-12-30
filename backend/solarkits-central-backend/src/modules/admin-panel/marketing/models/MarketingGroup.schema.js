const mongoose = require('mongoose');
const { USER_DB: db } = require('../../config/databases');

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    display_title: { type: String, trim: true, default: '', maxlength: 200 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    group_type: { type: String, enum: ['kit', 'custom'], default: 'custom', index: true },
    kit_capacity_kw: { type: Number, default: null, index: true },
    scope: { type: String, enum: ['all', 'epc', 'lead'], default: 'all', index: true },
    description: { type: String, trim: true, default: '' },
    field_definitions: [
      {
        _id: false,
        key: { type: String, required: true, trim: true },
        label: { type: String, required: true, trim: true },
        role: { type: String, default: 'custom' },
        sample_value: { type: String, default: '' },
        fill_rate: { type: Number, default: 0 }
      }
    ],
    source_file_name: { type: String, trim: true, default: '' },
    last_uploaded_at: { type: Date, default: null },
    is_active: { type: Boolean, default: true, index: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
    deleted_at: { type: Date, default: null, index: true }
  },
  {
    collection: 'marketing_groups',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

schema.virtual('id').get(function () {
  return this._id;
});

module.exports = db.model('marketing_groups', schema);
