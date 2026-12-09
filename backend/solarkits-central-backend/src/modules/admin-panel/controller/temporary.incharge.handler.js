const mongoose = require('mongoose');
const TemporaryInchargeSetting = require('../models/user_db/temporary_incharge_setting.schema');
const { CmsUser, CmsDepartment } = require('../models/user_db');

exports.list_staff_options = async (req, res) => {
  try {
    const [users, departments] = await Promise.all([
      CmsUser.find({ deleted_at: null })
        .select('_id name email phone role_id department_id')
        .populate('role_id', 'role_name')
        .populate('department_id', 'department_name name')
        .sort({ name: 1 })
        .lean(),
      CmsDepartment.find({ deleted_at: null })
        .select('_id department_name name')
        .sort({ department_name: 1, name: 1 })
        .lean(),
    ]);

    return res.json({
      status: 'success',
      data: {
        users: users.map((u) => ({
          _id: u._id,
          name: u.name || u.email,
          email: u.email,
          phone: u.phone || '',
          role_name: u.role_id?.role_name || '',
          department_id: u.department_id?._id || u.department_id || null,
          department_name: u.department_id?.department_name || u.department_id?.name || '',
        })),
        departments: departments.map((d) => ({
          _id: d._id,
          name: d.department_name || d.name || 'Department',
        })),
      },
    });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message || 'Failed to load staff options' });
  }
};

exports.list_settings = async (req, res) => {
  try {
    const { active_only, search } = req.query;
    const filter = { deleted_at: null };
    if (active_only === 'true') filter.is_active = true;

    const items = await TemporaryInchargeSetting.find(filter)
      .populate('employee_id', 'name email phone')
      .populate('incharge_user_id', 'name email phone')
      .populate('department_id', 'department_name name')
      .sort({ created_at: -1 })
      .lean();

    const q = String(search || '').trim().toLowerCase();
    const filtered = q
      ? items.filter((it) => {
          const emp = `${it.employee_id?.name || ''} ${it.employee_id?.email || ''}`.toLowerCase();
          const inc = `${it.incharge_user_id?.name || ''} ${it.incharge_user_id?.email || ''}`.toLowerCase();
          const dept = `${it.department_id?.department_name || it.department_id?.name || ''}`.toLowerCase();
          const scope = `${it.scope_label || ''} ${it.reason || ''}`.toLowerCase();
          return emp.includes(q) || inc.includes(q) || dept.includes(q) || scope.includes(q);
        })
      : items;

    return res.json({ status: 'success', data: filtered });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message || 'Failed to load temporary in-charge settings' });
  }
};

exports.create_setting = async (req, res) => {
  try {
    const { employee_id, incharge_user_id, department_id, scope_label, start_date, end_date, reason, is_active = true } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(employee_id) || !mongoose.Types.ObjectId.isValid(incharge_user_id)) {
      return res.status(400).json({ status: 'error', message: 'Valid employee and temporary in-charge are required.' });
    }
    if (String(employee_id) === String(incharge_user_id)) {
      return res.status(400).json({ status: 'error', message: 'Employee and temporary in-charge cannot be the same person.' });
    }
    const startDt = new Date(start_date);
    const endDt = new Date(end_date);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt < startDt) {
      return res.status(400).json({ status: 'error', message: 'Valid start_date and end_date (end >= start) are required.' });
    }

    const doc = await TemporaryInchargeSetting.create({
      employee_id,
      incharge_user_id,
      department_id: mongoose.Types.ObjectId.isValid(department_id) ? department_id : null,
      scope_label: String(scope_label || 'All Assigned Modules').trim(),
      start_date: startDt,
      end_date: endDt,
      reason: String(reason || '').trim(),
      is_active: Boolean(is_active),
      created_by: req.user?.id || req.user?._id || null,
    });

    const populated = await TemporaryInchargeSetting.findById(doc._id)
      .populate('employee_id', 'name email phone')
      .populate('incharge_user_id', 'name email phone')
      .populate('department_id', 'department_name name')
      .lean();

    return res.status(201).json({ status: 'success', data: populated, message: 'Temporary in-charge assigned successfully.' });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message || 'Failed to create temporary in-charge setting' });
  }
};

exports.update_setting = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid setting ID' });
    }

    const { employee_id, incharge_user_id, department_id, scope_label, start_date, end_date, reason, is_active } = req.body || {};
    if (employee_id && incharge_user_id && String(employee_id) === String(incharge_user_id)) {
      return res.status(400).json({ status: 'error', message: 'Employee and temporary in-charge cannot be the same person.' });
    }

    const updateFields = {
      updated_by: req.user?.id || req.user?._id || null,
    };
    if (mongoose.Types.ObjectId.isValid(employee_id)) updateFields.employee_id = employee_id;
    if (mongoose.Types.ObjectId.isValid(incharge_user_id)) updateFields.incharge_user_id = incharge_user_id;
    if (department_id !== undefined) {
      updateFields.department_id = mongoose.Types.ObjectId.isValid(department_id) ? department_id : null;
    }
    if (scope_label !== undefined) updateFields.scope_label = String(scope_label).trim();
    if (start_date) updateFields.start_date = new Date(start_date);
    if (end_date) updateFields.end_date = new Date(end_date);
    if (updateFields.start_date && updateFields.end_date && updateFields.end_date < updateFields.start_date) {
      return res.status(400).json({ status: 'error', message: 'End date must be on or after start date.' });
    }
    if (reason !== undefined) updateFields.reason = String(reason).trim();
    if (is_active !== undefined) updateFields.is_active = Boolean(is_active);

    const updated = await TemporaryInchargeSetting.findOneAndUpdate(
      { _id: id, deleted_at: null },
      { $set: updateFields },
      { new: true }
    )
      .populate('employee_id', 'name email phone')
      .populate('incharge_user_id', 'name email phone')
      .populate('department_id', 'department_name name')
      .lean();

    if (!updated) {
      return res.status(404).json({ status: 'error', message: 'Setting not found' });
    }

    return res.json({ status: 'success', data: updated, message: 'Temporary in-charge updated successfully.' });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message || 'Failed to update setting' });
  }
};

exports.delete_setting = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Invalid setting ID' });
    }
    const deleted = await TemporaryInchargeSetting.findOneAndUpdate(
      { _id: id, deleted_at: null },
      { $set: { deleted_at: new Date(), is_active: false, updated_by: req.user?.id || req.user?._id || null } },
      { new: true }
    ).lean();

    if (!deleted) {
      return res.status(404).json({ status: 'error', message: 'Setting not found' });
    }
    return res.json({ status: 'success', message: 'Temporary in-charge removed successfully.' });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message || 'Failed to delete setting' });
  }
};

