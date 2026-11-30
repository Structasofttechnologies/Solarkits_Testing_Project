const { listAllGroups, createOrGetGroup } = require('../services/groupCatalog.service');

exports.getGroups = async (req, res) => {
  try {
    const scope = String(req.query.scope || 'all').trim();
    const groups = await listAllGroups({ scope });
    return res.json({ success: true, data: groups });
  } catch (err) {
    console.error('[GroupCatalog] getGroups error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createGroup = async (req, res) => {
  try {
    const { name, kit_capacity_kw = null, description = '', scope = 'all' } = req.body || {};
    const { group, created } = await createOrGetGroup({
      name,
      kit_capacity_kw,
      description,
      scope,
      created_by: req.user?._id || req.user?.id || null
    });
    return res.status(created ? 201 : 200).json({
      success: true,
      created,
      message: created ? `Group "${group.name}" created.` : `Using existing group "${group.name}".`,
      data: group
    });
  } catch (err) {
    console.error('[GroupCatalog] createGroup error:', err);
    return res.status(400).json({ success: false, message: err.message });
  }
};
