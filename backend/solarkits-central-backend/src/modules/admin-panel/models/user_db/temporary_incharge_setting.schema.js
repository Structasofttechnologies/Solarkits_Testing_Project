const mongoose = require('mongoose');
const { user_db } = require('../../config/databases');

const temporaryInchargeSettingSchema = new mongoose.Schema(
  {
    employee_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', required: true, index: true },
    incharge_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', required: true, index: true },
    department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_departments', default: null },
    scope_label: { type: String, trim: true, default: 'All Assigned Modules' },
    start_date: { type: Date, required: true, index: true },
    end_date: { type: Date, required: true, index: true },
    reason: { type: String, trim: true, default: '' },
    is_active: { type: Boolean, default: true, index: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, ref: 'cms_users', default: null },
    deleted_at: { type: Date, default: null, index: true },
  },
  {
    collection: 'temporary_incharge_settings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

temporaryInchargeSettingSchema.index({ employee_id: 1, is_active: 1, start_date: 1, end_date: 1 });

temporaryInchargeSettingSchema.virtual('id').get(function () {
  return this._id;
});

module.exports = user_db.model('temporary_incharge_settings', temporaryInchargeSettingSchema);

