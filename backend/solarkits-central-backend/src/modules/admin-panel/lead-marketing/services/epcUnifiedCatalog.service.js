const {
  EpcAccount,
  WebsiteEpcLead,
  FranchiseeCluster
} = require('../../models/india_solarshop_db');
const { EpcCompany } = require('../../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { LeadMaster } = require('../models');

const normTok = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Aggregates all platform EPCs (Admin EpcCompany, Store/BDE EpcAccount, WebsiteEpcLead, and EPC LeadMaster)
 * into a unified, deduplicated list with resolved State, Cluster, and District names for EPC Marketing Panel.
 */
async function fetchUnifiedPlatformEpcs(query = {}) {
  const esc = (v) => String(v || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasStateFilter = query.state_name && query.state_name !== 'ALL';
  const stateRegex = hasStateFilter ? new RegExp(`^${esc(query.state_name.trim())}$`, 'i') : null;
  const hasSearch = query.search && query.search.trim();
  const searchRegex = hasSearch ? new RegExp(esc(query.search.trim()), 'i') : null;

  const epcAccFilter = { deleted_at: null, is_archived: { $ne: true } };
  const epcCompFilter = { deleted_at: null, is_archived: { $ne: true } };
  const webLeadFilter = { deleted_at: null, is_archived: { $ne: true } };
  const lmFilter = {
    deleted_at: null,
    is_archived: { $ne: true },
    $or: [
      { primary_segment_key: { $in: ['epc_signup_leads', 'epc_sales_leads'] } },
      { 'milestones.epc_registered.is_registered': true }
    ]
  };

  if (stateRegex) {
    epcCompFilter.state_name = stateRegex;
    webLeadFilter.state_name = stateRegex;
    lmFilter.state_name = stateRegex;
  }
  if (searchRegex) {
    epcAccFilter.$or = [{ name: searchRegex }, { email: searchRegex }, { whatsapp: searchRegex }, { gstin: searchRegex }];
    epcCompFilter.$or = [{ company_name: searchRegex }, { name: searchRegex }, { email: searchRegex }, { mobile_number: searchRegex }, { gst_number: searchRegex }];
    webLeadFilter.$or = [{ company_name: searchRegex }, { name: searchRegex }, { email: searchRegex }, { mobile_number: searchRegex }, { gst_number: searchRegex }];
    lmFilter.$and = [
      { $or: [{ company_name: searchRegex }, { contact_person: searchRegex }, { email: searchRegex }, { mobile_number: searchRegex }, { gst_number: searchRegex }, { lead_id: searchRegex }] }
    ];
  }

  const [epcAccounts, epcCompanies, websiteLeads, epcLeadMasters, states, districts, clusters] = await Promise.all([
    EpcAccount.find(epcAccFilter)
      .select('_id name email whatsapp gstin gst_verification_status state_name district_name states districts epc_type status is_active created_at')
      .lean()
      .catch(() => []),
    EpcCompany
      ? EpcCompany.find(epcCompFilter)
          .select('_id company_name name email mobile_number gst_number state_name working_states district_name cluster_name epc_type epc_type_code source status is_active created_at')
          .lean()
          .catch(() => [])
      : [],
    WebsiteEpcLead
      ? WebsiteEpcLead.find(webLeadFilter)
          .select('_id company_name name contact_person email phone mobile_number gst_number state_name district_name cluster_name epc_type status created_at')
          .lean()
          .catch(() => [])
      : [],
    LeadMaster.find(lmFilter)
      .select('_id lead_id company_name contact_person email mobile_number gst_number country_name state_name district_name cluster_name primary_segment_key subgroup_names lead_status epc_type assigned_bde_id assigned_bde_name milestones is_active created_at')
      .lean()
      .catch(() => []),
    GeoLevel1.find({ deleted_at: null }).select('_id name').lean().catch(() => []),
    GeoLevel2.find({ deleted_at: null }).select('_id name level_1').lean().catch(() => []),
    FranchiseeCluster
      ? FranchiseeCluster.find({ deleted_at: null, is_active: true })
          .select('_id cluster_name cluster_code state_name district_names status')
          .lean()
          .catch(() => [])
      : []
  ]);

  const stateIdToName = new Map(states.map((s) => [s._id.toString(), s.name]));
  const districtIdToDoc = new Map(districts.map((d) => [d._id.toString(), d]));
  const distClusterLookup = new Map();

  clusters.forEach((c) => {
    const sTok = normTok(c.state_name);
    (c.district_names || []).forEach((dn) => {
      distClusterLookup.set(`${sTok}::${normTok(dn)}`, c.cluster_name);
    });
  });

  const resolveGeo = ({ stateName, districtName, stateIds = [], districtIds = [], clusterName = '' }) => {
    let resolvedState = String(stateName || '').trim();
    let resolvedDistrict = String(districtName || '').trim();

    if (/^[a-f\d]{24}$/i.test(resolvedState)) {
      resolvedState = stateIdToName.get(resolvedState) || '';
    }
    if (/^[a-f\d]{24}$/i.test(resolvedDistrict)) {
      const dDoc = districtIdToDoc.get(resolvedDistrict);
      resolvedDistrict = dDoc?.name || '';
      if (!resolvedState && dDoc?.level_1) {
        resolvedState = stateIdToName.get(String(dDoc.level_1)) || '';
      }
    }

    if (!resolvedDistrict && Array.isArray(districtIds) && districtIds.length > 0) {
      const dDoc = districtIdToDoc.get(String(districtIds[0]));
      if (dDoc) {
        resolvedDistrict = dDoc.name || '';
        if (!resolvedState && dDoc.level_1) {
          resolvedState = stateIdToName.get(String(dDoc.level_1)) || '';
        }
      }
    }
    if (!resolvedState && Array.isArray(stateIds) && stateIds.length > 0) {
      resolvedState = stateIdToName.get(String(stateIds[0])) || '';
    }

    let resolvedCluster = String(clusterName || '').trim();
    if (!resolvedCluster && resolvedState && resolvedDistrict) {
      resolvedCluster = distClusterLookup.get(`${normTok(resolvedState)}::${normTok(resolvedDistrict)}`) || '';
    }

    return {
      state_name: resolvedState || 'Unspecified',
      district_name: resolvedDistrict || '',
      cluster_name: resolvedCluster || ''
    };
  };

  const seenKeys = new Set();
  const unified = [];

  const pushUnique = (item) => {
    const emailKey = item.email ? `e:${String(item.email).trim().toLowerCase()}` : '';
    const phoneDigits = String(item.mobile_number || '').replace(/\D/g, '').slice(-10);
    const phoneKey = phoneDigits.length >= 8 ? `p:${phoneDigits}` : '';
    const gstKey = item.gst_number ? `g:${String(item.gst_number).trim().toUpperCase()}` : '';

    if ((emailKey && seenKeys.has(emailKey)) || (phoneKey && seenKeys.has(phoneKey)) || (gstKey && seenKeys.has(gstKey))) {
      return;
    }
    if (emailKey) seenKeys.add(emailKey);
    if (phoneKey) seenKeys.add(phoneKey);
    if (gstKey) seenKeys.add(gstKey);
    unified.push(item);
  };

  // 1. Store / BDE EPC Accounts
  epcAccounts.forEach((a) => {
    const geo = resolveGeo({
      stateName: a.state_name,
      districtName: a.district_name,
      stateIds: a.states,
      districtIds: a.districts
    });
    const isVerified = a.gst_verification_status === 'verified_automatic' || a.gst_verification_status === 'verified_admin';
    pushUnique({
      _id: a._id,
      entity_type: 'epc_account',
      lead_id: `EPC-${String(a._id).slice(-6).toUpperCase()}`,
      company_name: a.name || 'EPC Account',
      contact_person: a.name || '',
      email: a.email || '',
      mobile_number: a.whatsapp || '',
      gst_number: a.gstin || '',
      country_name: 'India',
      ...geo,
      primary_segment_key: 'epc_signup_leads',
      subgroup_names: ['Store / BDE EPC'],
      lead_status: isVerified ? 'Verified' : (a.status || 'Registered'),
      epc_type: a.epc_type || '',
      assigned_bde_name: 'Store / BDE',
      source_label: 'Store / BDE Signup',
      is_active: a.is_active !== false,
      milestones: { epc_registered: { is_registered: true } },
      created_at: a.created_at
    });
  });

  // 2. Admin Onboarded EPC Companies
  epcCompanies.forEach((c) => {
    const geo = resolveGeo({
      stateName: c.state_name || (Array.isArray(c.working_states) ? c.working_states[0] : ''),
      districtName: c.district_name,
      clusterName: c.cluster_name
    });
    pushUnique({
      _id: c._id,
      entity_type: 'epc_company',
      lead_id: `ADM-${String(c._id).slice(-6).toUpperCase()}`,
      company_name: c.company_name || c.name || 'EPC Company',
      contact_person: c.name || '',
      email: c.email || '',
      mobile_number: c.mobile_number || '',
      gst_number: c.gst_number || '',
      country_name: 'India',
      ...geo,
      primary_segment_key: 'epc_sales_leads',
      subgroup_names: ['Admin EPC'],
      lead_status: c.status || 'Active',
      epc_type: c.epc_type || c.epc_type_code || '',
      assigned_bde_name: c.source || 'Admin Panel',
      source_label: 'Admin Panel',
      is_active: c.is_active !== false,
      milestones: { epc_registered: { is_registered: true } },
      created_at: c.created_at
    });
  });

  // 3. Website EPC Leads
  websiteLeads.forEach((w) => {
    const geo = resolveGeo({
      stateName: w.state_name,
      districtName: w.district_name,
      clusterName: w.cluster_name
    });
    pushUnique({
      _id: w._id,
      entity_type: 'epc_lead',
      lead_id: `WEB-${String(w._id).slice(-6).toUpperCase()}`,
      company_name: w.company_name || w.name || 'Website EPC',
      contact_person: w.contact_person || w.name || '',
      email: w.email || '',
      mobile_number: w.mobile_number || w.phone || '',
      gst_number: w.gst_number || '',
      country_name: 'India',
      ...geo,
      primary_segment_key: 'epc_signup_leads',
      subgroup_names: ['Website EPC'],
      lead_status: w.status || 'New',
      epc_type: w.epc_type || '',
      assigned_bde_name: 'Website',
      source_label: 'Website',
      is_active: true,
      milestones: { epc_registered: { is_registered: false } },
      created_at: w.created_at
    });
  });

  // 4. Lead Marketing EPC Leads
  epcLeadMasters.forEach((l) => {
    const geo = resolveGeo({
      stateName: l.state_name,
      districtName: l.district_name,
      clusterName: l.cluster_name
    });
    pushUnique({
      ...l,
      ...geo,
      entity_type: 'marketing_lead',
      source_label: 'Lead Marketing'
    });
  });

  // Apply query filters
  let filtered = unified;
  const { search, primary_segment_key, state_name, cluster_name, district_name, epc_type, lead_status } = query;

  if (primary_segment_key && primary_segment_key !== 'ALL') {
    filtered = filtered.filter((i) => i.primary_segment_key === primary_segment_key);
  }
  if (state_name && state_name !== 'ALL') {
    const target = state_name.trim().toLowerCase();
    filtered = filtered.filter((i) =>
      String(i.state_name || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .includes(target)
    );
  }
  if (cluster_name && cluster_name !== 'ALL') {
    const target = cluster_name.trim().toLowerCase();
    filtered = filtered.filter((i) => String(i.cluster_name || '').trim().toLowerCase() === target);
  }
  if (district_name && district_name !== 'ALL') {
    const target = district_name.trim().toLowerCase();
    filtered = filtered.filter((i) => String(i.district_name || '').trim().toLowerCase() === target);
  }
  if (epc_type && epc_type !== 'ALL') {
    const target = epc_type.trim().toLowerCase();
    filtered = filtered.filter((i) => String(i.epc_type || '').trim().toLowerCase() === target);
  }
  if (lead_status && lead_status !== 'ALL') {
    const target = lead_status.trim().toLowerCase();
    filtered = filtered.filter((i) => String(i.lead_status || '').trim().toLowerCase() === target);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter((i) =>
      [i.lead_id, i.company_name, i.contact_person, i.email, i.mobile_number, i.gst_number, i.state_name, i.district_name]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }

  filtered.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  return filtered;
}

module.exports = { fetchUnifiedPlatformEpcs };
