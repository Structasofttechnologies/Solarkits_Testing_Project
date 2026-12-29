const {
  EpcAccount,
  EpcOrder,
  WebsiteEpcLead,
  EPCLead,
  FranchiseeCluster
} = require('../../models/india_solarshop_db');
const { EpcCompany } = require('../../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');
const { LeadMaster } = require('../models');
const { cleanStateToken, cleanGeoToken } = require('../../marketing/services/segmentGeo.service');

const normTok = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanStateKey = (v) => {
  const s = cleanStateToken(v) || String(v || '').trim().toLowerCase();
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
    // Do NOT pre-filter EpcCompany by state_name alone because working_states ObjectIds may hold the state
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

  const [epcAccounts, epcOrders, epcCompanies, websiteLeads, bdeEpcLeads, epcLeadMasters, states, districts, clusters] = await Promise.all([
    EpcAccount.find(epcAccFilter)
      .select('_id name email whatsapp gstin gst_verification_status is_gstin_active state_name district_name states districts epc_type status is_active created_at')
      .lean()
      .catch(() => []),
    EpcOrder
      ? EpcOrder.find({ order_status: { $nin: ['cancelled', 'rejected'] } })
          .select('epc_id customer_phone delivery_address.contact_phone')
          .lean()
          .catch(() => [])
      : [],
    EpcCompany
      ? EpcCompany.find(epcCompFilter)
          .select('_id company_name name email mobile_number gst_number state_name working_states district_id district_name cluster_id cluster_name cluster_code cluster_ids epc_type epc_type_code source status is_active created_at')
          .lean()
          .catch(() => [])
      : [],
    WebsiteEpcLead
      ? WebsiteEpcLead.find(webLeadFilter)
          .select('_id company_name name contact_person email phone mobile_number gst_number state_id state_name district_id district_name cluster_id cluster_name cluster_code epc_type status created_at')
          .lean()
          .catch(() => [])
      : [],
    EPCLead
      ? EPCLead.find(webLeadFilter)
          .select('_id lead_id company_name name contact_person email phone mobile_number gst_number state_id state_name district_id district_name cluster_id cluster_name cluster_code epc_type status created_at')
          .lean()
          .catch(() => [])
      : [],
    LeadMaster.find(lmFilter)
      .select('_id lead_id company_name contact_person email mobile_number gst_number country_name state_id state_name district_id district_name cluster_id cluster_name cluster_code primary_segment_key subgroup_names lead_status lead_source source_panel epc_type assigned_bde_id assigned_bde_name milestones is_active created_at')
      .lean()
      .catch(() => []),
    GeoLevel1.find({ deleted_at: null }).select('_id name').lean().catch(() => []),
    GeoLevel2.find({ deleted_at: null }).select('_id name level_1').lean().catch(() => []),
    FranchiseeCluster
      ? FranchiseeCluster.find({ deleted_at: null, is_active: true })
          .select('_id cluster_name cluster_code state_id state_name district_names status')
          .lean()
          .catch(() => [])
      : []
  ]);

  const stateIdToName = new Map(states.map((s) => [s._id.toString(), s.name]));
  const stateTokenToName = new Map();
  states.forEach((s) => {
    const tk = cleanStateToken(s.name);
    if (tk && !stateTokenToName.has(tk)) stateTokenToName.set(tk, s.name);
  });
  const districtIdToDoc = new Map(districts.map((d) => [d._id.toString(), d]));
  const canonicalDistByStateTok = new Map();
  const distClusterLookup = new Map();
  const distGlobalClusterLookup = new Map();
  const clusterById = new Map();
  const clusterByToken = new Map();

  districts.forEach((d) => {
    const stName = d.level_1 ? stateIdToName.get(String(d.level_1)) : '';
    const stTok = cleanStateToken(stName);
    const dTok = cleanGeoToken(d.name);
    if (stTok && dTok && !canonicalDistByStateTok.has(`${stTok}::${dTok}`)) {
      canonicalDistByStateTok.set(`${stTok}::${dTok}`, d.name);
    }
  });

  clusters.forEach((c) => {
    clusterById.set(String(c._id), c);
    if (c.cluster_name) clusterByToken.set(cleanGeoToken(c.cluster_name), c);
    if (c.cluster_code) clusterByToken.set(normTok(c.cluster_code), c);
    const sTok = cleanStateToken(c.state_name);
    (c.district_names || []).forEach((dn) => {
      const dTok = cleanGeoToken(dn);
      if (!dTok) return;
      if (sTok) {
        distClusterLookup.set(`${sTok}::${dTok}`, c);
        if (!canonicalDistByStateTok.has(`${sTok}::${dTok}`)) {
          canonicalDistByStateTok.set(`${sTok}::${dTok}`, String(dn).trim());
        }
      }
      if (!distGlobalClusterLookup.has(dTok)) distGlobalClusterLookup.set(dTok, c);
    });
  });

  const resolveGeo = ({
    stateName,
    districtName,
    stateId = null,
    districtId = null,
    stateIds = [],
    districtIds = [],
    clusterId = null,
    clusterIds = [],
    clusterName = '',
    clusterCode = ''
  }) => {
    let resolvedState = String(stateName || '').trim();
    let resolvedDistrict = String(districtName || '').trim();

    if (/^[a-f\d]{24}$/i.test(resolvedState)) {
      resolvedState = stateIdToName.get(resolvedState) || '';
    }
    if (!resolvedState && stateId && stateIdToName.has(String(stateId))) {
      resolvedState = stateIdToName.get(String(stateId)) || '';
    }
    if (/^[a-f\d]{24}$/i.test(resolvedDistrict)) {
      const dDoc = districtIdToDoc.get(resolvedDistrict);
      resolvedDistrict = dDoc?.name || '';
      if (!resolvedState && dDoc?.level_1) {
        resolvedState = stateIdToName.get(String(dDoc.level_1)) || '';
      }
    }
    if (!resolvedDistrict && districtId) {
      const dDoc = districtIdToDoc.get(String(districtId));
      if (dDoc) {
        resolvedDistrict = dDoc.name || '';
        if (!resolvedState && dDoc.level_1) {
          resolvedState = stateIdToName.get(String(dDoc.level_1)) || '';
        }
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

    // Match cluster explicitly by ID / code / name first, then district+state via canonical spelling aliases
    let resolvedClusterDoc = null;
    if (clusterId && clusterById.has(String(clusterId))) {
      resolvedClusterDoc = clusterById.get(String(clusterId));
    }
    if (!resolvedClusterDoc && Array.isArray(clusterIds) && clusterIds.length > 0) {
      resolvedClusterDoc = clusterById.get(String(clusterIds[0])) || null;
    }
    if (!resolvedClusterDoc && clusterCode) {
      resolvedClusterDoc = clusterByToken.get(normTok(clusterCode)) || null;
    }
    if (!resolvedClusterDoc && clusterName) {
      resolvedClusterDoc =
        clusterByToken.get(cleanGeoToken(clusterName)) ||
        clusterByToken.get(normTok(clusterName)) ||
        null;
    }
    if (!resolvedState && resolvedClusterDoc?.state_name) {
      resolvedState = resolvedClusterDoc.state_name;
    }

    const stTok = cleanStateToken(resolvedState);
    if (stTok && stateTokenToName.has(stTok)) {
      resolvedState = stateTokenToName.get(stTok);
    }
    const dTok = cleanGeoToken(resolvedDistrict);
    if (!resolvedClusterDoc && dTok) {
      resolvedClusterDoc =
        (stTok && distClusterLookup.get(`${stTok}::${dTok}`)) ||
        (!stTok && distGlobalClusterLookup.get(dTok)) ||
        null;
      if (!resolvedState && resolvedClusterDoc?.state_name) {
        resolvedState = resolvedClusterDoc.state_name;
      }
    }

    const finalStTok = cleanStateToken(resolvedState);
    if (finalStTok && dTok && canonicalDistByStateTok.has(`${finalStTok}::${dTok}`)) {
      resolvedDistrict = canonicalDistByStateTok.get(`${finalStTok}::${dTok}`);
    }

    return {
      state_name: resolvedState || 'Unspecified',
      district_name: resolvedDistrict || '',
      cluster_id: resolvedClusterDoc?._id || clusterId || null,
      cluster_name: resolvedClusterDoc?.cluster_name || String(clusterName || '').trim(),
      cluster_code: resolvedClusterDoc?.cluster_code || String(clusterCode || '').trim() || ''
    };
  };

  // STATE-WISE uniqueness: same EPC inside same state is deduped, while backfilling any missing geo/GST/contact.
  const seenByStateKey = new Map();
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

    const existingKey = stateScopedKeys.find((sk) => seenByStateKey.has(sk));
    if (existingKey) {
      const target = seenByStateKey.get(existingKey);
      if (target) {
        if (!target.district_name && item.district_name) target.district_name = item.district_name;
        if (!target.cluster_name && item.cluster_name) {
          target.cluster_name = item.cluster_name;
          target.cluster_code = item.cluster_code || target.cluster_code || '';
          target.cluster_id = item.cluster_id || target.cluster_id || null;
        }
        if (!target.gst_number && item.gst_number) target.gst_number = item.gst_number;
        if (!target.email && item.email) target.email = item.email;
        if (!target.mobile_number && item.mobile_number) target.mobile_number = item.mobile_number;
        if (!target.epc_type && item.epc_type) target.epc_type = item.epc_type;
      }
      stateScopedKeys.forEach((sk) => {
        if (!seenByStateKey.has(sk)) seenByStateKey.set(sk, target);
      });
      return;
    }
    stateScopedKeys.forEach((sk) => seenByStateKey.set(sk, item));
    unified.push(item);
  };

  // Index active buyers from non-cancelled orders (Buyer EPC > Verified EPC > Registered EPC)
  const buyerEpcIds = new Set();
  const buyerPhones = new Set();
  (epcOrders || []).forEach((o) => {
    if (o?.epc_id) buyerEpcIds.add(String(o.epc_id));
    const p10 = String(o?.delivery_address?.contact_phone || o?.customer_phone || '').replace(/\D/g, '').slice(-10);
    if (p10.length === 10) buyerPhones.add(p10);
  });

  // Load live dynamic GST verified statuses from EPC Types rule engine (default: ['verified_admin'])
  let verifiedStatuses = ['verified_admin'];
  try {
    const cls = require('../../services/epc.classification.service');
    const ruleCfg = await cls.getActiveRuleConfig();
    if (Array.isArray(ruleCfg?.verifiedStatuses) && ruleCfg.verifiedStatuses.length > 0) {
      verifiedStatuses = ruleCfg.verifiedStatuses;
    }
  } catch (_) {}

  // 1. Store / BDE EPC Accounts
  epcAccounts.forEach((a) => {
    const geo = resolveGeo({
      stateName: a.state_name,
      districtName: a.district_name,
      stateIds: a.states,
      districtIds: a.districts
    });
    const p10 = String(a.whatsapp || '').replace(/\D/g, '').slice(-10);
    const isBuyer = buyerEpcIds.has(String(a._id)) || (p10.length === 10 && buyerPhones.has(p10));
    const isVerified =
      verifiedStatuses.includes(String(a.gst_verification_status || '').trim().toLowerCase()) &&
      a.is_gstin_active === true &&
      Boolean(String(a.gstin || '').trim());
    const tierLabel = isBuyer ? 'Buyer EPC' : isVerified ? 'Verified EPC' : 'Registered EPC';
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
      lead_status: isBuyer ? 'Buyer' : isVerified ? 'Verified' : (a.status || 'Registered'),
      epc_type: tierLabel,
      assigned_bde_name: 'Store / BDE',
      source_label: 'Store / BDE Signup',
      is_active: a.is_active !== false,
      milestones: {
        epc_registered: { is_registered: true, gst_verified: isVerified },
        ...(isBuyer ? { epc_sales_converted: { has_order: true } } : {})
      },
      created_at: a.created_at
    });
  });

  // 2. Admin Onboarded EPC Companies (expand multiple working_states when present)
  epcCompanies.forEach((c) => {
    const baseStateNames = c.state_name
      ? String(c.state_name).split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const workingStateIds = Array.isArray(c.working_states) ? c.working_states : [];
    const targetStates = baseStateNames.length > 0
      ? baseStateNames.map((sn) => ({ stateName: sn, stateIds: workingStateIds }))
      : (workingStateIds.length > 0
          ? workingStateIds.map((sid) => ({ stateName: '', stateId: sid }))
          : [{ stateName: '' }]);

    targetStates.forEach((ts) => {
      const geo = resolveGeo({
        stateName: ts.stateName,
        stateId: ts.stateId || null,
        stateIds: ts.stateIds || [],
        districtId: c.district_id || null,
        districtName: c.district_name,
        clusterId: c.cluster_id || null,
        clusterIds: c.cluster_ids || [],
        clusterName: c.cluster_name,
        clusterCode: c.cluster_code || ''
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
  });

  // 3. Website & BDE EPC Leads (website_epc_leads + epc_leads)
  [...websiteLeads, ...bdeEpcLeads].forEach((w) => {
    const geo = resolveGeo({
      stateId: w.state_id || null,
      stateName: w.state_name,
      districtId: w.district_id || null,
      districtName: w.district_name,
      clusterId: w.cluster_id || null,
      clusterName: w.cluster_name,
      clusterCode: w.cluster_code || ''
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
      stateId: l.state_id || null,
      stateName: l.state_name,
      districtId: l.district_id || null,
      districtName: l.district_name,
      clusterId: l.cluster_id || null,
      clusterName: l.cluster_name,
      clusterCode: l.cluster_code || ''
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
      const targetTok = cleanStateToken(state_name);
      filtered = filtered.filter((i) =>
        String(i.state_name || '')
          .split(',')
          .some((s) => cleanStateToken(s) === targetTok || s.trim().toLowerCase() === state_name.trim().toLowerCase())
      );
    }
  }
  if (cluster_name && cluster_name !== 'ALL') {
    const targetTok = cleanGeoToken(cluster_name);
    const targetRaw = normTok(cluster_name);
    filtered = filtered.filter((i) => {
      const cTok = cleanGeoToken(i.cluster_name);
      const codeTok = normTok(i.cluster_code);
      return (cTok && cTok === targetTok) || (codeTok && codeTok === targetRaw) || String(i.cluster_name || '').trim().toLowerCase() === cluster_name.trim().toLowerCase();
    });
  }
  if (district_name && district_name !== 'ALL') {
    const targetTok = cleanGeoToken(district_name);
    filtered = filtered.filter((i) => {
      const dTok = cleanGeoToken(i.district_name);
      return (dTok && dTok === targetTok) || String(i.district_name || '').trim().toLowerCase() === district_name.trim().toLowerCase();
    });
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
