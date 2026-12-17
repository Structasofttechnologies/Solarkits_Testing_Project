const mongoose = require('mongoose');
const {
  LeadMarketingSegment,
  LeadMarketingSubgroup,
  LeadMarketingLead,
  LeadImportHistory,
  LeadImportMapping,
  LeadActivity,
  LeadEmailTemplate,
  LeadCampaign,
  LeadCampaignRecipient,
  LeadCampaignEmailEvent,
  LeadConversion,
  LeadMarketingSettings,
  LeadMarketingAuditLog
} = require('../models/LeadMarketingMaster.schema');
const { ensureLeadMarketingMasterData, slugify } = require('../services/leadMarketingSeed.service');
const { buildMasterLookups } = require('../services/leadGeoResolver.service');
const MarketingSender = require('../../marketing/models/MarketingSender.schema');
const emailService = require('../../marketing/services/email.service');

// Helper: Generate sequential unique Lead ID (MKTL-YYYY-NNNNN)
async function generateNextLeadId() {
  const year = new Date().getFullYear();
  const prefix = `MKTL-${year}-`;
  const last = await LeadMarketingLead.findOne({ lead_id: { $regex: `^${prefix}` } })
    .sort({ lead_id: -1 })
    .select('lead_id')
    .lean();
  let nextNum = 1;
  if (last?.lead_id) {
    const parts = last.lead_id.split('-');
    const parsed = parseInt(parts[2], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `${prefix}${String(nextNum).padStart(5, '0')}`;
}

// Helper: Generate sequential unique Campaign ID (LCMP-YYYY-NNNN)
async function generateNextCampaignId() {
  const year = new Date().getFullYear();
  const prefix = `LCMP-${year}-`;
  const last = await LeadCampaign.findOne({ campaign_id: { $regex: `^${prefix}` } })
    .sort({ campaign_id: -1 })
    .select('campaign_id')
    .lean();
  let nextNum = 1;
  if (last?.campaign_id) {
    const parts = last.campaign_id.split('-');
    const parsed = parseInt(parts[2], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

function buildDateFilter(range, startDate, endDate, field = 'created_at') {
  const now = new Date();
  let from = null;
  let to = null;

  if (range === 'today') {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === '7d') {
    from = new Date(now.getTime() - 7 * 86400000);
  } else if (range === '30d') {
    from = new Date(now.getTime() - 30 * 86400000);
  } else if (range === 'current_month') {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (range === 'previous_month') {
    from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  } else if (range === 'financial_year') {
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    from = new Date(fyYear, 3, 1);
  } else if (range === 'custom') {
    if (startDate) from = new Date(startDate);
    if (endDate) {
      to = new Date(endDate);
      to.setHours(23, 59, 59, 999);
    }
  }

  if (!from && !to) return {};
  const cond = {};
  if (from) cond.$gte = from;
  if (to) cond.$lte = to;
  return { [field]: cond };
}

function buildLeadQuery(q = {}) {
  const filter = {};
  if (q.primary_segment && q.primary_segment !== 'all') {
    filter.primary_segment = q.primary_segment;
  }
  if (q.subgroup_id) {
    filter.subgroup_ids = new mongoose.Types.ObjectId(q.subgroup_id);
  }
  if (q.country) filter.country = new RegExp(`^${q.country}$`, 'i');
  if (q.state) filter.state = new RegExp(`^${q.state}$`, 'i');
  if (q.district) filter.district = new RegExp(`^${q.district}$`, 'i');
  if (q.cluster) filter.cluster = new RegExp(`^${q.cluster}$`, 'i');
  if (q.lead_status) filter.lead_status = q.lead_status;
  if (q.assigned_bde_id) filter.assigned_bde_id = q.assigned_bde_id;
  if (q.is_active === 'true') filter.is_active = true;
  if (q.is_active === 'false') filter.is_active = false;
  if (q.is_unsubscribed === 'true') filter.is_unsubscribed = true;
  if (q.search) {
    const rx = new RegExp(String(q.search).trim(), 'i');
    filter.$or = [
      { lead_id: rx },
      { company_name: rx },
      { contact_person: rx },
      { email: rx },
      { mobile: rx },
      { gst_number: rx }
    ];
  }
  Object.assign(filter, buildDateFilter(q.date_range, q.start_date, q.end_date));
  return filter;
}

// ─── 1. Overview Dashboard ───
exports.getOverviewDashboard = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const [
      totalLeads,
      activeLeads,
      unsubscribedLeads,
      segmentCounts,
      totalSubgroups,
      totalCampaigns,
      completedCampaigns,
      recipientStats,
      conversionStats,
      recentImports,
      recentCampaigns
    ] = await Promise.all([
      LeadMarketingLead.countDocuments(),
      LeadMarketingLead.countDocuments({ is_active: true }),
      LeadMarketingLead.countDocuments({ is_unsubscribed: true }),
      LeadMarketingLead.aggregate([{ $group: { _id: '$primary_segment', count: { $sum: 1 } } }]),
      LeadMarketingSubgroup.countDocuments({ is_active: true }),
      LeadCampaign.countDocuments(),
      LeadCampaign.countDocuments({ status: 'completed' }),
      LeadCampaignRecipient.aggregate([
        {
          $group: {
            _id: null,
            sent: { $sum: { $cond: [{ $ne: ['$status', 'queued'] }, 1, 0] } },
            delivered: { $sum: { $cond: ['$delivered', 1, 0] } },
            opened: { $sum: { $cond: ['$opened', 1, 0] } },
            clicked: { $sum: { $cond: ['$clicked', 1, 0] } },
            inquiries: { $sum: { $cond: ['$inquiry_generated', 1, 0] } },
            quotations: { $sum: { $cond: ['$quotation_generated', 1, 0] } }
          }
        }
      ]),
      LeadConversion.aggregate([
        {
          $group: {
            _id: '$primary_segment',
            count: { $sum: 1 },
            uniqueLeads: { $addToSet: '$lead_id' },
            revenue: { $sum: '$order_value' },
            kw: { $sum: '$order_capacity_kw' }
          }
        }
      ]),
      LeadImportHistory.find().sort({ created_at: -1 }).limit(5).lean(),
      LeadCampaign.find().sort({ created_at: -1 }).limit(5).lean()
    ]);

    const segMap = { franchisee: 0, epc_signup: 0, epc_sales: 0 };
    segmentCounts.forEach((s) => {
      if (s._id) segMap[s._id] = s.count;
    });

    const convMap = { franchisee: 0, epc_signup: 0, epc_sales: 0 };
    let totalRevenue = 0;
    let totalKw = 0;
    let totalOrders = 0;
    const uniqueConvLeadSet = new Set();
    conversionStats.forEach((c) => {
      if (c._id) convMap[c._id] = c.uniqueLeads?.length || 0;
      (c.uniqueLeads || []).forEach((id) => uniqueConvLeadSet.add(id));
      totalRevenue += c.revenue || 0;
      totalKw += c.kw || 0;
      totalOrders += c.count || 0;
    });

    const rStats = recipientStats[0] || { sent: 0, delivered: 0, opened: 0, clicked: 0, inquiries: 0, quotations: 0 };

    res.json({
      success: true,
      data: {
        total_leads: totalLeads,
        active_leads: activeLeads,
        unsubscribed_leads: unsubscribedLeads,
        segment_counts: segMap,
        total_subgroups: totalSubgroups,
        total_campaigns: totalCampaigns,
        completed_campaigns: completedCampaigns,
        email_stats: rStats,
        conversions_by_segment: convMap,
        unique_converted_leads: uniqueConvLeadSet.size,
        total_orders: totalOrders,
        total_sales_value: totalRevenue,
        total_converted_kw: totalKw,
        conversion_ratio: totalLeads > 0 ? Number(((uniqueConvLeadSet.size / totalLeads) * 100).toFixed(2)) : 0,
        recent_imports: recentImports,
        recent_campaigns: recentCampaigns
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 2. Segment Dashboard (Franchisee / EPC Signup / EPC Sales) ───
exports.getSegmentDashboard = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const { segmentKey } = req.params;
    const filter = buildLeadQuery({ ...req.query, primary_segment: segmentKey });

    const [leads, subgroups, conversions] = await Promise.all([
      LeadMarketingLead.find(filter).populate('subgroup_ids', 'name slug').sort({ created_at: -1 }).lean(),
      LeadMarketingSubgroup.find({ segment_key: segmentKey, is_active: true }).lean(),
      LeadConversion.find({ primary_segment: segmentKey }).lean()
    ]);

    const subCountMap = {};
    subgroups.forEach((sg) => {
      subCountMap[sg.name] = 0;
    });
    leads.forEach((l) => {
      (l.subgroup_ids || []).forEach((sg) => {
        if (sg?.name) subCountMap[sg.name] = (subCountMap[sg.name] || 0) + 1;
      });
    });

    const statusCounts = {};
    leads.forEach((l) => {
      statusCounts[l.lead_status || 'New'] = (statusCounts[l.lead_status || 'New'] || 0) + 1;
    });

    let kpis = {};
    if (segmentKey === 'franchisee') {
      const districts = new Set(leads.map((l) => l.district).filter(Boolean));
      kpis = {
        total_inquiries: leads.length,
        new_leads: subCountMap['New Franchise Leads'] || statusCounts['New'] || 0,
        interested: subCountMap['Interested Franchise Leads'] || statusCounts['Interested'] || 0,
        meetings_scheduled: subCountMap['Franchise Meeting Leads'] || statusCounts['Meeting Scheduled'] || 0,
        proposals_shared: subCountMap['Proposal Shared'] || statusCounts['Proposal Shared'] || 0,
        payment_pending: subCountMap['Payment Pending'] || 0,
        agreements_completed: leads.filter((l) => l.milestone_status === 'Agreement Completed').length,
        converted_franchisees: conversions.length || subCountMap['Franchise Converted'] || 0,
        districts_covered: districts.size
      };
    } else if (segmentKey === 'epc_signup') {
      kpis = {
        total_leads: leads.length,
        new_leads: subCountMap['New EPC Leads'] || statusCounts['New'] || 0,
        interested: subCountMap['Interested EPC Leads'] || statusCounts['Interested'] || 0,
        signup_initiated: leads.filter((l) => l.milestone_status === 'Signup Initiated').length,
        registration_pending: subCountMap['Registration Pending'] || 0,
        gst_kyc_pending: subCountMap['GST/KYC Verification Pending'] || 0,
        registered_epcs: conversions.length || subCountMap['Registered EPC'] || 0,
        inactive_epcs: subCountMap['Inactive EPC'] || leads.filter((l) => !l.is_active).length,
        reactivated_epcs: subCountMap['Reactivation Leads'] || 0
      };
    } else {
      const totalKw = conversions.reduce((acc, c) => acc + (c.order_capacity_kw || 0), 0);
      const totalRev = conversions.reduce((acc, c) => acc + (c.order_value || 0), 0);
      kpis = {
        total_sales_leads: leads.length,
        trial_kit_inquiries: subCountMap['Trial Kit Leads'] || 0,
        trial_kit_orders: conversions.filter((c) => c.order_category === 'Trial Kit').length || subCountMap['Trial Kit Ordered'] || 0,
        loose_qty_inquiries: subCountMap['Loose Quantity Leads'] || 0,
        bulk_po_inquiries: subCountMap['Bulk PO Leads'] || 0,
        govt_tender_leads: subCountMap['Government Tender EPC'] || 0,
        quotations_generated: statusCounts['Quotation Shared'] || 0,
        commercial_orders_confirmed: conversions.length,
        repeat_buyers: conversions.filter((c) => c.order_category === 'Repeat Order').length || subCountMap['Repeat Buyers'] || 0,
        total_converted_kw: totalKw,
        total_revenue: totalRev
      };
    }

    res.json({
      success: true,
      data: {
        segment_key: segmentKey,
        kpis,
        subgroups,
        subgroup_distribution: subCountMap,
        leads: leads.slice(0, 200)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 3. Central Lead Database CRUD ───
exports.listLeads = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const filter = buildLeadQuery(req.query);
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const [leads, total] = await Promise.all([
      LeadMarketingLead.find(filter)
        .populate('subgroup_ids', 'name slug segment_key')
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      LeadMarketingLead.countDocuments(filter)
    ]);

    res.json({ success: true, data: leads, total, page, limit });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.createLead = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const body = req.body || {};
    if (!body.company_name || !body.primary_segment) {
      return res.status(400).json({ success: false, message: 'Company Name and Primary Segment are mandatory.' });
    }

    // Duplicate check (email / mobile / gst)
    const dupOr = [];
    if (body.email) dupOr.push({ email: String(body.email).trim().toLowerCase() });
    if (body.mobile) dupOr.push({ mobile: String(body.mobile).trim() });
    if (body.gst_number) dupOr.push({ gst_number: String(body.gst_number).trim().toUpperCase() });

    if (dupOr.length > 0) {
      const existing = await LeadMarketingLead.findOne({ $or: dupOr });
      if (existing) {
        return res.status(409).json({
          success: false,
          message: `Duplicate lead detected (${existing.lead_id} - ${existing.company_name})`,
          existing_lead: existing
        });
      }
    }

    const lead_id = await generateNextLeadId();
    const lead = await LeadMarketingLead.create({
      ...body,
      lead_id,
      email: body.email ? String(body.email).trim().toLowerCase() : '',
      gst_number: body.gst_number ? String(body.gst_number).trim().toUpperCase() : '',
      source_history: [{ source: body.lead_source || 'Manual Entry', segment: body.primary_segment }]
    });

    await LeadActivity.create({
      lead_ref: lead._id,
      lead_id: lead.lead_id,
      activity_type: 'note',
      title: 'Lead Created',
      description: `Lead added to ${body.primary_segment} segment.`,
      performed_by: req.user?.name || 'Admin'
    });

    res.status(201).json({ success: true, data: lead });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.updateLead = async (req, res) => {
  try {
    const { id } = req.params;
    const prev = await LeadMarketingLead.findById(id);
    if (!prev) return res.status(404).json({ success: false, message: 'Lead not found' });

    const updates = { ...req.body };
    delete updates.lead_id; // Lead ID is immutable
    if (updates.email) updates.email = String(updates.email).trim().toLowerCase();
    if (updates.gst_number) updates.gst_number = String(updates.gst_number).trim().toUpperCase();

    const updated = await LeadMarketingLead.findByIdAndUpdate(id, { $set: updates }, { new: true })
      .populate('subgroup_ids', 'name slug');

    if (updates.lead_status && updates.lead_status !== prev.lead_status) {
      await LeadActivity.create({
        lead_ref: prev._id,
        lead_id: prev.lead_id,
        activity_type: 'status_change',
        title: `Status changed to ${updates.lead_status}`,
        old_status: prev.lead_status,
        new_status: updates.lead_status,
        performed_by: req.user?.name || 'Admin'
      });
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.bulkUpdateLeads = async (req, res) => {
  try {
    const { lead_ids = [], updates = {} } = req.body;
    if (!Array.isArray(lead_ids) || lead_ids.length === 0) {
      return res.status(400).json({ success: false, message: 'No leads selected.' });
    }
    const allowed = {};
    if (updates.primary_segment) allowed.primary_segment = updates.primary_segment;
    if (Array.isArray(updates.subgroup_ids)) allowed.subgroup_ids = updates.subgroup_ids;
    if (updates.lead_status) allowed.lead_status = updates.lead_status;
    if (updates.assigned_bde_id !== undefined) {
      allowed.assigned_bde_id = updates.assigned_bde_id;
      allowed.assigned_bde_name = updates.assigned_bde_name || '';
    }
    if (typeof updates.is_active === 'boolean') allowed.is_active = updates.is_active;

    const result = await LeadMarketingLead.updateMany({ _id: { $in: lead_ids } }, { $set: allowed });
    await LeadMarketingAuditLog.create({
      action: 'BULK_UPDATE_LEADS',
      entity_type: 'lm_leads',
      details: { count: lead_ids.length, updates: allowed },
      performed_by: req.user?.name || 'Admin'
    });
    res.json({ success: true, modified: result.modifiedCount });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getLeadDetail = async (req, res) => {
  try {
    const { id } = req.params;
    const lead = await LeadMarketingLead.findById(id).populate('subgroup_ids', 'name slug segment_key').lean();
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const [activities, campaigns, conversions] = await Promise.all([
      LeadActivity.find({ lead_ref: id }).sort({ created_at: -1 }).lean(),
      LeadCampaignRecipient.find({ lead_ref: id })
        .populate('campaign_ref', 'campaign_id campaign_name email_subject sent_at status')
        .sort({ created_at: -1 })
        .lean(),
      LeadConversion.find({ lead_ref: id }).sort({ converted_at: -1 }).lean()
    ]);

    res.json({ success: true, data: { lead, activities, campaigns, conversions } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.addLeadActivity = async (req, res) => {
  try {
    const { id } = req.params;
    const lead = await LeadMarketingLead.findById(id);
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const act = await LeadActivity.create({
      lead_ref: lead._id,
      lead_id: lead.lead_id,
      activity_type: req.body.activity_type || 'call',
      title: req.body.title || 'BDE Follow-up',
      description: req.body.description || '',
      next_followup_date: req.body.next_followup_date || null,
      performed_by: req.user?.name || req.body.performed_by || 'BDE'
    });

    lead.last_followup_at = new Date();
    if (req.body.new_status) lead.lead_status = req.body.new_status;
    await lead.save();

    res.status(201).json({ success: true, data: act });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ─── 4. Dynamic Excel/CSV Upload & Mapping Templates ───
exports.getMappingTemplates = async (req, res) => {
  try {
    const templates = await LeadImportMapping.find().sort({ created_at: -1 }).lean();
    res.json({ success: true, data: templates });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.saveMappingTemplate = async (req, res) => {
  try {
    const { template_name, primary_segment, column_map } = req.body;
    if (!template_name || !column_map) {
      return res.status(400).json({ success: false, message: 'Template name and column map are required.' });
    }
    const tpl = await LeadImportMapping.create({
      template_name,
      primary_segment: primary_segment || '',
      column_map,
      created_by: req.user?.name || 'Admin'
    });
    res.status(201).json({ success: true, data: tpl });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.importLeadsBatch = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const {
      file_name = 'upload.xlsx',
      sheet_name = 'Sheet1',
      primary_segment,
      subgroup_ids = [],
      import_rule = 'update_existing',
      rows = []
    } = req.body;

    if (!primary_segment || !Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Primary segment and mapped rows are required.' });
    }

    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let errors = [];

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const geoLookups = await buildMasterLookups();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const resolvedGeo = geoLookups.resolve({
        country: r.country || 'India',
        state: r.state,
        district: r.district,
        cluster: r.cluster
      });
      const company = String(r.company_name || '').trim();
      if (!company) {
        errors.push({ row: i + 1, reason: 'Missing mandatory Company Name' });
        continue;
      }
      const email = r.email ? String(r.email).trim().toLowerCase() : '';
      if (email && !emailRegex.test(email)) {
        errors.push({ row: i + 1, reason: `Invalid email: ${email}` });
        continue;
      }
      const mobile = r.mobile ? String(r.mobile).trim() : '';
      const gst = r.gst_number ? String(r.gst_number).trim().toUpperCase() : '';

      // Duplicate detection by email, mobile, or GST
      const dupConditions = [];
      if (email) dupConditions.push({ email });
      if (mobile) dupConditions.push({ mobile });
      if (gst) dupConditions.push({ gst_number: gst });

      let existing = dupConditions.length > 0 ? await LeadMarketingLead.findOne({ $or: dupConditions }) : null;

      if (existing) {
        const matchedBy = email && existing.email === email ? 'email' : mobile && existing.mobile === mobile ? 'mobile' : 'gst_number';
        if (import_rule === 'skip_duplicates') {
          skipped++;
          continue;
        }
        // Update existing & preserve source + merge history
        const mergedSubgroups = Array.from(
          new Set([...(existing.subgroup_ids || []).map((id) => String(id)), ...subgroup_ids.map((id) => String(id))])
        ).map((id) => new mongoose.Types.ObjectId(id));

        existing.merge_history.push({
          matched_by: matchedBy,
          action: 'updated',
          previous_snapshot: { company_name: existing.company_name, state: existing.state, district: existing.district },
          merged_by: req.user?.name || 'Admin'
        });
        existing.source_history.push({
          source: r.lead_source || 'Excel/CSV Upload',
          file_name,
          sheet_name,
          segment: primary_segment
        });
        existing.subgroup_ids = mergedSubgroups;
        if (r.contact_person) existing.contact_person = r.contact_person;
        if (resolvedGeo.state_name) existing.state = resolvedGeo.state_name;
        if (resolvedGeo.district_name) existing.district = resolvedGeo.district_name;
        if (resolvedGeo.cluster_name) existing.cluster = resolvedGeo.cluster_name;
        if (r.remarks) existing.remarks = r.remarks;
        if (r.custom_fields && typeof r.custom_fields === 'object') {
          existing.custom_fields = { ...(existing.custom_fields || {}), ...r.custom_fields };
        }
        await existing.save();
        updated++;
      } else {
        const lead_id = await generateNextLeadId();
        await LeadMarketingLead.create({
          lead_id,
          company_name: company,
          contact_person: r.contact_person || '',
          email,
          country_code: r.country_code || '+91',
          mobile,
          country: resolvedGeo.country_name || r.country || 'India',
          state: resolvedGeo.state_name || '',
          district: resolvedGeo.district_name || '',
          cluster: resolvedGeo.cluster_name || '',
          primary_segment,
          subgroup_ids,
          lead_source: r.lead_source || 'Excel/CSV Upload',
          gst_number: gst,
          assigned_bde_name: r.assigned_bde_name || '',
          lead_status: r.lead_status || 'New',
          remarks: r.remarks || '',
          custom_fields: r.custom_fields || {},
          source_history: [{ source: r.lead_source || 'Excel/CSV Upload', file_name, sheet_name, segment: primary_segment }]
        });
        inserted++;
      }
    }

    const history = await LeadImportHistory.create({
      file_name,
      sheet_name,
      primary_segment,
      subgroup_ids,
      import_rule,
      total_rows: rows.length,
      inserted_count: inserted,
      updated_count: updated,
      skipped_count: skipped,
      error_count: errors.length,
      errors_sample: errors.slice(0, 25),
      uploaded_by: req.user?.name || 'Admin'
    });

    res.json({ success: true, data: history });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getImportHistory = async (req, res) => {
  try {
    const list = await LeadImportHistory.find().sort({ created_at: -1 }).limit(50).lean();
    res.json({ success: true, data: list });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 5. Geographical Lead Map & State/District/Cluster Intelligence ───
exports.getGeoMapAnalytics = async (req, res) => {
  try {
    const filter = buildLeadQuery(req.query);
    const [countryAgg, stateAgg, districtAgg, clusterAgg] = await Promise.all([
      LeadMarketingLead.aggregate([
        { $match: filter },
        {
          $group: {
            _id: { $ifNull: ['$country', 'India'] },
            total_leads: { $sum: 1 },
            franchisee: { $sum: { $cond: [{ $eq: ['$primary_segment', 'franchisee'] }, 1, 0] } },
            epc_signup: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_signup'] }, 1, 0] } },
            epc_sales: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_sales'] }, 1, 0] } }
          }
        },
        { $sort: { total_leads: -1 } }
      ]),
      LeadMarketingLead.aggregate([
        { $match: { ...filter, state: { $ne: '' } } },
        {
          $group: {
            _id: '$state',
            total_leads: { $sum: 1 },
            active_leads: { $sum: { $cond: ['$is_active', 1, 0] } },
            inactive_leads: { $sum: { $cond: ['$is_active', 0, 1] } },
            franchisee: { $sum: { $cond: [{ $eq: ['$primary_segment', 'franchisee'] }, 1, 0] } },
            epc_signup: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_signup'] }, 1, 0] } },
            epc_sales: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_sales'] }, 1, 0] } },
            converted: { $sum: { $cond: [{ $eq: ['$lead_status', 'Converted'] }, 1, 0] } }
          }
        },
        { $sort: { total_leads: -1 } }
      ]),
      LeadMarketingLead.aggregate([
        { $match: { ...filter, district: { $ne: '' } } },
        {
          $group: {
            _id: { state: '$state', district: '$district' },
            total_leads: { $sum: 1 },
            franchisee: { $sum: { $cond: [{ $eq: ['$primary_segment', 'franchisee'] }, 1, 0] } },
            epc_signup: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_signup'] }, 1, 0] } },
            epc_sales: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_sales'] }, 1, 0] } }
          }
        },
        { $sort: { total_leads: -1 } }
      ]),
      LeadMarketingLead.aggregate([
        { $match: { ...filter, cluster: { $ne: '' } } },
        {
          $group: {
            _id: '$cluster',
            total_leads: { $sum: 1 },
            franchisee: { $sum: { $cond: [{ $eq: ['$primary_segment', 'franchisee'] }, 1, 0] } },
            epc_signup: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_signup'] }, 1, 0] } },
            epc_sales: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_sales'] }, 1, 0] } }
          }
        },
        { $sort: { total_leads: -1 } }
      ])
    ]);

    res.json({
      success: true,
      data: {
        countries: countryAgg,
        states: stateAgg,
        districts: districtAgg.map((d) => ({ state: d._id.state, district: d._id.district, ...d })),
        clusters: clusterAgg
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 6. Email Templates & Campaigns ───
exports.listTemplates = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const list = await LeadEmailTemplate.find().sort({ created_at: -1 }).lean();
    res.json({ success: true, data: list });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.saveTemplate = async (req, res) => {
  try {
    const { _id, ...payload } = req.body;
    const tpl = _id
      ? await LeadEmailTemplate.findByIdAndUpdate(_id, { $set: payload }, { new: true })
      : await LeadEmailTemplate.create({ ...payload, created_by: req.user?.name || 'Admin' });
    res.json({ success: true, data: tpl });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.deleteTemplate = async (req, res) => {
  try {
    await LeadEmailTemplate.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

function buildCampaignRecipientFilter(body = {}) {
  const filter = {
    is_active: true,
    is_unsubscribed: false,
    email: { $nin: ['', null] }
  };
  if (Array.isArray(body.primary_segments) && body.primary_segments.length > 0) {
    filter.primary_segment = { $in: body.primary_segments };
  }
  if (Array.isArray(body.subgroup_ids) && body.subgroup_ids.length > 0) {
    filter.subgroup_ids = { $in: body.subgroup_ids.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  if (Array.isArray(body.countries) && body.countries.length > 0) filter.country = { $in: body.countries };
  if (Array.isArray(body.states) && body.states.length > 0) filter.state = { $in: body.states };
  if (Array.isArray(body.districts) && body.districts.length > 0) filter.district = { $in: body.districts };
  if (Array.isArray(body.clusters) && body.clusters.length > 0) filter.cluster = { $in: body.clusters };
  if (Array.isArray(body.lead_statuses) && body.lead_statuses.length > 0) filter.lead_status = { $in: body.lead_statuses };
  if (Array.isArray(body.assigned_bde_ids) && body.assigned_bde_ids.length > 0) filter.assigned_bde_id = { $in: body.assigned_bde_ids };
  if (Array.isArray(body.manual_lead_ids) && body.manual_lead_ids.length > 0) {
    filter._id = { $in: body.manual_lead_ids.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  return filter;
}

exports.previewCampaignAudience = async (req, res) => {
  try {
    const filter = buildCampaignRecipientFilter(req.body);
    const eligibleCount = await LeadMarketingLead.countDocuments(filter);
    const breakdown = await LeadMarketingLead.aggregate([
      { $match: filter },
      { $group: { _id: '$primary_segment', count: { $sum: 1 } } }
    ]);
    res.json({ success: true, eligible_count: eligibleCount, breakdown });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.listCampaigns = async (req, res) => {
  try {
    const campaigns = await LeadCampaign.find().sort({ created_at: -1 }).lean();
    const stats = await LeadCampaignRecipient.aggregate([
      {
        $group: {
          _id: '$campaign_ref',
          target_leads: { $sum: 1 },
          sent: { $sum: { $cond: [{ $ne: ['$status', 'queued'] }, 1, 0] } },
          delivered: { $sum: { $cond: ['$delivered', 1, 0] } },
          bounced: { $sum: { $cond: ['$bounced', 1, 0] } },
          opened: { $sum: { $cond: ['$opened', 1, 0] } },
          clicked: { $sum: { $cond: ['$clicked', 1, 0] } },
          converted: { $sum: { $cond: ['$converted', 1, 0] } }
        }
      }
    ]);
    const statsMap = {};
    stats.forEach((s) => {
      statsMap[String(s._id)] = s;
    });
    const enriched = campaigns.map((c) => ({ ...c, stats: statsMap[String(c._id)] || {} }));
    res.json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

function personalizeHtml(html, lead, campaign) {
  return String(html || '')
    .replace(/\{\{company_name\}\}/g, lead.company_name || '')
    .replace(/\{\{contact_person\}\}/g, lead.contact_person || lead.company_name || 'Partner')
    .replace(/\{\{lead_id\}\}/g, lead.lead_id || '')
    .replace(/\{\{state\}\}/g, lead.state || '')
    .replace(/\{\{district\}\}/g, lead.district || '')
    .replace(/\{\{cta_text\}\}/g, campaign.cta_text || 'Learn More')
    .replace(/\{\{landing_page\}\}/g, campaign.landing_page || 'https://solarkits.in')
    .replace(/\{\{unsubscribe_url\}\}/g, `#unsubscribe-${lead.lead_id}`);
}

exports.createAndSendCampaign = async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.campaign_name || !body.email_subject) {
      return res.status(400).json({ success: false, message: 'Campaign name and email subject are required.' });
    }
    const filter = buildCampaignRecipientFilter(body);
    const eligibleLeads = await LeadMarketingLead.find(filter).lean();

    const campaign_id = await generateNextCampaignId();
    const isImmediate = body.schedule_mode !== 'scheduled';

    const campaign = await LeadCampaign.create({
      ...body,
      campaign_id,
      eligible_count: eligibleLeads.length,
      status: isImmediate ? 'running' : 'scheduled',
      sent_at: isImmediate ? new Date() : null,
      campaign_owner: req.user?.name || body.campaign_owner || 'Marketing Admin'
    });

    if (eligibleLeads.length > 0) {
      const recipientDocs = eligibleLeads.map((l) => ({
        campaign_ref: campaign._id,
        campaign_id: campaign.campaign_id,
        lead_ref: l._id,
        lead_id: l.lead_id,
        primary_segment: l.primary_segment,
        email: l.email,
        country: l.country || 'India',
        state: l.state || '',
        district: l.district || '',
        cluster: l.cluster || '',
        status: isImmediate ? 'sent' : 'queued',
        sent_at: isImmediate ? new Date() : null
      }));
      await LeadCampaignRecipient.insertMany(recipientDocs, { ordered: false });

      // Update first_touch and last_touch on leads
      await LeadMarketingLead.updateMany(
        { _id: { $in: eligibleLeads.map((l) => l._id) }, first_touch_campaign_id: null },
        { $set: { first_touch_campaign_id: campaign._id } }
      );
      await LeadMarketingLead.updateMany(
        { _id: { $in: eligibleLeads.map((l) => l._id) } },
        { $set: { last_touch_campaign_id: campaign._id } }
      );
    }

    // Immediate live dispatch if sender configured
    if (isImmediate && eligibleLeads.length > 0) {
      const sender = body.sender_id
        ? await MarketingSender.findById(body.sender_id).lean()
        : await MarketingSender.findOne({ type: 'email', status: 'active' }).sort({ is_default: -1 }).lean();

      if (sender) {
        for (const l of eligibleLeads) {
          try {
            const html = personalizeHtml(body.email_html, l, campaign);
            const subj = personalizeHtml(body.email_subject, l, campaign);
            const result = await emailService.sendEmail({
              senderId: sender._id,
              to: l.email,
              subject: subj,
              htmlContent: html,
              sourceType: 'lead_campaign'
            });
            await LeadCampaignRecipient.updateOne(
              { campaign_ref: campaign._id, lead_ref: l._id },
              {
                $set: {
                  status: result?.success ? 'delivered' : 'bounced',
                  delivered: Boolean(result?.success),
                  bounced: !result?.success,
                  error_message: result?.error || ''
                }
              }
            );
          } catch (sendErr) {
            await LeadCampaignRecipient.updateOne(
              { campaign_ref: campaign._id, lead_ref: l._id },
              { $set: { status: 'failed', error_message: sendErr.message } }
            );
          }
        }
      }
      campaign.status = 'completed';
      await campaign.save();
    }

    res.status(201).json({ success: true, data: campaign });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getCampaignAnalytics = async (req, res) => {
  try {
    const { id } = req.params;
    const campaign = await LeadCampaign.findById(id).lean();
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });

    const recFilter = { campaign_ref: campaign._id };
    if (req.query.primary_segment) recFilter.primary_segment = req.query.primary_segment;
    if (req.query.country) recFilter.country = req.query.country;
    if (req.query.state) recFilter.state = req.query.state;
    if (req.query.district) recFilter.district = req.query.district;
    if (req.query.cluster) recFilter.cluster = req.query.cluster;

    const [recipients, geoStates, geoCountries, conversions] = await Promise.all([
      LeadCampaignRecipient.find(recFilter).lean(),
      LeadCampaignRecipient.aggregate([
        { $match: { ...recFilter, state: { $ne: '' } } },
        {
          $group: {
            _id: '$state',
            targeted: { $sum: 1 },
            delivered: { $sum: { $cond: ['$delivered', 1, 0] } },
            opens: { $sum: { $cond: ['$opened', 1, 0] } },
            clicks: { $sum: { $cond: ['$clicked', 1, 0] } },
            inquiries: { $sum: { $cond: ['$inquiry_generated', 1, 0] } },
            converted: { $sum: { $cond: ['$converted', 1, 0] } }
          }
        },
        { $sort: { targeted: -1 } }
      ]),
      LeadCampaignRecipient.aggregate([
        { $match: recFilter },
        {
          $group: {
            _id: { $ifNull: ['$country', 'India'] },
            targeted: { $sum: 1 },
            delivered: { $sum: { $cond: ['$delivered', 1, 0] } },
            converted: { $sum: { $cond: ['$converted', 1, 0] } }
          }
        }
      ]),
      LeadConversion.find({
        $or: [{ first_touch_campaign_id: campaign._id }, { last_touch_campaign_id: campaign._id }]
      }).lean()
    ]);

    const targetLeads = recipients.length;
    const sent = recipients.filter((r) => r.status !== 'queued').length;
    const delivered = recipients.filter((r) => r.delivered).length;
    const bounced = recipients.filter((r) => r.bounced).length;
    const uniqueOpens = recipients.filter((r) => r.opened).length;
    const uniqueClicks = recipients.filter((r) => r.clicked).length;
    const unsubscribed = recipients.filter((r) => r.unsubscribed).length;
    const inquiries = recipients.filter((r) => r.inquiry_generated).length;
    const quotations = recipients.filter((r) => r.quotation_generated).length;
    const convertedLeads = new Set(conversions.map((c) => c.lead_id)).size;

    res.json({
      success: true,
      data: {
        campaign,
        kpis: {
          target_leads: targetLeads,
          emails_sent: sent,
          delivered,
          bounced,
          unique_opens: uniqueOpens,
          unique_clicks: uniqueClicks,
          unsubscribed,
          inquiries,
          quotations,
          converted_leads: convertedLeads,
          delivery_rate: sent > 0 ? Number(((delivered / sent) * 100).toFixed(2)) : 0,
          open_rate: delivered > 0 ? Number(((uniqueOpens / delivered) * 100).toFixed(2)) : 0,
          click_rate: delivered > 0 ? Number(((uniqueClicks / delivered) * 100).toFixed(2)) : 0,
          conversion_ratio: targetLeads > 0 ? Number(((convertedLeads / targetLeads) * 100).toFixed(2)) : 0
        },
        funnel: [
          { stage: 'Eligible Leads', count: targetLeads },
          { stage: 'Delivered', count: delivered },
          { stage: 'Unique Opens', count: uniqueOpens },
          { stage: 'Unique Clicks', count: uniqueClicks },
          { stage: 'Inquiries', count: inquiries },
          { stage: 'Quotations', count: quotations },
          { stage: 'Converted Orders', count: convertedLeads }
        ],
        geo_states: geoStates,
        geo_countries: geoCountries
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 7. Overall Combined Conversion Dashboard (First-Touch / Last-Touch) ───
exports.getOverallConversionDashboard = async (req, res) => {
  try {
    const { attribution_model = 'last_touch', date_range, start_date, end_date, primary_segment } = req.query;
    const leadDateFilter = buildDateFilter(date_range, start_date, end_date, 'created_at');
    const convDateFilter = buildDateFilter(date_range, start_date, end_date, 'converted_at');

    const segFilter = primary_segment && primary_segment !== 'all' ? { primary_segment } : {};

    const [leadsBySeg, campaignsBySeg, conversions, geoMap] = await Promise.all([
      LeadMarketingLead.aggregate([
        { $match: { ...leadDateFilter, ...segFilter } },
        {
          $group: {
            _id: '$primary_segment',
            total_leads: { $sum: 1 },
            interested: { $sum: { $cond: [{ $eq: ['$lead_status', 'Interested'] }, 1, 0] } },
            followups: { $sum: { $cond: [{ $ne: ['$last_followup_at', null] }, 1, 0] } }
          }
        }
      ]),
      LeadCampaignRecipient.aggregate([
        { $match: { ...leadDateFilter, ...segFilter } },
        { $group: { _id: '$primary_segment', campaigns_sent: { $sum: 1 } } }
      ]),
      LeadConversion.find({ ...convDateFilter, ...segFilter }).lean(),
      LeadMarketingLead.aggregate([
        { $match: { ...leadDateFilter, ...segFilter, state: { $ne: '' } } },
        {
          $group: {
            _id: '$state',
            total_leads: { $sum: 1 },
            franchisee: { $sum: { $cond: [{ $eq: ['$primary_segment', 'franchisee'] }, 1, 0] } },
            epc_signup: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_signup'] }, 1, 0] } },
            epc_sales: { $sum: { $cond: [{ $eq: ['$primary_segment', 'epc_sales'] }, 1, 0] } }
          }
        },
        { $sort: { total_leads: -1 } }
      ])
    ]);

    const segKeys = ['franchisee', 'epc_signup', 'epc_sales'];
    const comparison = segKeys.map((k) => {
      const l = leadsBySeg.find((x) => x._id === k) || { total_leads: 0, interested: 0, followups: 0 };
      const c = campaignsBySeg.find((x) => x._id === k) || { campaigns_sent: 0 };
      const segConvs = conversions.filter((x) => x.primary_segment === k);
      const uniqueConverted = new Set(segConvs.map((x) => x.lead_id)).size;
      return {
        segment: k,
        total_leads: l.total_leads,
        campaigns_sent: c.campaigns_sent,
        interested_leads: l.interested,
        followups: l.followups,
        converted: uniqueConverted,
        conversion_ratio: l.total_leads > 0 ? Number(((uniqueConverted / l.total_leads) * 100).toFixed(2)) : 0
      };
    });

    res.json({
      success: true,
      data: {
        attribution_model,
        comparison,
        geo_states: geoMap,
        total_orders: conversions.length,
        total_sales_value: conversions.reduce((s, c) => s + (c.order_value || 0), 0),
        total_converted_kw: conversions.reduce((s, c) => s + (c.order_capacity_kw || 0), 0)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 8. Conversions & Actual Commercial Orders ───
exports.listConversionsAndOrders = async (req, res) => {
  try {
    const filter = {};
    if (req.query.primary_segment) filter.primary_segment = req.query.primary_segment;
    if (req.query.order_category) filter.order_category = req.query.order_category;
    const list = await LeadConversion.find(filter)
      .populate('first_touch_campaign_id', 'campaign_id campaign_name')
      .populate('last_touch_campaign_id', 'campaign_id campaign_name')
      .sort({ converted_at: -1 })
      .limit(200)
      .lean();
    res.json({ success: true, data: list });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.recordConversion = async (req, res) => {
  try {
    const body = req.body || {};
    const lead = await LeadMarketingLead.findById(body.lead_ref);
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const conv = await LeadConversion.create({
      lead_ref: lead._id,
      lead_id: lead.lead_id,
      primary_segment: body.primary_segment || lead.primary_segment,
      conversion_type: body.conversion_type || 'commercial_order',
      first_touch_campaign_id: lead.first_touch_campaign_id || body.campaign_id || null,
      last_touch_campaign_id: lead.last_touch_campaign_id || body.campaign_id || null,
      epc_id: body.epc_id || '',
      order_id: body.order_id || '',
      order_category: body.order_category || 'Trial Kit',
      order_value: Number(body.order_value || 0),
      order_capacity_kw: Number(body.order_capacity_kw || 0),
      order_status: body.order_status || 'Confirmed',
      assigned_bde_id: lead.assigned_bde_id || '',
      country: lead.country,
      state: lead.state,
      district: lead.district,
      cluster: lead.cluster
    });

    lead.lead_status = 'Converted';
    lead.milestone_status =
      conv.conversion_type === 'franchisee_activated'
        ? 'Franchise Activated'
        : conv.conversion_type === 'epc_registered'
        ? 'EPC Verified'
        : 'Commercial Order Confirmed';
    await lead.save();

    if (conv.last_touch_campaign_id) {
      await LeadCampaignRecipient.updateOne(
        { campaign_ref: conv.last_touch_campaign_id, lead_ref: lead._id },
        { $set: { converted: true } }
      );
    }

    res.status(201).json({ success: true, data: conv });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ─── 9. Reports Data (14 FRD Reports) ───
exports.getReportData = async (req, res) => {
  try {
    const { report_type = 'lead_master' } = req.query;
    const filter = buildLeadQuery(req.query);

    let rows = [];
    if (report_type === 'campaign_performance') {
      rows = await LeadCampaign.find().sort({ created_at: -1 }).lean();
    } else if (['lead_to_order', 'franchisee_conversion', 'epc_registration', 'epc_sales_revenue'].includes(report_type)) {
      const convFilter = {};
      if (report_type === 'franchisee_conversion') convFilter.primary_segment = 'franchisee';
      if (report_type === 'epc_registration') convFilter.primary_segment = 'epc_signup';
      if (report_type === 'epc_sales_revenue') convFilter.primary_segment = 'epc_sales';
      rows = await LeadConversion.find(convFilter).sort({ converted_at: -1 }).lean();
    } else {
      rows = await LeadMarketingLead.find(filter).populate('subgroup_ids', 'name').sort({ created_at: -1 }).limit(1000).lean();
    }

    res.json({ success: true, report_type, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── 10. Settings, Sub-groups, Masters & Audit Logs ───
exports.getSettingsAndMasters = async (req, res) => {
  try {
    await ensureLeadMarketingMasterData();
    const [segments, subgroups, settings, senders] = await Promise.all([
      LeadMarketingSegment.find().lean(),
      LeadMarketingSubgroup.find({ is_active: true }).sort({ segment_key: 1, name: 1 }).lean(),
      LeadMarketingSettings.findOne({ key: 'global' }).lean(),
      MarketingSender.find({ type: 'email' }).select('name sender_name sender_email purpose email_provider is_default status').lean()
    ]);
    res.json({ success: true, data: { segments, subgroups, settings, email_senders: senders } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const updated = await LeadMarketingSettings.findOneAndUpdate(
      { key: 'global' },
      { $set: req.body },
      { new: true, upsert: true }
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.createSubgroup = async (req, res) => {
  try {
    const { segment_key, name } = req.body;
    if (!segment_key || !name) return res.status(400).json({ success: false, message: 'segment_key and name required' });
    const sg = await LeadMarketingSubgroup.create({
      segment_key,
      name: name.trim(),
      slug: slugify(name),
      is_system: false,
      is_active: true
    });
    res.status(201).json({ success: true, data: sg });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.deleteSubgroup = async (req, res) => {
  try {
    await LeadMarketingSubgroup.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
