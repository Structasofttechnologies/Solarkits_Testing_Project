const {
  EpcAccount,
  WebsiteEpcLead,
  FranchiseeCluster
} = require('../../models/india_solarshop_db');
const { EpcCompany } = require('../../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { LeadMaster } = require('../models');

const normTok = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanStateKey = (v) => {
  const s = String(v || '').trim().toLowerCase();
  return s && s !== 'unspecified' ? s : 'unspecified';
};

/**
 * Aggregates all platform Registered EPCs (Admin EpcCompany, Store/BDE EpcAccount,
 * WebsiteEpcLead, and EPC-Marketing-scoped LeadMaster uploads) using STATE-WISE uniqueness:
 *   - Same EPC (email/phone/GST) inside the SAME state is deduplicated (1 record per state).
 *   - Same EPC across DIFFERENT states is KEPT so state-wise counts & multi-state EPCs stay accurate.
 *   - Any EPC identity operating in > 1 distinct state is automatically flagged & surfaced
 *     inside the default "Multi-State EPC" group along with all its operating_states[].
 *   - Lead Marketing-only uploads (source_panel: 'lead_marketing') are strictly excluded.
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

  // Strict panel isolation: exclude records uploaded from Lead Marketing Panel.
  // Keep legacy records (source_panel missing/null) that were tagged as EPC segments so existing uploaded EPCs remain visible.
  const lmFilter = {
    deleted_at: null,
    is_archived: { $ne: true },
    source_panel: { $ne: 'lead_marketing' },
    $or: [
      { source_panel: 'epc_marketing' },
      { lead_source: { $in: ['epc_upload', 'epc_marketing'] } },
      {
        source_panel: { $in: [null, undefined] },
        $or: [
          { primary_segment_key: { $in: ['epc_signup_leads', 'epc_sales_leads'] } },
          { 'milestones.epc_registered.is_registered': true }
        ]
      }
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
      ...(lmFilter.$and || []),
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
      .select('_id lead_id company_name contact_person email mobile_number gst_number country_name state_name district_name cluster_name primary_segment_key subgroup_names lead_status lead_source source_panel epc_type assigned_bde_id assigned_bde_name milestones is_active created_at')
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

  // STATE-WISE uniqueness: same EPC inside same state is deduped; across different states both stay.
  const seenByState = new Set();
  const unified = [];

  const getIdentityKeys = (item) => {
    const keys = [];
    const email = item.email ? String(item.email).trim().toLowerCase() : '';
    const phoneDigits = String(item.mobile_number || '').replace(/\D/g, '').slice(-10);
    const gst = item.gst_number ? String(item.gst_number).trim().toUpperCase() : '';
    if (email) keys.push(`e:${email}`);
    if (phoneDigits.length >= 8) keys.push(`p:${phoneDigits}`);
    if (gst) keys.push(`g:${gst}`);
    return keys;
  };

  const pushUniquePerState = (item) => {
    const stKey = cleanStateKey(item.state_name);
    const idKeys = getIdentityKeys(item);
    const stateScopedKeys = idKeys.map((k) => `${stKey}::${k}`);

    if (stateScopedKeys.some((sk) => seenByState.has(sk))) {
      return;
    }
    stateScopedKeys.forEach((sk) => seenByState.add(sk));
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
    pushUniquePerState({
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
    pushUniquePerState({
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
    pushUniquePerState({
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

  // 4. Registered EPC Uploads (strictly isolated from Lead Marketing; never labeled "Lead Marketing")
  epcLeadMasters.forEach((l) => {
    const geo = resolveGeo({
      stateName: l.state_name,
      districtName: l.district_name,
      clusterName: l.cluster_name
    });
    pushUniquePerState({
      ...l,
      ...geo,
      entity_type: 'registered_epc_upload',
      source_label: 'Registered EPC Upload'
    });
  });

  // Build automatic "Multi-State EPC" cross-state map (before applying state/multi-state filter!)
  const statesByIdentityKey = new Map();
  unified.forEach((item) => {
    const stName = String(item.state_name || '').trim();
    if (!stName || stName.toLowerCase() === 'unspecified') return;
    getIdentityKeys(item).forEach((ik) => {
      if (!statesByIdentityKey.has(ik)) statesByIdentityKey.set(ik, new Set());
      statesByIdentityKey.get(ik).add(stName);
    });
  });

  unified.forEach((item) => {
    const mergedStates = new Set();
    const stName = String(item.state_name || '').trim();
    if (stName && stName.toLowerCase() !== 'unspecified') mergedStates.add(stName);
    getIdentityKeys(item).forEach((ik) => {
      const set = statesByIdentityKey.get(ik);
      if (set) set.forEach((s) => mergedStates.add(s));
    });
    const operatingStates = Array.from(mergedStates).sort((a, b) => a.localeCompare(b));
    item.operating_states = operatingStates;
    item.operating_state_count = operatingStates.length;
    item.is_multi_state = operatingStates.length > 1;
  });

  // Apply query filters
  let filtered = unified;
  const { search, primary_segment_key, state_name, cluster_name, district_name, epc_type, lead_status, group, multi_state_only } = query;

  if (group === 'MULTI_STATE_EPC' || multi_state_only === 'true' || multi_state_only === true) {
    // Collapse to 1 clean row per multi-state EPC showing all states it operates in
    const multiOnly = filtered.filter((i) => i.is_multi_state);
    const seenMulti = new Set();
    filtered = multiOnly.filter((i) => {
      const idKeys = getIdentityKeys(i);
      if (idKeys.some((k) => seenMulti.has(k))) return false;
      idKeys.forEach((k) => seenMulti.add(k));
      return true;
    });
  } else {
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
      [i.lead_id, i.company_name, i.contact_person, i.email, i.mobile_number, i.gst_number, i.state_name, ...(i.operating_states || []), i.district_name]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }

  filtered.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  return filtered;
}

/**
 * Compute default "Multi-State EPC" auto-group summary for EPC Marketing Panel header badge.
 */
async function getMultiStateEpcGroupSummary() {
  const all = await fetchUnifiedPlatformEpcs({});
  const seenMulti = new Set();
  let uniqueMultiCount = 0;
  let stateRecordCount = 0;
  all.forEach((item) => {
    if (!item.is_multi_state) return;
    stateRecordCount += 1;
    const keys = [];
    if (item.email) keys.push(`e:${String(item.email).trim().toLowerCase()}`);
    const p = String(item.mobile_number || '').replace(/\D/g, '').slice(-10);
    if (p.length >= 8) keys.push(`p:${p}`);
    if (item.gst_number) keys.push(`g:${String(item.gst_number).trim().toUpperCase()}`);
    if (keys.length === 0 || !keys.some((k) => seenMulti.has(k))) {
      keys.forEach((k) => seenMulti.add(k));
      uniqueMultiCount += 1;
    }
  });
  return {
    group_key: 'MULTI_STATE_EPC',
    group_name: 'Multi-State EPCs',
    unique_count: uniqueMultiCount,
    state_record_count: stateRecordCount
  };
}

module.exports = { fetchUnifiedPlatformEpcs, getMultiStateEpcGroupSummary };
