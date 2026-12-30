const mongoose = require('mongoose');
const crypto = require('crypto');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const NodeCache = require('node-cache');
const leadSegmentCache = new NodeCache({ stdTTL: 30, checkperiod: 10 });

const {
  LeadMaster,
  LeadSubgroup,
  LeadActivity,
  LeadAuditLog,
  LeadCampaign,
  LeadCampaignSegmentMapping,
  LeadCampaignRecipient,
  LeadCampaignEmailEvent,
  LeadConversion,
  LeadMarketingSettings
} = require('../models');
const { MarketingCampaign, MarketingSender, MarketingTemplate, MarketingUnsubscribe } = require('../../marketing/models');
const {
  parseOnboardingChecklistConfig,
  buildBdeLookup,
  injectOnboardingStep3Blocks
} = require('../../marketing/services/step3OnboardingHelpers');
const {
  FranchiseeCluster,
  FranchiseLead,
  EpcAccount,
  EpcSignupRequest,
  EpcQuote,
  EpcOrder,
  ResellerAgreement
} = require('../../models/india_solarshop_db');
const emailService = require('../../marketing/services/email.service');
const whatsappService = require('../../marketing/services/whatsapp.service');
const { buildDateRangeFilter, generateUniqueCode, normalizeEmail } = require('../services/leadGeoResolver.service');
const { syncLiveConversions, recalculateCampaignStats } = require('../services/leadAttribution.service');
const { buildLeadFilterQuery, logAudit, VALID_PRIMARY_SEGMENTS } = require('./leadCrm.controller');
const { fetchUnifiedPlatformEpcs } = require('../services/epcUnifiedCatalog.service');
const { cleanStateToken, cleanGeoToken } = require('../../marketing/services/segmentGeo.service');
const { sendAdminNotification } = require('../../services/admin.notification.service');
const { GeoLevel1, GeoLevel2 } = require('../../models/geolocation_db');

const TRANSPARENT_GIF_BUFFER = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

const pct = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(2)) : 0);

const flushLeadSegmentCache = () => {
  try {
    leadSegmentCache.flushAll();
  } catch (_) {}
};

const normToken = (v) => String(v || '').trim().toLowerCase();
const phone10Of = (v) => {
  const digits = String(v || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

/**
 * 1. Dashboards: Overview (01) + Dedicated Segment Dashboards (03, 04, 05)
 */
const getOverviewDashboard = async (req, res) => {
  try {
    if (req.query.sync === 'true') await syncLiveConversions().catch(() => { });

    const dateRange = buildDateRangeFilter(req.query.date_preset, req.query.start_date, req.query.end_date);
    const leadMatch = buildLeadFilterQuery({
      scope: 'lead_marketing',
      group: req.query.group,
      group_id: req.query.group_id,
      state_name: req.query.state_name,
      cluster_name: req.query.cluster_name,
      district_name: req.query.district_name,
      primary_segment_key: req.query.primary_segment_key
    });
    if (dateRange) leadMatch.created_at = dateRange;

    const [
      totalLeads,
      segmentCounts,
      subgroupsCount,
      campaigns,
      conversions,
      pendingFollowups,
      recentLeads,
      topStates,
      geoLeadsAll,
      liveClusters,
      activeStatesList
    ] = await Promise.all([
      LeadMaster.countDocuments(leadMatch),
      LeadMaster.aggregate([
        { $match: leadMatch },
        {
          $group: {
            _id: '$primary_segment_key',
            total: { $sum: 1 },
            active: { $sum: { $cond: ['$is_active', 1, 0] } },
            interested: {
              $sum: {
                $cond: [{ $in: ['$lead_status', ['Interested', 'Meeting Scheduled', 'Proposal Shared', 'Quotation Shared']] }, 1, 0]
              }
            }
          }
        }
      ]),
      LeadSubgroup.countDocuments({ deleted_at: null, is_active: true }),
      LeadCampaign.find({ deleted_at: null }).sort({ created_at: -1 }).lean(),
      LeadConversion.find(dateRange ? { converted_at: dateRange } : {}).lean(),
      LeadMaster.countDocuments({ ...leadMatch, lead_status: { $in: ['New', 'Not Contacted', 'Follow-up Required'] } }),
      LeadMaster.find(leadMatch).sort({ created_at: -1 }).limit(8).lean(),
      LeadMaster.aggregate([
        { $match: { ...leadMatch, state_name: { $ne: '' } } },
        { $group: { _id: '$state_name', leads: { $sum: 1 } } },
        { $sort: { leads: -1 } },
        { $limit: 8 }
      ]),
      LeadMaster.find(leadMatch)
        .select('primary_segment_key state_name district_name cluster_name is_active milestones')
        .lean(),
      FranchiseeCluster
        ? FranchiseeCluster.find({ deleted_at: null, is_active: true })
          .select('_id cluster_name cluster_code state_id state_name district_names status color_code')
          .sort({ cluster_name: 1 })
          .lean()
          .catch(() => [])
        : [],
      GeoLevel1
        ? GeoLevel1.find({ is_active: true, deleted_at: null }).select('_id name').sort({ name: 1 }).lean().catch(() => [])
        : []
    ]);

    const sent = campaigns.reduce((a, c) => a + Number(c.sent_count || 0), 0);
    const delivered = campaigns.reduce((a, c) => a + Number(c.delivered_count || 0), 0);
    const opens = campaigns.reduce((a, c) => a + Number(c.unique_opens_count || 0), 0);
    const clicks = campaigns.reduce((a, c) => a + Number(c.unique_clicks_count || 0), 0);

    const franchiseConversions = new Set(conversions.filter((c) => c.conversion_type === 'franchisee_converted').map((c) => String(c.lead_id))).size;
    const epcRegistrations = new Set(conversions.filter((c) => c.conversion_type === 'epc_registered').map((c) => String(c.lead_id))).size;
    const orderConversions = conversions.filter((c) => c.conversion_type === 'epc_commercial_order');
    const orderLeadCount = new Set(orderConversions.map((c) => String(c.lead_id))).size;
    const totalOrderRevenue = orderConversions.reduce((a, c) => a + Number(c.order_value_inr || 0), 0);
    const totalKw = orderConversions.reduce((a, c) => a + Number(c.order_capacity_kw || 0), 0);
    const uniqueConvertedLeads = new Set(conversions.map((c) => String(c.lead_id))).size;

    const campaignStatusCounts = {
      draft: campaigns.filter((c) => c.status === 'draft').length,
      scheduled: campaigns.filter((c) => c.status === 'scheduled').length,
      running: campaigns.filter((c) => c.status === 'running').length,
      paused: campaigns.filter((c) => c.status === 'paused').length,
      completed: campaigns.filter((c) => c.status === 'completed').length,
      cancelled: campaigns.filter((c) => c.status === 'cancelled').length,
      failed: campaigns.filter((c) => c.status === 'failed').length
    };

    // Build dynamic State / Cluster / District rollups seeded by live FranchiseeCluster & GeoLevel1
    const norm = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const ovStates = new Map();
    const ovDistricts = new Map();
    const ovClusters = new Map();
    const districtClusterLookup = {};

    const ensureOverviewBucket = (map, key, label, extra = {}) => {
      if (!map.has(key)) {
        map.set(key, {
          name: label,
          unique_leads: 0,
          franchisee_leads: 0,
          epc_signup_leads: 0,
          epc_sales_leads: 0,
          custom_segment: 0,
          active_leads: 0,
          converted_leads: 0,
          ...extra
        });
      }
      return map.get(key);
    };

    for (const st of activeStatesList) {
      ensureOverviewBucket(ovStates, norm(st.name), st.name, { cluster_count: 0 });
    }
    for (const clu of liveClusters) {
      const ck = norm(clu.cluster_name);
      const cluEntry = ensureOverviewBucket(ovClusters, ck, clu.cluster_name, {
        cluster_code: clu.cluster_code,
        state_name: clu.state_name,
        status: clu.status || 'available',
        district_names: clu.district_names || []
      });
      const stEntry = ensureOverviewBucket(ovStates, norm(clu.state_name), clu.state_name, { cluster_count: 0 });
      stEntry.cluster_count += 1;

      for (const dn of clu.district_names || []) {
        const dk = `${norm(clu.state_name)}::${norm(dn)}`;
        districtClusterLookup[dk] = {
          cluster_id: clu._id,
          cluster_name: clu.cluster_name,
          cluster_code: clu.cluster_code,
          status: clu.status || 'available'
        };
        ensureOverviewBucket(ovDistricts, dk, dn, {
          state_name: clu.state_name,
          cluster_name: clu.cluster_name,
          cluster_code: clu.cluster_code
        });
      }
      void cluEntry;
    }

    for (const l of geoLeadsAll) {
      const seg = l.primary_segment_key;
      const isLeadConverted = Boolean(
        l.milestones?.franchisee_converted?.is_converted ||
        l.milestones?.epc_registered?.is_registered ||
        l.milestones?.epc_sales_converted?.has_order
      );
      const bumpRow = (entry) => {
        if (!entry) return;
        entry.unique_leads += 1;
        if (entry[seg] !== undefined) entry[seg] += 1;
        if (l.is_active) entry.active_leads += 1;
        if (isLeadConverted) entry.converted_leads += 1;
      };
      if (l.state_name) bumpRow(ensureOverviewBucket(ovStates, norm(l.state_name), l.state_name, { cluster_count: 0 }));
      if (l.district_name) {
        const dk = `${norm(l.state_name || '')}::${norm(l.district_name)}`;
        const linkedClu = districtClusterLookup[dk];
        bumpRow(
          ensureOverviewBucket(ovDistricts, dk, l.district_name, {
            state_name: l.state_name || '',
            cluster_name: l.cluster_name || linkedClu?.cluster_name || '',
            cluster_code: linkedClu?.cluster_code || ''
          })
        );
        const cluName = l.cluster_name || linkedClu?.cluster_name || '';
        if (cluName) {
          bumpRow(ensureOverviewBucket(ovClusters, norm(cluName), cluName, { state_name: l.state_name || '', district_names: [] }));
        }
      } else if (l.cluster_name) {
        bumpRow(ensureOverviewBucket(ovClusters, norm(l.cluster_name), l.cluster_name, { state_name: l.state_name || '', district_names: [] }));
      }
    }

    const withConvRate = (row) => ({
      ...row,
      conversion_ratio: pct(row.converted_leads || 0, row.unique_leads || 0)
    });

    res.json({
      success: true,
      data: {
        summary: {
          total_leads: totalLeads,
          total_subgroups: subgroupsCount,
          total_campaigns: campaigns.length,
          completed_campaigns: campaignStatusCounts.completed,
          campaign_status_counts: campaignStatusCounts,
          active_clusters_count: liveClusters.length,
          emails_sent: sent,
          emails_delivered: delivered,
          unique_opens: opens,
          unique_clicks: clicks,
          open_rate: pct(opens, delivered),
          click_rate: pct(clicks, delivered),
          pending_followups: pendingFollowups,
          franchisee_converted: franchiseConversions,
          epc_registered: epcRegistrations,
          epc_buyer_leads: orderLeadCount,
          commercial_orders: orderConversions.length,
          total_revenue_inr: Math.round(totalOrderRevenue * 100) / 100,
          total_converted_kw: Math.round(totalKw * 100) / 100,
          unique_converted_leads: uniqueConvertedLeads,
          overall_conversion_ratio: pct(uniqueConvertedLeads, totalLeads)
        },
        segment_counts: segmentCounts,
        top_states: topStates,
        geo_overview: {
          states: Array.from(ovStates.values()).map(withConvRate).sort((a, b) => b.unique_leads - a.unique_leads || b.cluster_count - a.cluster_count),
          districts: Array.from(ovDistricts.values()).map(withConvRate).sort((a, b) => b.unique_leads - a.unique_leads),
          clusters: Array.from(ovClusters.values()).map(withConvRate).sort((a, b) => b.unique_leads - a.unique_leads),
          cluster_masters: liveClusters,
          district_cluster_map: districtClusterLookup
        },
        recent_campaigns: campaigns.slice(0, 15),
        recent_leads: recentLeads
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getSegmentDashboard = async (req, res) => {
  try {
    const { segmentKey } = req.params;
    if (!VALID_PRIMARY_SEGMENTS.includes(segmentKey)) {
      return res.status(400).json({ success: false, message: 'Invalid primary segment key.' });
    }
    if (req.query.sync === 'true') await syncLiveConversions().catch(() => { });

    const cacheKey = `seg_${segmentKey}_${JSON.stringify(req.query || {})}`;
    if (req.query.sync !== 'true' && req.query.refresh !== 'true') {
      const cached = leadSegmentCache.get(cacheKey);
      if (cached) return res.json(cached);
    }

    const filter = buildLeadFilterQuery({
      ...req.query,
      primary_segment_key: segmentKey,
      scope: 'lead_marketing'
    });
    const [rawLeads, liveClusters] = await Promise.all([
      LeadMaster.find(filter)
        .select('lead_id company_name contact_person mobile_number email state_name district_name cluster_name cluster_code primary_segment_key secondary_segment_key subgroup_names group_names group_ids lead_source lead_status gst_number milestones created_at')
        .sort({ created_at: -1 })
        .lean(),
      FranchiseeCluster
        ? FranchiseeCluster.find({ deleted_at: null, is_active: true })
          .select('_id state_name status cluster_name cluster_code district_names color_code')
          .sort({ cluster_name: 1 })
          .lean()
          .catch(() => [])
        : []
    ]);

    const leadIds = rawLeads.map((l) => l._id);
    const leadByIdStr = new Map();
    const leadIdsByEmail = new Map();
    const leadIdsByPhone = new Map();
    for (const l of rawLeads) {
      const idStr = String(l._id);
      leadByIdStr.set(idStr, l);
      const em = normToken(l.email);
      if (em) {
        if (!leadIdsByEmail.has(em)) leadIdsByEmail.set(em, new Set());
        leadIdsByEmail.get(em).add(idStr);
      }
      const ph = phone10Of(l.mobile_number);
      if (ph) {
        if (!leadIdsByPhone.has(ph)) leadIdsByPhone.set(ph, new Set());
        leadIdsByPhone.get(ph).add(idStr);
      }
    }

    const [lmRecipients, allLmCampaigns, mcCampaigns] = await Promise.all([
      leadIds.length > 0
        ? LeadCampaignRecipient.find({ lead_id: { $in: leadIds } })
            .select('campaign_id lead_id status sent_at')
            .lean()
            .catch(() => [])
        : [],
      LeadCampaign.find({ deleted_at: null })
        .select('_id campaign_code campaign_name channel status target_primary_segments target_group_ids target_group_names sent_count started_at completed_at created_at')
        .lean()
        .catch(() => []),
      MarketingCampaign
        ? MarketingCampaign.find({
            panel: 'lead_marketing',
            $or: [
              { status: { $in: ['running', 'completed', 'paused'] } },
              { run_count: { $gt: 0 } },
              { 'stats.messages_sent': { $gt: 0 } }
            ]
          })
            .select('_id campaign_code campaign_name campaign_type status run_count last_run_at group_ids group_names state_names cluster_names district_names cluster_codes recipients.lead_id recipients.email recipients.phone recipients.status recipients.sent_at stats.messages_sent created_at')
            .lean()
            .catch(() => [])
        : []
    ]);

    const lmRecCampaignIds = new Set(lmRecipients.map((r) => String(r.campaign_id)));
    const lmCampaignById = new Map();
    for (const c of allLmCampaigns) {
      const cIdStr = String(c._id);
      const wasRun =
        ['running', 'completed', 'paused', 'failed'].includes(c.status) ||
        Number(c.sent_count || 0) > 0 ||
        Boolean(c.started_at) ||
        lmRecCampaignIds.has(cIdStr);
      if (wasRun) {
        lmCampaignById.set(cIdStr, c);
      }
    }

    // Track campaigns touching each lead (union of LeadCampaign & MarketingCampaign)
    const leadCampaignMap = new Map(); // leadIdStr -> Map<campKey, summaryObj>
    const segmentCampaignMap = new Map(); // campKey -> summaryObj
    const campLeadCounts = new Map(); // campKey -> Set<leadIdStr>
    const campExplicitGroupTokens = new Map(); // campKey -> { names: Set<lower>, ids: Set<str>, primarySegments: Set<str>|null }

    const registerCampaignSummary = (campKey, summary, explicitGroups = null) => {
      if (!segmentCampaignMap.has(campKey)) {
        segmentCampaignMap.set(campKey, summary);
      }
      if (explicitGroups) {
        campExplicitGroupTokens.set(campKey, explicitGroups);
      }
    };

    const linkLeadToCampaign = (leadIdStr, campKey) => {
      if (!leadByIdStr.has(leadIdStr) || !segmentCampaignMap.has(campKey)) return;
      if (!leadCampaignMap.has(leadIdStr)) leadCampaignMap.set(leadIdStr, new Map());
      leadCampaignMap.get(leadIdStr).set(campKey, segmentCampaignMap.get(campKey));
      if (!campLeadCounts.has(campKey)) campLeadCounts.set(campKey, new Set());
      campLeadCounts.get(campKey).add(leadIdStr);
    };

    for (const [cIdStr, c] of lmCampaignById.entries()) {
      const campKey = `lm:${cIdStr}`;
      const pSegs = Array.isArray(c.target_primary_segments) && c.target_primary_segments.length > 0
        ? new Set(c.target_primary_segments)
        : null;
      registerCampaignSummary(
        campKey,
        {
          _id: cIdStr,
          campaign_key: campKey,
          campaign_code: c.campaign_code || '',
          campaign_name: c.campaign_name || 'Lead Campaign',
          source: 'lead_campaign',
          channel: c.channel || 'email',
          status: c.status || 'completed',
          run_count: 1,
          last_run_at: c.completed_at || c.started_at || c.created_at || null
        },
        {
          names: new Set((c.target_group_names || []).map(normToken).filter(Boolean)),
          ids: new Set((c.target_group_ids || []).map(String).filter(Boolean)),
          primarySegments: pSegs
        }
      );
    }

    for (const r of lmRecipients) {
      const campKey = `lm:${String(r.campaign_id)}`;
      if (!segmentCampaignMap.has(campKey)) continue;
      if (r.status === 'skipped_unsubscribed' || (r.status === 'queued' && !r.sent_at)) continue;
      linkLeadToCampaign(String(r.lead_id), campKey);
    }

    for (const mc of mcCampaigns) {
      const mcIdStr = String(mc._id);
      const campKey = `mc:${mcIdStr}`;
      registerCampaignSummary(
        campKey,
        {
          _id: mcIdStr,
          campaign_key: campKey,
          campaign_code: mc.campaign_code || '',
          campaign_name: mc.campaign_name || 'Campaign',
          source: 'marketing_wizard',
          channel: mc.campaign_type || 'both',
          status: mc.status || 'completed',
          run_count: Math.max(1, Number(mc.run_count || 0)),
          last_run_at: mc.last_run_at || mc.created_at || null
        },
        {
          names: new Set((mc.group_names || []).map(normToken).filter(Boolean)),
          ids: new Set((mc.group_ids || []).map(String).filter(Boolean)),
          primarySegments: null
        }
      );

      for (const r of Array.isArray(mc.recipients) ? mc.recipients : []) {
        if (!r) continue;
        if (r.status === 'skipped_unsubscribed' || r.status === 'unsubscribed') continue;
        if (r.status === 'queued' && !r.sent_at) continue;

        const matchedIds = new Set();
        const rLeadId = r.lead_id ? String(r.lead_id) : '';
        if (rLeadId && leadByIdStr.has(rLeadId)) {
          matchedIds.add(rLeadId);
        } else {
          const rEmail = normToken(r.email);
          if (rEmail && leadIdsByEmail.has(rEmail)) {
            for (const lid of leadIdsByEmail.get(rEmail)) matchedIds.add(lid);
          } else {
            const rPhone = phone10Of(r.phone);
            if (rPhone && leadIdsByPhone.has(rPhone)) {
              for (const lid of leadIdsByPhone.get(rPhone)) matchedIds.add(lid);
            }
          }
        }
        for (const lid of matchedIds) {
          linkLeadToCampaign(lid, campKey);
        }
      }
    }

    let withCampaignCount = 0;
    let withoutCampaignCount = 0;
    let loginSignupCount = 0;
    let gstinCount = 0;
    let buyCount = 0;
    let convertedAnyCount = 0;
    let convertedAfterCampaignCount = 0;

    const distinctStates = new Set();
    let stateWiseLeadsCount = 0;
    const distinctClusters = new Set();
    let clusterWiseLeadsCount = 0;
    const secondarySegmentMap = new Map();

    const enrichedLeads = rawLeads.map((l) => {
      const idStr = String(l._id);
      const touchedCampMap = leadCampaignMap.get(idStr);
      const touchedCampaigns = touchedCampMap ? Array.from(touchedCampMap.values()) : [];
      const hasCampaign = touchedCampaigns.length > 0;
      if (hasCampaign) withCampaignCount += 1;
      else withoutCampaignCount += 1;

      const isLoginOrSignup = Boolean(
        l.milestones?.epc_registered?.is_registered ||
        l.milestones?.franchisee_converted?.is_converted
      );
      const isGstin = Boolean(l.milestones?.epc_registered?.gst_verified === true);
      const isBuy = Boolean(l.milestones?.epc_sales_converted?.has_order);
      const isConvertedAny = isLoginOrSignup || isGstin || isBuy || l.lead_status === 'Converted';

      if (isLoginOrSignup) loginSignupCount += 1;
      if (isGstin) gstinCount += 1;
      if (isBuy) buyCount += 1;
      if (isConvertedAny) {
        convertedAnyCount += 1;
        if (hasCampaign) convertedAfterCampaignCount += 1;
      }

      const stName = String(l.state_name || '').trim();
      if (stName) {
        distinctStates.add(stName.toLowerCase());
        stateWiseLeadsCount += 1;
      }
      const clName = String(l.cluster_name || '').trim();
      if (clName) {
        distinctClusters.add(clName.toLowerCase());
        clusterWiseLeadsCount += 1;
      }

      const gNames = Array.isArray(l.group_names) ? l.group_names.filter(Boolean) : [];
      const gIds = Array.isArray(l.group_ids) ? l.group_ids : [];
      gNames.forEach((gName, idx) => {
        const cleanName = String(gName).trim();
        if (!cleanName) return;
        const key = cleanName.toLowerCase();
        if (!secondarySegmentMap.has(key)) {
          secondarySegmentMap.set(key, {
            name: cleanName,
            group_id: gIds[idx] ? String(gIds[idx]) : cleanName,
            count: 0,
            with_campaign: 0,
            converted: 0,
            states: new Set(),
            clusters: new Set(),
            campaignMatchedLeads: new Map() // campKey -> Set<leadIdStr>
          });
        }
        const entry = secondarySegmentMap.get(key);
        entry.count += 1;
        if (hasCampaign) entry.with_campaign += 1;
        if (isConvertedAny) entry.converted += 1;
        if (stName) entry.states.add(stName);
        if (clName) entry.clusters.add(clName);
        for (const cSum of touchedCampaigns) {
          if (!entry.campaignMatchedLeads.has(cSum.campaign_key)) {
            entry.campaignMatchedLeads.set(cSum.campaign_key, new Set());
          }
          entry.campaignMatchedLeads.get(cSum.campaign_key).add(idStr);
        }
      });

      return {
        ...l,
        has_campaign: hasCampaign,
        campaign_ids: touchedCampaigns.map((c) => c.campaign_key),
        campaign_count: touchedCampaigns.length,
        campaigns: touchedCampaigns
          .slice()
          .sort((a, b) => new Date(b.last_run_at || 0) - new Date(a.last_run_at || 0))
          .slice(0, 10)
          .map((c) => ({
            _id: c._id,
            campaign_key: c.campaign_key,
            campaign_code: c.campaign_code,
            campaign_name: c.campaign_name,
            source: c.source,
            channel: c.channel,
            status: c.status,
            run_count: c.run_count,
            last_run_at: c.last_run_at
          })),
        is_converted_any: isConvertedAny,
        conversion_flags: {
          login_signup: isLoginOrSignup,
          gstin: isGstin,
          buy: isBuy
        }
      };
    });

    // Also include campaigns that explicitly targeted a group (by group_names / group_ids)
    for (const [campKey, exp] of campExplicitGroupTokens.entries()) {
      if (exp.primarySegments && !exp.primarySegments.has(segmentKey)) continue;
      for (const [gKey, entry] of secondarySegmentMap.entries()) {
        const gIdStr = String(entry.group_id || '');
        if (exp.names.has(gKey) || (gIdStr && exp.ids.has(gIdStr))) {
          if (!entry.campaignMatchedLeads.has(campKey)) {
            entry.campaignMatchedLeads.set(campKey, new Set());
          }
        }
      }
    }

    let visibleLeads = enrichedLeads;
    if (req.query.campaign_filter === 'with_campaign') {
      visibleLeads = enrichedLeads.filter((l) => l.has_campaign);
    } else if (req.query.campaign_filter === 'without_campaign') {
      visibleLeads = enrichedLeads.filter((l) => !l.has_campaign);
    } else if (req.query.conversion_filter === 'converted') {
      visibleLeads = enrichedLeads.filter((l) => l.is_converted_any);
    }

    const totalLeads = enrichedLeads.length;
    const conversionRatio = withCampaignCount > 0
      ? Math.round((convertedAfterCampaignCount / withCampaignCount) * 1000) / 10
      : (totalLeads > 0 ? Math.round((convertedAnyCount / totalLeads) * 1000) / 10 : 0);

    const distinctSegmentCampaignKeys = new Set();
    const secondarySegments = Array.from(secondarySegmentMap.values())
      .map((entry) => {
        const campaigns = Array.from(entry.campaignMatchedLeads.entries())
          .map(([campKey, matchedSet]) => {
            const metaInfo = segmentCampaignMap.get(campKey);
            if (!metaInfo) return null;
            distinctSegmentCampaignKeys.add(campKey);
            return {
              ...metaInfo,
              matched_leads_count: matchedSet.size
            };
          })
          .filter(Boolean)
          .sort((a, b) => new Date(b.last_run_at || 0) - new Date(a.last_run_at || 0));

        const campaignRunsTotal = campaigns.reduce((sum, c) => sum + Math.max(1, Number(c.run_count || 1)), 0);
        return {
          name: entry.name,
          group_id: entry.group_id,
          count: entry.count,
          with_campaign: entry.with_campaign,
          converted: entry.converted,
          state_count: entry.states.size,
          cluster_count: entry.clusters.size,
          campaign_run_count: campaigns.length,
          campaign_runs_total: campaignRunsTotal,
          campaigns
        };
      })
      .sort((a, b) => b.count - a.count);

    // Count distinct campaigns touching any lead in this segment (even ungrouped)
    for (const [campKey, matchedSet] of campLeadCounts.entries()) {
      if (matchedSet.size > 0) distinctSegmentCampaignKeys.add(campKey);
    }

    const kpis = {
      total_leads: totalLeads,
      with_campaign_count: withCampaignCount,
      without_campaign_count: withoutCampaignCount,
      total_campaigns_run: distinctSegmentCampaignKeys.size,
      converted_leads_count: convertedAnyCount,
      converted_after_campaign_count: convertedAfterCampaignCount,
      conversion_ratio: conversionRatio,
      conversion_breakdown: {
        login_signup: loginSignupCount,
        gstin: gstinCount,
        buy: buyCount
      },
      total_groups_count: secondarySegments.length,
      cluster_wise_leads: {
        cluster_count: distinctClusters.size,
        lead_count: clusterWiseLeadsCount
      },
      state_wise_leads: {
        state_count: distinctStates.size,
        lead_count: stateWiseLeadsCount
      }
    };

    const responsePayload = {
      success: true,
      data: {
        segment_key: segmentKey,
        kpis,
        secondary_segments: secondarySegments,
        cluster_masters: liveClusters,
        leads: visibleLeads
      }
    };
    leadSegmentCache.set(cacheKey, responsePayload);
    res.json(responsePayload);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 2. Geographical Lead Map (Section 7: World -> India -> District -> Cluster, Unique Lead IDs)
 */
const getGeoLeadMap = async (req, res) => {
  try {
    const isEpcMarketingScope = req.query.scope === 'epc_marketing';
    const rawStateFilter = req.query.state_name && req.query.state_name !== 'ALL' ? String(req.query.state_name).trim() : '';
    const rawDistrictFilter = req.query.district_name && req.query.district_name !== 'ALL' ? String(req.query.district_name).trim() : '';
    const rawClusterFilter = req.query.cluster_name && req.query.cluster_name !== 'ALL' ? String(req.query.cluster_name).trim() : '';
    const hasNonGeoFilter = Boolean(
      (req.query.primary_segment_key && req.query.primary_segment_key !== 'ALL') ||
      req.query.subgroup_id ||
      (req.query.group && req.query.group !== 'ALL') ||
      (req.query.country_name && req.query.country_name !== 'ALL') ||
      (req.query.assigned_bde_id && req.query.assigned_bde_id !== 'ALL') ||
      (req.query.lead_status && req.query.lead_status !== 'ALL') ||
      (req.query.date_preset && req.query.date_preset !== 'all')
    );
    const hasGeoFilter = Boolean(rawStateFilter || rawDistrictFilter || rawClusterFilter);

    // Strip state/district/cluster from raw Mongo regex filter so comma-separated states
    // and leads mapped to a cluster via district_names / cluster_code are matched accurately.
    const dbQueryParams = { ...req.query, scope: isEpcMarketingScope ? 'epc_marketing' : 'lead_marketing' };
    delete dbQueryParams.state_name;
    delete dbQueryParams.district_name;
    delete dbQueryParams.cluster_name;

    const filter = isEpcMarketingScope
      ? null
      : buildLeadFilterQuery(dbQueryParams);
    const [rawLeads, clusters] = await Promise.all([
      isEpcMarketingScope
        ? fetchUnifiedPlatformEpcs(dbQueryParams)
        : LeadMaster.find(filter)
          .select('lead_id company_name contact_person email mobile_number country_name state_name district_name cluster_name cluster_code primary_segment_key subgroup_names lead_status is_active assigned_bde_name milestones created_at')
          .lean(),
      FranchiseeCluster
        ? FranchiseeCluster.find({ deleted_at: null, is_active: true })
          .select('_id cluster_name cluster_code state_name district_names status color_code')
          .sort({ cluster_name: 1 })
          .lean()
          .catch(() => [])
        : []
    ]);

    const normTok = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const stateFilterTok = rawStateFilter ? (cleanStateToken(rawStateFilter) || normTok(rawStateFilter)) : '';
    const districtFilterTok = rawDistrictFilter ? (cleanGeoToken(rawDistrictFilter) || normTok(rawDistrictFilter)) : '';
    const clusterFilterTok = rawClusterFilter ? (cleanGeoToken(rawClusterFilter) || normTok(rawClusterFilter)) : '';
    const clusterFilterNorm = rawClusterFilter ? normTok(rawClusterFilter) : '';

    const countryMap = new Map();
    const stateMap = new Map();
    const districtMap = new Map();
    const clusterMap = new Map();
    const districtClusterMap = {};
    const clusterByCodeOrName = new Map();

    const ensureBucket = (map, key, label, extra = {}) => {
      if (!label) return null;
      if (!map.has(key)) {
        map.set(key, {
          name: label,
          unique_leads: 0,
          franchisee_leads: 0,
          epc_signup_leads: 0,
          epc_sales_leads: 0,
          custom_segment: 0,
          active_leads: 0,
          inactive_leads: 0,
          registered_epcs: 0,
          converted_franchisees: 0,
          buyer_epcs: 0,
          subgroups: {},
          ...extra
        });
      }
      return map.get(key);
    };

    // Always build cluster & district lookup maps from ALL live clusters for accurate lead resolution,
    // but only seed empty UI buckets for clusters matching active filters.
    const allClustersFormatted = [];
    for (const clu of clusters) {
      const cTok = cleanGeoToken(clu.cluster_name) || normTok(clu.cluster_name);
      const cNorm = normTok(clu.cluster_name);
      const cCodeNorm = normTok(clu.cluster_code);
      const stTok = cleanStateToken(clu.state_name) || normTok(clu.state_name);
      clusterByCodeOrName.set(cTok, clu);
      if (cNorm) clusterByCodeOrName.set(cNorm, clu);
      if (cCodeNorm) clusterByCodeOrName.set(cCodeNorm, clu);

      allClustersFormatted.push({
        _id: clu._id,
        cluster_id: clu._id,
        name: clu.cluster_name,
        cluster_name: clu.cluster_name,
        cluster_code: clu.cluster_code,
        state_name: clu.state_name || '',
        district_names: clu.district_names || [],
        color_code: clu.color_code || '',
        status: clu.status || 'available'
      });

      const matchesStateSeed = !stateFilterTok || stTok === stateFilterTok;
      const matchesClusterSeed = !clusterFilterTok || cTok === clusterFilterTok || cNorm === clusterFilterNorm || (cCodeNorm && cCodeNorm === clusterFilterNorm);
      const shouldSeed = !hasNonGeoFilter && !districtFilterTok && matchesStateSeed && matchesClusterSeed;

      if (shouldSeed) {
        ensureBucket(clusterMap, cTok, clu.cluster_name, {
          cluster_id: clu._id,
          cluster_code: clu.cluster_code,
          color_code: clu.color_code || '',
          state_name: clu.state_name || '',
          status: clu.status || 'available',
          district_names: clu.district_names || []
        });
        if (clu.state_name) ensureBucket(stateMap, stTok || clu.state_name.toLowerCase(), clu.state_name);
      }

      for (const dn of clu.district_names || []) {
        const dTok = cleanGeoToken(dn) || normTok(dn);
        const dk = `${stTok}::${dTok}`;
        districtClusterMap[dk] = {
          cluster_id: clu._id,
          cluster_name: clu.cluster_name,
          cluster_code: clu.cluster_code,
          color_code: clu.color_code || '',
          status: clu.status || 'available',
          state_name: clu.state_name || ''
        };
        if (shouldSeed) {
          ensureBucket(districtMap, dk, dn, {
            state_name: clu.state_name || '',
            cluster_id: clu._id,
            cluster_name: clu.cluster_name,
            cluster_code: clu.cluster_code,
            color_code: clu.color_code || ''
          });
        }
      }
    }

    const bump = (map, key, label, lead, extra = {}) => {
      if (!label) return null;
      const entry = ensureBucket(map, key, label, extra);
      entry.unique_leads += 1;
      if (entry[lead.primary_segment_key] !== undefined) entry[lead.primary_segment_key] += 1;
      if (lead.is_active) entry.active_leads += 1;
      else entry.inactive_leads += 1;
      if (lead.milestones?.epc_registered?.is_registered) entry.registered_epcs += 1;
      if (lead.milestones?.franchisee_converted?.is_converted) entry.converted_franchisees += 1;
      if (lead.milestones?.epc_sales_converted?.has_order) entry.buyer_epcs += 1;
      for (const sg of lead.subgroup_names || []) {
        entry.subgroups[sg] = (entry.subgroups[sg] || 0) + 1;
      }
      return entry;
    };

    const leads = [];
    for (const l of rawLeads) {
      const stateParts = String(l.state_name || '').split(',').map((s) => s.trim()).filter(Boolean);
      const stateTokens = stateParts.map((s) => cleanStateToken(s) || normTok(s));
      const rawFirstState = stateParts[0] || '';
      const stTok = stateTokens[0] || '';
      const dTok = cleanGeoToken(l.district_name || '') || normTok(l.district_name || '');
      const dkNorm = `${stTok}::${dTok}`;
      const linkedClu =
        districtClusterMap[dkNorm] ||
        (l.cluster_code && clusterByCodeOrName.get(normTok(l.cluster_code))) ||
        (l.cluster_name && clusterByCodeOrName.get(cleanGeoToken(l.cluster_name))) ||
        (l.cluster_name && clusterByCodeOrName.get(normTok(l.cluster_name))) ||
        null;
      const resolvedClusterName = linkedClu?.cluster_name || l.cluster_name || '';
      const resolvedClusterCode = linkedClu?.cluster_code || l.cluster_code || '';
      const resolvedClusterTok = cleanGeoToken(resolvedClusterName) || normTok(resolvedClusterName);
      const resolvedClusterNorm = normTok(resolvedClusterName);
      const resolvedClusterCodeNorm = normTok(resolvedClusterCode);
      const linkedStateTok = linkedClu?.state_name ? (cleanStateToken(linkedClu.state_name) || normTok(linkedClu.state_name)) : '';

      // Apply geo filters accurately against resolved tokens
      if (stateFilterTok && !stateTokens.includes(stateFilterTok) && linkedStateTok !== stateFilterTok) {
        continue;
      }
      if (districtFilterTok && dTok !== districtFilterTok) {
        continue;
      }
      if (clusterFilterTok) {
        const matchesClu =
          resolvedClusterTok === clusterFilterTok ||
          resolvedClusterNorm === clusterFilterNorm ||
          (resolvedClusterCodeNorm && resolvedClusterCodeNorm === clusterFilterNorm);
        if (!matchesClu) continue;
      }

      leads.push({
        ...l,
        cluster_name: resolvedClusterName || l.cluster_name || '',
        cluster_code: resolvedClusterCode || l.cluster_code || ''
      });

      const cn = l.country_name || 'India';
      bump(countryMap, cn.toLowerCase(), cn, l);
      if (stateParts.length > 0) {
        for (const stName of stateParts) {
          const thisTok = cleanStateToken(stName) || normTok(stName);
          if (stateFilterTok && thisTok !== stateFilterTok) continue;
          bump(stateMap, thisTok || stName.toLowerCase(), stName, l);
        }
      } else if (linkedClu?.state_name) {
        bump(stateMap, linkedStateTok || linkedClu.state_name.toLowerCase(), linkedClu.state_name, l);
      }

      if (l.district_name && dTok) {
        const dk = `${stTok || linkedStateTok}::${dTok}`;
        const dEntry = bump(districtMap, dk, l.district_name, l, {
          state_name: linkedClu?.state_name || rawFirstState || l.state_name || '',
          cluster_id: linkedClu?.cluster_id || linkedClu?._id || null,
          cluster_name: resolvedClusterName,
          cluster_code: resolvedClusterCode,
          color_code: linkedClu?.color_code || ''
        });
        if (dEntry && resolvedClusterName && !dEntry.cluster_name) {
          dEntry.cluster_name = resolvedClusterName;
          dEntry.cluster_code = resolvedClusterCode;
          dEntry.cluster_id = linkedClu?.cluster_id || linkedClu?._id || null;
        }
      }
      if (resolvedClusterName) {
        const cKey = resolvedClusterTok || resolvedClusterNorm;
        const cEntry = bump(clusterMap, cKey, resolvedClusterName, l, {
          cluster_id: linkedClu?.cluster_id || linkedClu?._id || null,
          cluster_code: resolvedClusterCode,
          color_code: linkedClu?.color_code || '',
          state_name: linkedClu?.state_name || rawFirstState || l.state_name || ''
        });
        if (cEntry && !cEntry.state_name) cEntry.state_name = rawFirstState || l.state_name || '';
        if (cEntry && !cEntry.cluster_code && resolvedClusterCode) cEntry.cluster_code = resolvedClusterCode;
      }
    }

    const visibleClusterMasters = hasGeoFilter
      ? clusters.filter((clu) => {
        const cTok = cleanGeoToken(clu.cluster_name) || normTok(clu.cluster_name);
        const cNorm = normTok(clu.cluster_name);
        const cCodeNorm = normTok(clu.cluster_code);
        const stTok = cleanStateToken(clu.state_name) || normTok(clu.state_name);
        if (stateFilterTok && stTok !== stateFilterTok) return false;
        if (clusterFilterTok && cTok !== clusterFilterTok && cNorm !== clusterFilterNorm && cCodeNorm !== clusterFilterNorm) return false;
        return true;
      })
      : hasNonGeoFilter
        ? []
        : clusters;

    res.json({
      success: true,
      data: {
        total_unique_leads: leads.length,
        countries: Array.from(countryMap.values()).sort((a, b) => b.unique_leads - a.unique_leads),
        states: Array.from(stateMap.values()).sort((a, b) => b.unique_leads - a.unique_leads),
        districts: Array.from(districtMap.values()).sort((a, b) => b.unique_leads - a.unique_leads),
        clusters: Array.from(clusterMap.values()).sort((a, b) => b.unique_leads - a.unique_leads),
        all_clusters: allClustersFormatted,
        cluster_masters: visibleClusterMasters,
        district_cluster_map: districtClusterMap,
        filtered_leads: leads.slice(0, 500)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 3. Email Campaigns (Create, Audience Preview, Schedule/Launch, Test Send)
 */
const resolveCampaignTargetLeads = async (targeting = {}) => {
  const settings = await LeadMarketingSettings.findOne({ key: 'global' }).lean().catch(() => null);
  const enforceSuppress = settings?.email_sending_controls?.enforce_suppression_check !== false;

  const q = { deleted_at: null, is_active: true };
  if (enforceSuppress) q.is_unsubscribed = { $ne: true };

  if (Array.isArray(targeting.manual_lead_ids) && targeting.manual_lead_ids.length > 0) {
    const manualIds = targeting.manual_lead_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)));
    if (manualIds.length > 0) q._id = { $in: manualIds };
  } else {
    if (Array.isArray(targeting.target_primary_segments) && targeting.target_primary_segments.length > 0) {
      q.primary_segment_key = { $in: targeting.target_primary_segments };
    }
    if (Array.isArray(targeting.target_subgroup_ids) && targeting.target_subgroup_ids.length > 0) {
      const sIds = targeting.target_subgroup_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)));
      if (sIds.length > 0) q.subgroup_ids = { $in: sIds };
    }
    const groupOr = [];
    if (Array.isArray(targeting.target_group_ids) && targeting.target_group_ids.length > 0) {
      const gIds = targeting.target_group_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)));
      if (gIds.length > 0) groupOr.push({ group_ids: { $in: gIds } });
    }
    if (Array.isArray(targeting.target_group_names) && targeting.target_group_names.length > 0) {
      const gNames = targeting.target_group_names.map((n) => String(n).trim()).filter(Boolean);
      if (gNames.length > 0) {
        groupOr.push({
          group_names: { $in: gNames.map((n) => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) }
        });
      }
    }
    if (groupOr.length > 0) {
      q.$and = [...(q.$and || []), { $or: groupOr }];
    }
    if (Array.isArray(targeting.country_names) && targeting.country_names.length > 0) {
      q.country_name = { $in: targeting.country_names };
    }
    if (Array.isArray(targeting.state_names) && targeting.state_names.length > 0) {
      q.state_name = { $in: targeting.state_names };
    }
    if (Array.isArray(targeting.district_names) && targeting.district_names.length > 0) {
      q.district_name = { $in: targeting.district_names };
    }
    if (Array.isArray(targeting.cluster_names) && targeting.cluster_names.length > 0) {
      q.cluster_name = { $in: targeting.cluster_names };
    }
    if (Array.isArray(targeting.target_lead_statuses) && targeting.target_lead_statuses.length > 0) {
      q.lead_status = { $in: targeting.target_lead_statuses };
    }
    if (Array.isArray(targeting.target_bde_ids) && targeting.target_bde_ids.length > 0) {
      const bIds = targeting.target_bde_ids.filter((id) => mongoose.Types.ObjectId.isValid(String(id))).map((id) => new mongoose.Types.ObjectId(String(id)));
      if (bIds.length > 0) q.assigned_bde_id = { $in: bIds };
    }
  }

  const candidates = await LeadMaster.find(q).lean();
  const channel = targeting.channel || 'email';
  const unsubDocs =
    enforceSuppress && MarketingUnsubscribe
      ? await MarketingUnsubscribe.find({ is_active: { $ne: false } }).select('email phone').lean()
      : [];
  const unsubEmailSet = new Set(unsubDocs.map((u) => normalizeEmail(u.email)).filter(Boolean));
  const unsubPhoneSet = new Set(
    unsubDocs.map((u) => String(u.phone || '').replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10)
  );

  const eligible = [];
  const seenEmails = new Set();
  const seenPhones = new Set();
  let suppressedSkipped = 0;
  let noEmailSkipped = 0;
  let noPhoneSkipped = 0;
  let duplicateSkipped = 0;

  for (const lead of candidates) {
    const em = normalizeEmail(lead.email);
    const hasEmail = Boolean(em && em.includes('@'));
    const ph10 = String(lead.mobile_normalized || lead.mobile_number || '').replace(/\D/g, '').slice(-10);
    const hasPhone = ph10.length === 10;

    if (channel === 'email') {
      if (!hasEmail) {
        noEmailSkipped += 1;
        continue;
      }
      if (unsubEmailSet.has(em)) {
        suppressedSkipped += 1;
        continue;
      }
      if (seenEmails.has(em)) {
        duplicateSkipped += 1;
        continue;
      }
      seenEmails.add(em);
    } else if (channel === 'whatsapp') {
      if (!hasPhone) {
        noPhoneSkipped += 1;
        continue;
      }
      if (lead.wa_opted_out || unsubPhoneSet.has(ph10)) {
        suppressedSkipped += 1;
        continue;
      }
      if (seenPhones.has(ph10)) {
        duplicateSkipped += 1;
        continue;
      }
      seenPhones.add(ph10);
    } else {
      // 'both': keep lead if at least one active, non-suppressed channel exists
      const emailOk = hasEmail && !unsubEmailSet.has(em);
      const phoneOk = hasPhone && !lead.wa_opted_out && !unsubPhoneSet.has(ph10);
      if (!hasEmail && !hasPhone) {
        noEmailSkipped += 1;
        continue;
      }
      if (!emailOk && !phoneOk) {
        suppressedSkipped += 1;
        continue;
      }
      if ((emailOk && seenEmails.has(em)) || (phoneOk && seenPhones.has(ph10))) {
        duplicateSkipped += 1;
        continue;
      }
      if (emailOk) seenEmails.add(em);
      if (phoneOk) seenPhones.add(ph10);
    }
    eligible.push(lead);
  }

  return { eligible, suppressedSkipped, noEmailSkipped, noPhoneSkipped, duplicateSkipped };
};

const previewCampaignAudience = async (req, res) => {
  try {
    const result = await resolveCampaignTargetLeads(req.body || {});
    const emailEligibleCount = result.eligible.filter((l) => l.email && String(l.email).includes('@')).length;
    const waEligibleCount = result.eligible.filter((l) => {
      const ph = String(l.mobile_normalized || l.mobile_number || '').replace(/\D/g, '').slice(-10);
      return ph.length === 10 && !l.wa_opted_out;
    }).length;
    res.json({
      success: true,
      data: {
        eligible_count: result.eligible.length,
        suppressed_skipped: result.suppressedSkipped,
        duplicates_skipped: result.duplicateSkipped || 0,
        no_email_skipped: result.noEmailSkipped,
        no_phone_skipped: result.noPhoneSkipped || 0,
        email_eligible_count: emailEligibleCount,
        wa_eligible_count: waEligibleCount,
        sample: result.eligible.slice(0, 40)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const listCampaigns = async (req, res) => {
  try {
    const campaigns = await LeadCampaign.find({ deleted_at: null })
      .populate('email_sender_id', 'name email_provider from_email from_name')
      .sort({ created_at: -1 })
      .lean();
    res.json({ success: true, data: campaigns });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const executeLeadCampaignDispatch = async (campaignId) => {
  const campaign = await LeadCampaign.findById(campaignId);
  if (!campaign || campaign.deleted_at) throw new Error('Campaign not found');

  campaign.status = 'running';
  campaign.started_at = campaign.started_at || new Date();
  campaign.paused_at = null;
  campaign.cancelled_at = null;
  await campaign.save();

  sendAdminNotification({
    title: `Lead Campaign Started: ${campaign.campaign_name}`,
    message: `Lead Marketing campaign "${campaign.campaign_name}" (${campaign.campaign_code}) is now running.`,
    category: 'marketing',
    priority: 'normal',
    action_url: '/lead-marketing-panel/campaigns',
    metadata: { panel: 'lead_marketing', event: 'campaign_started', campaign_id: String(campaign._id), campaign_code: campaign.campaign_code }
  }).catch(() => { });

  const { eligible } = await resolveCampaignTargetLeads(campaign.toObject());
  const channel = campaign.channel || 'email';
  const sender = campaign.email_sender_id
    ? await MarketingSender.findById(campaign.email_sender_id).lean()
    : await MarketingSender.findOne({ type: 'email', is_active: true }).sort({ is_default: -1 }).lean();

  if (channel === 'email' || channel === 'both') {
    const QuotaService = require('../../email-management/services/quota.service');
    const qCheck = await QuotaService.checkPanelQuotaAvailable(
      sender?.email_provider || 'resend',
      'lead_marketing',
      1
    );
    if (!qCheck.allowed) {
      const qErr = new Error(qCheck.message || 'Lead Marketing email quota exhausted.');
      qErr.code = 'PANEL_QUOTA_EXHAUSTED';
      qErr.statusCode = 403;
      qErr.quota = { ...qCheck, channel: 'email' };
      throw qErr;
    }
  }
  if (channel === 'whatsapp' || channel === 'both') {
    const QuotaService = require('../../email-management/services/quota.service');
    const waCheck = await QuotaService.checkWhatsAppPanelQuotaAvailable('lead_marketing', 1);
    if (!waCheck.allowed) {
      const qErr = new Error(waCheck.message || 'Lead Marketing WhatsApp quota exhausted.');
      qErr.code = 'PANEL_QUOTA_EXHAUSTED';
      qErr.statusCode = 403;
      qErr.quota = { ...waCheck, channel: 'whatsapp' };
      throw qErr;
    }
  }
  const waSender = (channel === 'whatsapp' || channel === 'both')
    ? (campaign.whatsapp_sender_id
      ? await MarketingSender.findById(campaign.whatsapp_sender_id).lean()
      : await MarketingSender.findOne({ type: 'whatsapp', status: { $in: ['active', 'connected'] } }).sort({ is_default: -1 }).lean())
    : null;
  const waTemplate = (channel === 'whatsapp' || channel === 'both') && campaign.whatsapp_template_id
    ? await MarketingTemplate.findById(campaign.whatsapp_template_id).lean()
    : null;

  const settings = await LeadMarketingSettings.findOne({ key: 'global' }).lean().catch(() => null);
  const ratePerMin = Number(settings?.email_sending_controls?.rate_per_minute || 60);
  const delayMs = Math.max(50, Math.min(2000, Math.floor(60000 / Math.max(1, ratePerMin))));

  const apiBase = process.env.PUBLIC_BACKEND_URL || process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`;

  // Batch-fetch existing recipients once to avoid N+1 per-lead queries
  const existingRecList = await LeadCampaignRecipient.find({ campaign_id: campaign._id })
    .select('lead_id status tracking_token')
    .lean();
  const existingRecMap = new Map(existingRecList.map((r) => [String(r.lead_id), r]));

  const onboardingFlags = parseOnboardingChecklistConfig(campaign.step3_payload);
  const bdeLookup = onboardingFlags.isBdeEnabled ? await buildBdeLookup() : null;

  for (let idx = 0; idx < eligible.length; idx += 1) {
    const lead = eligible[idx];
    if (idx % 10 === 0) {
      const liveCampaignState = await LeadCampaign.findById(campaign._id).select('status').lean();
      if (!liveCampaignState || ['paused', 'cancelled', 'draft'].includes(liveCampaignState.status)) {
        await recalculateCampaignStats(campaign._id);
        return await LeadCampaign.findById(campaign._id);
      }
    }

    const existingRec = existingRecMap.get(String(lead._id));
    if (existingRec && ['sent', 'delivered'].includes(existingRec.status)) continue;

    const token = existingRec?.tracking_token || crypto.randomBytes(12).toString('hex');
    const recipient = await LeadCampaignRecipient.findOneAndUpdate(
      { campaign_id: campaign._id, lead_id: lead._id },
      {
        $setOnInsert: {
          campaign_id: campaign._id,
          lead_id: lead._id,
          lead_code: lead.lead_id,
          company_name: lead.company_name,
          contact_person: lead.contact_person || lead.company_name,
          email: lead.email || '',
          phone: lead.mobile_normalized || lead.mobile_number || '',
          primary_segment_key: lead.primary_segment_key,
          subgroup_names: lead.subgroup_names || [],
          country_name: lead.country_name || 'India',
          state_name: lead.state_name || '',
          district_name: lead.district_name || '',
          cluster_name: lead.cluster_name || '',
          assigned_bde_id: lead.assigned_bde_id || null,
          tracking_token: token
        }
      },
      { upsert: true, new: true }
    );

    const trackingUrl = `${apiBase}/admin-api/lead-marketing/track/click/${token}?dest=${encodeURIComponent(campaign.landing_page_url || 'https://solarkits.in')}`;
    const unsubscribeUrl = `${apiBase}/admin-api/lead-marketing/track/unsubscribe/${token}`;
    const openPixel = `<img src="${apiBase}/admin-api/lead-marketing/track/open/${token}" width="1" height="1" style="display:none;border:0;" alt="" />`;

    const bdeInfo =
      onboardingFlags.isBdeEnabled && bdeLookup
        ? bdeLookup.resolveRecipientBde({
          assigned_bde_id: lead.assigned_bde_id,
          state_name: lead.state_name,
          district_name: lead.district_name
        })
        : null;

    if (onboardingFlags.isBdeEnabled && bdeInfo && !lead.assigned_bde_id) {
      LeadMaster.updateOne(
        { _id: lead._id, assigned_bde_id: null },
        { $set: { assigned_bde_id: bdeInfo.bde_id, assigned_bde_name: bdeInfo.bde_name } }
      ).catch(() => { });
    }

    const vars = {
      name: lead.contact_person || lead.company_name,
      company_name: lead.company_name,
      lead_id: lead.lead_id,
      state: lead.state_name || '',
      district: lead.district_name || '',
      cluster: lead.cluster_name || '',
      tracking_url: trackingUrl,
      unsubscribe_url: unsubscribeUrl,
      ...(onboardingFlags.isKycEnabled ? { kyc_verification_link: onboardingFlags.kycVerificationUrl } : {}),
      ...(bdeInfo
        ? {
          bde_name: bdeInfo.bde_name,
          bde_phone: bdeInfo.bde_phone,
          bde_email: bdeInfo.bde_email
        }
        : {})
    };

    const hasEmail = Boolean(lead.email && String(lead.email).includes('@'));
    const cleanPhone10 = String(lead.mobile_normalized || lead.mobile_number || '').replace(/\D/g, '').slice(-10);

    let sendRes = null;
    if ((channel === 'email' || channel === 'both') && hasEmail) {
      const renderedSubject = emailService.interpolate(campaign.subject || campaign.campaign_name, vars);
      const baseHtml = emailService.interpolate(campaign.html_content || `<p>${campaign.preview_text || campaign.campaign_name}</p>`, vars);
      let renderedHtml = injectOnboardingStep3Blocks(baseHtml, {
        ...onboardingFlags,
        bdeInfo
      });
      renderedHtml = renderedHtml.includes('</body>') ? renderedHtml.replace('</body>', `${openPixel}</body>`) : `${renderedHtml}${openPixel}`;

      sendRes = sender
        ? await emailService.sendEmail({
          senderId: sender._id,
          to: lead.email,
          subject: renderedSubject,
          htmlContent: renderedHtml,
          unsubscribeUrl,
          variables: vars
        })
        : { success: false, error: 'No active email sender configured in Email Settings' };

      if (sendRes?.success) {
        const QuotaService = require('../../email-management/services/quota.service');
        QuotaService.incrementPanelUsage(sender?.email_provider || 'resend', 'lead_marketing', 1).catch(() => { });
      }
    }

    let waRes = null;
    if ((channel === 'whatsapp' || channel === 'both') && cleanPhone10.length === 10 && !lead.wa_opted_out) {
      const tplName = waTemplate?.wa_template_name || campaign.wa_template_name;
      if (tplName) {
        const resolvedTpl = await whatsappService.resolveRegionalTemplateVersion({
          baseTemplate: waTemplate,
          templateName: tplName,
          defaultLanguage: waTemplate?.language || campaign.wa_template_language || 'en_US',
          stateName: lead.state_name || '',
          waLanguageMode: campaign.wa_language_mode || 'fixed',
          stateLanguageMap: campaign.wa_state_language_map || {}
        });
        waRes = await whatsappService.sendTemplateMessage({
          senderId: waSender?._id || campaign.whatsapp_sender_id || null,
          to: cleanPhone10,
          templateName: resolvedTpl.templateName,
          language: resolvedTpl.language,
          components: whatsappService.buildWhatsAppComponents(resolvedTpl.template || waTemplate, vars),
          campaignId: campaign._id,
          templateId: resolvedTpl.template?._id || waTemplate?._id || null,
          leadId: lead._id,
          recipientName: lead.contact_person || lead.company_name,
          sourceType: 'campaign'
        });
      } else {
        const waBody = emailService.interpolate(
          campaign.whatsapp_body_override || waTemplate?.body_text || `Hello {{name}}, check out SolarKits: {{tracking_url}}`,
          vars
        );
        waRes = await whatsappService.sendTextMessage({
          senderId: waSender?._id || campaign.whatsapp_sender_id || null,
          to: cleanPhone10,
          text: waBody,
          campaignId: campaign._id,
          leadId: lead._id,
          recipientName: lead.contact_person || lead.company_name,
          sourceType: 'campaign'
        });
      }
    }

    const emailOk = Boolean(sendRes?.success);
    const waOk = Boolean(waRes?.success);
    const anyOk = emailOk || waOk;

    if (anyOk) {
      await LeadCampaignRecipient.updateOne(
        { _id: recipient._id },
        {
          $set: {
            status: emailOk ? 'delivered' : 'sent',
            provider_message_id: sendRes?.messageId || null,
            sent_at: new Date(),
            delivered_at: emailOk ? new Date() : null,
            ...(waRes ? {
              wa_status: waOk ? (waRes.simulated ? 'simulated' : 'sent') : 'failed',
              wa_message_id: waRes.messageId || null,
              wa_error: waOk ? null : (waRes.error || 'WhatsApp dispatch error')
            } : {})
          }
        }
      );
      const eventDocs = [];
      if (emailOk) {
        eventDocs.push(
          { campaign_id: campaign._id, recipient_id: recipient._id, lead_id: lead._id, event_type: 'sent' },
          { campaign_id: campaign._id, recipient_id: recipient._id, lead_id: lead._id, event_type: 'delivered' }
        );
      }
      if (waOk) {
        eventDocs.push({ campaign_id: campaign._id, recipient_id: recipient._id, lead_id: lead._id, event_type: 'whatsapp_sent' });
        if (!emailOk) {
          eventDocs.push({ campaign_id: campaign._id, recipient_id: recipient._id, lead_id: lead._id, event_type: 'sent' });
        }
      }
      if (eventDocs.length > 0) {
        await LeadCampaignEmailEvent.insertMany(eventDocs);
      }
      await LeadActivity.create({
        lead_id: lead._id,
        lead_code: lead.lead_id,
        activity_type: waOk && !emailOk ? 'whatsapp_sent' : 'email_sent',
        campaign_id: campaign._id,
        notes: `${channel.toUpperCase()} sent via campaign "${campaign.campaign_name}" (${campaign.campaign_code}).`,
        actor_name: campaign.campaign_owner_name || 'Admin'
      }).catch(() => { });
    } else {
      const errParts = [];
      if (sendRes && !sendRes.success) errParts.push(`Email: ${sendRes.error || 'Dispatch error'}`);
      if (waRes && !waRes.success) errParts.push(`WhatsApp: ${waRes.error || 'Dispatch error'}`);
      await LeadCampaignRecipient.updateOne(
        { _id: recipient._id },
        {
          $set: {
            status: 'failed',
            error_message: errParts.join(' | ') || 'Dispatch error',
            ...(waRes ? { wa_status: 'failed', wa_error: waRes.error || 'WhatsApp dispatch error' } : {})
          }
        }
      );
      if (waRes && !waRes.success) {
        await LeadCampaignEmailEvent.create({
          campaign_id: campaign._id,
          recipient_id: recipient._id,
          lead_id: lead._id,
          event_type: 'whatsapp_failed'
        }).catch(() => { });
      }
    }

    if (eligible.length > 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  const finalCheck = await LeadCampaign.findById(campaign._id).select('status').lean();
  if (finalCheck && finalCheck.status === 'running') {
    campaign.status = 'completed';
    campaign.completed_at = new Date();
    await campaign.save();
    await recalculateCampaignStats(campaign._id);
    const completedFresh = await LeadCampaign.findById(campaign._id).lean();
    sendAdminNotification({
      title: `Lead Campaign Completed: ${campaign.campaign_name}`,
      message: `Lead campaign "${campaign.campaign_name}" (${campaign.campaign_code}) completed. Sent: ${completedFresh?.sent_count || 0}, Delivered: ${completedFresh?.delivered_count || 0}.`,
      category: 'marketing',
      priority: 'normal',
      action_url: '/lead-marketing-panel/campaigns',
      metadata: { panel: 'lead_marketing', event: 'campaign_completed', campaign_id: String(campaign._id), campaign_code: campaign.campaign_code }
    }).catch(() => { });
  } else {
    await recalculateCampaignStats(campaign._id);
  }
  return await LeadCampaign.findById(campaign._id);
};

const createLeadCampaign = async (req, res) => {
  try {
    const b = req.body || {};
    const channel = ['email', 'whatsapp', 'both'].includes(b.channel) ? b.channel : 'email';
    if (!b.campaign_name) {
      return res.status(400).json({ success: false, message: 'Campaign Name is required.' });
    }
    if (channel !== 'whatsapp' && !b.subject) {
      return res.status(400).json({ success: false, message: 'Email Subject is required for Email/Both campaigns.' });
    }
    if (channel !== 'email' && !b.whatsapp_template_id && !b.wa_template_name && !b.whatsapp_body_override) {
      return res.status(400).json({ success: false, message: 'Select a WhatsApp Template or provide a message body.' });
    }

    const code = await generateUniqueCode(LeadCampaign, 'campaign_code', 'LCMP');
    const preview = await resolveCampaignTargetLeads({ ...b, channel });

    const campaign = await LeadCampaign.create({
      campaign_code: code,
      campaign_name: String(b.campaign_name).trim(),
      channel,
      purpose_id: String(b.purpose_id || '').trim(),
      campaign_objective: b.campaign_objective || '',
      campaign_category: b.campaign_category || '',
      target_primary_segments: Array.isArray(b.target_primary_segments) ? b.target_primary_segments : [],
      target_subgroup_ids: Array.isArray(b.target_subgroup_ids) ? b.target_subgroup_ids : [],
      target_group_ids: Array.isArray(b.target_group_ids) ? b.target_group_ids : [],
      target_group_names: Array.isArray(b.target_group_names) ? b.target_group_names : [],
      country_names: Array.isArray(b.country_names) ? b.country_names : [],
      state_names: Array.isArray(b.state_names) ? b.state_names : [],
      district_names: Array.isArray(b.district_names) ? b.district_names : [],
      cluster_ids: Array.isArray(b.cluster_ids) ? b.cluster_ids : [],
      cluster_names: Array.isArray(b.cluster_names) ? b.cluster_names : [],
      target_lead_statuses: Array.isArray(b.target_lead_statuses) ? b.target_lead_statuses : [],
      target_bde_ids: Array.isArray(b.target_bde_ids) ? b.target_bde_ids : [],
      manual_lead_ids: Array.isArray(b.manual_lead_ids) ? b.manual_lead_ids : [],
      email_sender_id: mongoose.Types.ObjectId.isValid(String(b.email_sender_id || '')) ? b.email_sender_id : null,
      email_template_id: mongoose.Types.ObjectId.isValid(String(b.email_template_id || '')) ? b.email_template_id : null,
      whatsapp_sender_id: mongoose.Types.ObjectId.isValid(String(b.whatsapp_sender_id || '')) ? b.whatsapp_sender_id : null,
      whatsapp_template_id: mongoose.Types.ObjectId.isValid(String(b.whatsapp_template_id || '')) ? b.whatsapp_template_id : null,
      wa_template_name: String(b.wa_template_name || '').trim(),
      wa_template_language: String(b.wa_template_language || 'en').trim(),
      wa_language_mode: b.wa_language_mode === 'region_mapped' ? 'region_mapped' : 'fixed',
      wa_state_language_map: b.wa_state_language_map && typeof b.wa_state_language_map === 'object' ? b.wa_state_language_map : {},
      whatsapp_body_override: String(b.whatsapp_body_override || '').trim(),
      subject: String(b.subject || '').trim(),
      preview_text: b.preview_text || '',
      html_content: b.html_content || '',
      cta_text: b.cta_text || '',
      landing_page_url: b.landing_page_url || '',
      cta_buttons: Array.isArray(b.cta_buttons) ? b.cta_buttons : [],
      selected_kit_ids: Array.isArray(b.selected_kit_ids) ? b.selected_kit_ids : [],
      coupon_offer_id: mongoose.Types.ObjectId.isValid(String(b.coupon_offer_id || '')) ? b.coupon_offer_id : null,
      coupon_code: String(b.coupon_code || '').trim(),
      step3_payload: b.step3_payload || {},
      blocks_json: b.blocks_json || null,
      schedule_mode: b.schedule_mode || 'draft',
      scheduled_at: b.scheduled_at ? new Date(b.scheduled_at) : null,
      attribution_window_days: Number(b.attribution_window_days || 30),
      campaign_owner_id: req.user?._id || null,
      campaign_owner_name: b.campaign_owner_name || req.user?.name || 'Admin',
      status: b.schedule_mode === 'scheduled' ? 'scheduled' : 'draft',
      total_target_leads: preview.eligible.length
    });

    const segMapDocs = [];
    for (const segKey of campaign.target_primary_segments || []) {
      segMapDocs.push({ campaign_id: campaign._id, primary_segment_key: segKey });
    }
    if (segMapDocs.length > 0) {
      await LeadCampaignSegmentMapping.insertMany(segMapDocs).catch(() => { });
    }

    sendAdminNotification({
      title: `Lead Campaign Created: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} created "${campaign.campaign_name}" (${campaign.campaign_code}) targeting ${preview.eligible.length} leads [${campaign.status}].`,
      category: 'marketing',
      priority: 'normal',
      action_url: '/lead-marketing-panel/campaigns',
      metadata: { panel: 'lead_marketing', event: 'campaign_created', campaign_id: String(campaign._id), campaign_code: campaign.campaign_code }
    }).catch(() => { });

    if (b.schedule_mode === 'immediate' || b.launch_immediately === true) {
      executeLeadCampaignDispatch(campaign._id).catch((err) => {
        console.error('Lead campaign async dispatch error:', err.message);
      });
    } else if (b.schedule_mode === 'scheduled' && campaign.scheduled_at) {
      const waitMs = campaign.scheduled_at.getTime() - Date.now();
      if (waitMs > 0 && waitMs < 7 * 86400000) {
        setTimeout(() => executeLeadCampaignDispatch(campaign._id).catch(() => { }), waitMs);
      }
    }

    await logAudit(req, { action: 'CREATE_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Created campaign "${campaign.campaign_name}" (${preview.eligible.length} leads)` });
    res.status(201).json({ success: true, data: campaign });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateLeadCampaign = async (req, res) => {
  try {
    const existing = await LeadCampaign.findById(req.params.id);
    if (!existing || existing.deleted_at) return res.status(404).json({ success: false, message: 'Campaign not found' });
    if (existing.status === 'running') {
      return res.status(400).json({ success: false, message: 'Cannot edit a running campaign. Pause it first.' });
    }

    const b = req.body || {};
    const channel = ['email', 'whatsapp', 'both'].includes(b.channel) ? b.channel : (existing.channel || 'email');
    if (!b.campaign_name) {
      return res.status(400).json({ success: false, message: 'Campaign Name is required.' });
    }
    if (channel !== 'whatsapp' && !b.subject) {
      return res.status(400).json({ success: false, message: 'Email Subject is required for Email/Both campaigns.' });
    }

    const preview = await resolveCampaignTargetLeads({ ...b, channel });
    const nextStatus = b.schedule_mode === 'scheduled' ? 'scheduled' : 'draft';

    const campaign = await LeadCampaign.findByIdAndUpdate(
      existing._id,
      {
        $set: {
          campaign_name: String(b.campaign_name).trim(),
          channel,
          purpose_id: String(b.purpose_id ?? existing.purpose_id ?? '').trim(),
          campaign_objective: b.campaign_objective || existing.campaign_objective,
          campaign_category: b.campaign_category || existing.campaign_category,
          target_primary_segments: Array.isArray(b.target_primary_segments) ? b.target_primary_segments : [],
          target_subgroup_ids: Array.isArray(b.target_subgroup_ids) ? b.target_subgroup_ids : [],
          target_group_ids: Array.isArray(b.target_group_ids) ? b.target_group_ids : [],
          target_group_names: Array.isArray(b.target_group_names) ? b.target_group_names : [],
          country_names: Array.isArray(b.country_names) ? b.country_names : [],
          state_names: Array.isArray(b.state_names) ? b.state_names : [],
          district_names: Array.isArray(b.district_names) ? b.district_names : [],
          cluster_ids: Array.isArray(b.cluster_ids) ? b.cluster_ids : [],
          cluster_names: Array.isArray(b.cluster_names) ? b.cluster_names : [],
          target_lead_statuses: Array.isArray(b.target_lead_statuses) ? b.target_lead_statuses : [],
          target_bde_ids: Array.isArray(b.target_bde_ids) ? b.target_bde_ids : [],
          manual_lead_ids: Array.isArray(b.manual_lead_ids) ? b.manual_lead_ids : [],
          email_sender_id: mongoose.Types.ObjectId.isValid(String(b.email_sender_id || '')) ? b.email_sender_id : null,
          email_template_id: mongoose.Types.ObjectId.isValid(String(b.email_template_id || '')) ? b.email_template_id : null,
          whatsapp_sender_id: mongoose.Types.ObjectId.isValid(String(b.whatsapp_sender_id || '')) ? b.whatsapp_sender_id : null,
          whatsapp_template_id: mongoose.Types.ObjectId.isValid(String(b.whatsapp_template_id || '')) ? b.whatsapp_template_id : null,
          wa_template_name: String(b.wa_template_name ?? existing.wa_template_name ?? '').trim(),
          wa_template_language: String(b.wa_template_language ?? existing.wa_template_language ?? 'en').trim(),
          wa_language_mode: b.wa_language_mode === 'region_mapped' ? 'region_mapped' : (existing.wa_language_mode || 'fixed'),
          wa_state_language_map: b.wa_state_language_map !== undefined ? b.wa_state_language_map : (existing.wa_state_language_map || {}),
          whatsapp_body_override: String(b.whatsapp_body_override ?? existing.whatsapp_body_override ?? '').trim(),
          subject: String(b.subject || '').trim(),
          preview_text: b.preview_text || '',
          html_content: b.html_content || '',
          cta_text: b.cta_text ?? existing.cta_text ?? '',
          landing_page_url: b.landing_page_url ?? existing.landing_page_url ?? '',
          cta_buttons: Array.isArray(b.cta_buttons) ? b.cta_buttons : (existing.cta_buttons || []),
          selected_kit_ids: Array.isArray(b.selected_kit_ids) ? b.selected_kit_ids : (existing.selected_kit_ids || []),
          coupon_offer_id: mongoose.Types.ObjectId.isValid(String(b.coupon_offer_id || '')) ? b.coupon_offer_id : null,
          coupon_code: b.coupon_code !== undefined ? String(b.coupon_code || '').trim() : (existing.coupon_code || ''),
          step3_payload: b.step3_payload !== undefined ? b.step3_payload : (existing.step3_payload || {}),
          blocks_json: b.blocks_json || null,
          schedule_mode: b.schedule_mode || 'draft',
          scheduled_at: b.scheduled_at ? new Date(b.scheduled_at) : null,
          attribution_window_days: Number(b.attribution_window_days || 30),
          campaign_owner_name: b.campaign_owner_name || existing.campaign_owner_name || 'Admin',
          status: nextStatus,
          paused_at: null,
          cancelled_at: null,
          total_target_leads: preview.eligible.length
        }
      },
      { new: true }
    ).lean();

    await LeadCampaignSegmentMapping.deleteMany({ campaign_id: campaign._id });
    const segMapDocs = (campaign.target_primary_segments || []).map((segKey) => ({
      campaign_id: campaign._id,
      primary_segment_key: segKey
    }));
    if (segMapDocs.length > 0) {
      await LeadCampaignSegmentMapping.insertMany(segMapDocs).catch(() => { });
    }

    if (b.schedule_mode === 'immediate' || b.launch_immediately === true) {
      executeLeadCampaignDispatch(campaign._id).catch((err) => {
        console.error('Lead campaign async dispatch error:', err.message);
      });
    } else if (b.schedule_mode === 'scheduled' && campaign.scheduled_at) {
      const waitMs = new Date(campaign.scheduled_at).getTime() - Date.now();
      if (waitMs > 0 && waitMs < 7 * 86400000) {
        setTimeout(() => executeLeadCampaignDispatch(campaign._id).catch(() => { }), waitMs);
      }
    }

    await logAudit(req, { action: 'UPDATE_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Updated campaign "${campaign.campaign_name}" (${preview.eligible.length} leads)` });
    res.json({ success: true, data: campaign, message: `Campaign "${campaign.campaign_name}" updated.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const launchCampaignNow = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findById(req.params.id).lean();
    if (!campaign || campaign.deleted_at) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const updated = await executeLeadCampaignDispatch(campaign._id);
    await logAudit(req, { action: 'START_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Started campaign "${campaign.campaign_name}"` });
    res.json({ success: true, data: updated, message: `Campaign "${campaign.campaign_name}" started.` });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const resumeLeadCampaign = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findById(req.params.id).lean();
    if (!campaign || campaign.deleted_at) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const updated = await executeLeadCampaignDispatch(campaign._id);
    await logAudit(req, { action: 'RESUME_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Resumed campaign "${campaign.campaign_name}"` });
    res.json({ success: true, data: updated, message: `Campaign "${campaign.campaign_name}" resumed.` });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const pauseLeadCampaign = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findOneAndUpdate(
      { _id: req.params.id, deleted_at: null, status: { $in: ['running', 'scheduled'] } },
      { $set: { status: 'paused', paused_at: new Date() } },
      { new: true }
    ).lean();
    if (!campaign) return res.status(400).json({ success: false, message: 'Only running or scheduled campaigns can be paused.' });
    await logAudit(req, { action: 'PAUSE_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Paused campaign "${campaign.campaign_name}"` });
    sendAdminNotification({
      title: `Lead Campaign Paused: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} paused Lead Marketing campaign "${campaign.campaign_name}" (${campaign.campaign_code}).`,
      category: 'marketing',
      priority: 'normal',
      action_url: '/lead-marketing-panel/campaigns',
      metadata: { panel: 'lead_marketing', event: 'campaign_paused', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, data: campaign, message: 'Lead campaign paused.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const cancelLeadCampaign = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findOneAndUpdate(
      { _id: req.params.id, deleted_at: null, status: { $in: ['draft', 'scheduled', 'running', 'paused'] } },
      { $set: { status: 'cancelled', cancelled_at: new Date(), completed_at: new Date() } },
      { new: true }
    ).lean();
    if (!campaign) return res.status(400).json({ success: false, message: 'Campaign already completed or stopped/cancelled.' });
    await logAudit(req, { action: 'CANCEL_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Stopped/Cancelled campaign "${campaign.campaign_name}"` });
    sendAdminNotification({
      title: `Lead Campaign Stopped/Cancelled: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} stopped Lead Marketing campaign "${campaign.campaign_name}" (${campaign.campaign_code}).`,
      category: 'marketing',
      priority: 'high',
      action_url: '/lead-marketing-panel/campaigns',
      metadata: { panel: 'lead_marketing', event: 'campaign_cancelled', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, data: campaign, message: 'Lead campaign stopped/cancelled.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const draftLeadCampaign = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findOneAndUpdate(
      { _id: req.params.id, deleted_at: null },
      { $set: { status: 'draft', paused_at: null, cancelled_at: null } },
      { new: true }
    ).lean();
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    await logAudit(req, { action: 'DRAFT_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Moved campaign "${campaign.campaign_name}" to Draft` });
    sendAdminNotification({
      title: `Lead Campaign Saved as Draft: ${campaign.campaign_name}`,
      message: `${req.user?.name || 'Admin'} moved Lead campaign "${campaign.campaign_name}" (${campaign.campaign_code}) to Draft.`,
      category: 'marketing',
      priority: 'normal',
      action_url: '/lead-marketing-panel/campaigns',
      metadata: { panel: 'lead_marketing', event: 'campaign_drafted', campaign_id: String(campaign._id) }
    }).catch(() => { });
    res.json({ success: true, data: campaign, message: 'Lead campaign moved to Draft.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const rerunLeadCampaign = async (req, res) => {
  try {
    const campaign = await LeadCampaign.findById(req.params.id).lean();
    if (!campaign || campaign.deleted_at) return res.status(404).json({ success: false, message: 'Campaign not found' });
    await LeadCampaignRecipient.deleteMany({ campaign_id: campaign._id });
    await LeadCampaign.updateOne(
      { _id: campaign._id },
      { $set: { status: 'draft', sent_count: 0, delivered_count: 0, failed_count: 0, paused_at: null, cancelled_at: null, completed_at: null } }
    );
    await logAudit(req, { action: 'RERUN_CAMPAIGN', entity_type: 'lm_campaigns', entity_id: campaign.campaign_code, summary: `Reran campaign "${campaign.campaign_name}"` });
    const updated = await executeLeadCampaignDispatch(campaign._id);
    res.json({ success: true, data: updated, message: `Campaign "${campaign.campaign_name}" rerun dispatched.` });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || undefined,
      quota: error.quota || undefined,
      message: error.message
    });
  }
};

const testLeadEmail = async (req, res) => {
  try {
    const {
      channel = 'email',
      to,
      test_phone,
      subject = 'SolarKits Lead Marketing Test',
      html_content = '<p>Test message</p>',
      email_sender_id,
      whatsapp_sender_id,
      whatsapp_template_id,
      wa_template_name,
      wa_template_language = 'en',
      whatsapp_body_override
    } = req.body || {};

    if (channel === 'whatsapp' || (test_phone && !to)) {
      const targetPhone = String(test_phone || to || '').trim();
      if (!targetPhone) return res.status(400).json({ success: false, message: 'Recipient test phone number required.' });
      const waTpl = whatsapp_template_id ? await MarketingTemplate.findById(whatsapp_template_id).lean() : null;
      const tplName = waTpl?.wa_template_name || wa_template_name;
      let waResult;
      if (tplName) {
        waResult = await whatsappService.sendTemplateMessage({
          senderId: whatsapp_sender_id || null,
          to: targetPhone,
          templateName: tplName,
          language: waTpl?.language || wa_template_language || 'en',
          components: whatsappService.buildWhatsAppComponents(waTpl, {
            name: 'Test Lead',
            company_name: 'SolarKits Test',
            state: 'Gujarat',
            tracking_url: 'https://solarkits.in'
          }),
          allowInactiveSender: true,
          sourceType: 'campaign_test'
        });
      } else {
        waResult = await whatsappService.sendTextMessage({
          senderId: whatsapp_sender_id || null,
          to: targetPhone,
          text: whatsapp_body_override || waTpl?.body_text || 'SolarKits Lead Marketing - WhatsApp Test Message',
          allowInactiveSender: true,
          sourceType: 'campaign_test'
        });
      }
      return res.status(waResult.success ? 200 : 400).json(waResult);
    }

    if (!to) return res.status(400).json({ success: false, message: 'Recipient test email required.' });
    const sender = email_sender_id
      ? await MarketingSender.findById(email_sender_id).lean()
      : await MarketingSender.findOne({ type: 'email', is_active: true }).sort({ is_default: -1 }).lean();
    if (!sender) {
      return res.status(400).json({ success: false, message: 'No active Email Sender configured. Configure one in EPC Marketing Email Settings first.' });
    }
    const result = await emailService.sendEmail({
      senderId: sender._id,
      to,
      subject,
      htmlContent: html_content
    });
    res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4. Public Tracking, Bot-Prefetch Heuristics, Unsubscribe & Webhook Handlers (FRD 16.2)
 */
const isSuspectedPrefetchUa = (ua = '') => {
  const s = String(ua || '').toLowerCase();
  return s.includes('googleimageproxy') || s.includes('apple') || s.includes('barracuda') || s.includes('mimecast') || s.includes('proofpoint');
};

const trackEmailOpen = async (req, res) => {
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, no-cache, must-revalidate' });
  res.send(TRANSPARENT_GIF_BUFFER);
  try {
    const recipient = await LeadCampaignRecipient.findOne({ tracking_token: req.params.token });
    if (!recipient) return;
    const isBot = isSuspectedPrefetchUa(req.headers['user-agent']);
    const now = new Date();
    recipient.first_opened_at = recipient.first_opened_at || now;
    recipient.last_opened_at = now;
    recipient.open_count = (recipient.open_count || 0) + 1;
    if (isBot) recipient.suspected_bot_open = true;
    await recipient.save();
    await LeadCampaignEmailEvent.create({
      campaign_id: recipient.campaign_id,
      recipient_id: recipient._id,
      lead_id: recipient.lead_id,
      event_type: 'open',
      is_suspected_bot_prefetch: isBot,
      ip_address: req.ip,
      user_agent: req.headers['user-agent'] || ''
    });
    await recalculateCampaignStats(recipient.campaign_id);
  } catch {
    // non-fatal
  }
};

const trackEmailClick = async (req, res) => {
  const dest = req.query.dest || 'https://solarkits.in';
  try {
    const recipient = await LeadCampaignRecipient.findOne({ tracking_token: req.params.token });
    if (recipient) {
      const now = new Date();
      recipient.first_clicked_at = recipient.first_clicked_at || now;
      recipient.last_clicked_at = now;
      recipient.click_count = (recipient.click_count || 0) + 1;
      await recipient.save();
      await LeadCampaignEmailEvent.create({
        campaign_id: recipient.campaign_id,
        recipient_id: recipient._id,
        lead_id: recipient.lead_id,
        event_type: 'click',
        link_url: dest,
        is_suspected_bot_prefetch: isSuspectedPrefetchUa(req.headers['user-agent']),
        ip_address: req.ip,
        user_agent: req.headers['user-agent'] || ''
      });
      await recalculateCampaignStats(recipient.campaign_id);
    }
  } catch {
    // non-fatal
  }
  return res.redirect(dest);
};

const trackLeadUnsubscribe = async (req, res) => {
  try {
    const recipient = await LeadCampaignRecipient.findOne({ tracking_token: req.params.token });
    if (recipient) {
      recipient.unsubscribed_at = new Date();
      await recipient.save();
      await LeadMaster.updateOne(
        { _id: recipient.lead_id },
        { $set: { is_unsubscribed: true, unsubscribed_at: new Date(), lead_status: 'Unsubscribed' } }
      );
      if (MarketingUnsubscribe && recipient.email) {
        await MarketingUnsubscribe.findOneAndUpdate(
          { email: normalizeEmail(recipient.email) },
          { $set: { email: normalizeEmail(recipient.email), is_active: true, source: 'email_footer_click', unsubscribed_at: new Date() } },
          { upsert: true }
        );
      }
      await LeadCampaignEmailEvent.create({
        campaign_id: recipient.campaign_id,
        recipient_id: recipient._id,
        lead_id: recipient.lead_id,
        event_type: 'unsubscribe'
      });
      await recalculateCampaignStats(recipient.campaign_id);
    }
    res.send('<html><body style="font-family:Arial,sans-serif;text-align:center;padding:48px;"><h2>You have been unsubscribed from SolarKits email updates.</h2></body></html>');
  } catch (error) {
    res.status(500).send(error.message);
  }
};

const recordManualOrWebhookEvent = async (req, res) => {
  try {
    const { campaign_id, lead_id, event_type = 'inquiry', link_url = null } = req.body || {};
    const recipient = await LeadCampaignRecipient.findOne({ campaign_id, lead_id });
    if (recipient) {
      const now = new Date();
      if (event_type === 'inquiry') recipient.inquired_at = recipient.inquired_at || now;
      if (event_type === 'quote') recipient.quoted_at = recipient.quoted_at || now;
      if (event_type === 'bounced') {
        recipient.status = 'bounced';
        recipient.bounced_at = now;
      }
      await recipient.save();
      await LeadCampaignEmailEvent.create({
        campaign_id,
        recipient_id: recipient._id,
        lead_id,
        event_type,
        link_url,
        raw_payload: req.body
      });
      await recalculateCampaignStats(campaign_id);
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 5. Individual Campaign Analytics + Geo Map + Funnel (FRD Section 9)
 */
const getIndividualCampaignAnalytics = async (req, res) => {
  try {
    if (req.query.sync === 'true') await syncLiveConversions().catch(() => { });

    const campaignId = req.params.id;
    const campaign = await LeadCampaign.findById(campaignId).lean();
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });

    const recQuery = { campaign_id: campaign._id };
    if (req.query.primary_segment_key) recQuery.primary_segment_key = req.query.primary_segment_key;
    if (req.query.country_name && req.query.country_name !== 'ALL') recQuery.country_name = req.query.country_name;
    if (req.query.state_name && req.query.state_name !== 'ALL') recQuery.state_name = req.query.state_name;
    if (req.query.district_name && req.query.district_name !== 'ALL') recQuery.district_name = req.query.district_name;
    if (req.query.cluster_name && req.query.cluster_name !== 'ALL') recQuery.cluster_name = req.query.cluster_name;

    const recipients = await LeadCampaignRecipient.find(recQuery).lean();
    const leadIds = recipients.map((r) => r.lead_id);
    const conversions = await LeadConversion.find({
      lead_id: { $in: leadIds },
      $or: [{ last_touch_campaign_id: campaign._id }, { first_touch_campaign_id: campaign._id }]
    }).lean();

    const uniqueConvLeadSet = new Set(conversions.map((c) => String(c.lead_id)));
    const targetLeads = recipients.length;
    const sent = recipients.filter((r) => ['sent', 'delivered'].includes(r.status) || r.sent_at).length;
    const delivered = recipients.filter((r) => r.status === 'delivered' || r.delivered_at).length;
    const bounced = recipients.filter((r) => r.status === 'bounced' || r.bounced_at).length;
    const uniqueOpens = recipients.filter((r) => r.first_opened_at).length;
    const suspectedBotOpens = recipients.filter((r) => r.suspected_bot_open).length;
    const uniqueClicks = recipients.filter((r) => r.first_clicked_at).length;
    const unsubscribed = recipients.filter((r) => r.unsubscribed_at).length;
    const inquiries = recipients.filter((r) => r.inquired_at).length;
    const quotations = recipients.filter((r) => r.quoted_at).length;
    const convertedLeads = uniqueConvLeadSet.size;

    const countryMap = new Map();
    const stateMap = new Map();
    const districtMap = new Map();
    const clusterMap = new Map();

    for (const r of recipients) {
      const isConv = uniqueConvLeadSet.has(String(r.lead_id));
      const cName = r.country_name || 'India';
      if (!countryMap.has(cName)) countryMap.set(cName, { name: cName, targeted: 0, delivered: 0, opens: 0, clicks: 0, converted: 0 });
      const ce = countryMap.get(cName);
      ce.targeted += 1;
      if (r.delivered_at) ce.delivered += 1;
      if (r.first_opened_at) ce.opens += 1;
      if (r.first_clicked_at) ce.clicks += 1;
      if (isConv) ce.converted += 1;

      if (r.state_name) {
        if (!stateMap.has(r.state_name)) stateMap.set(r.state_name, { name: r.state_name, targeted: 0, delivered: 0, opens: 0, clicks: 0, inquiries: 0, converted: 0 });
        const se = stateMap.get(r.state_name);
        se.targeted += 1;
        if (r.delivered_at) se.delivered += 1;
        if (r.first_opened_at) se.opens += 1;
        if (r.first_clicked_at) se.clicks += 1;
        if (r.inquired_at) se.inquiries += 1;
        if (isConv) se.converted += 1;
      }

      if (r.district_name) {
        const dk = `${r.state_name || ''}::${r.district_name}`;
        if (!districtMap.has(dk)) districtMap.set(dk, { name: r.district_name, state_name: r.state_name || '', targeted: 0, inquiries: 0, converted: 0 });
        const de = districtMap.get(dk);
        de.targeted += 1;
        if (r.inquired_at) de.inquiries += 1;
        if (isConv) de.converted += 1;
      }

      if (r.cluster_name) {
        if (!clusterMap.has(r.cluster_name)) clusterMap.set(r.cluster_name, { name: r.cluster_name, targeted: 0, orders: 0, revenue_inr: 0 });
        clusterMap.get(r.cluster_name).targeted += 1;
      }
    }

    for (const c of conversions) {
      if (c.conversion_type === 'epc_commercial_order' && c.cluster_name && clusterMap.has(c.cluster_name)) {
        const cl = clusterMap.get(c.cluster_name);
        cl.orders += 1;
        cl.revenue_inr += Number(c.order_value_inr || 0);
      }
    }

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
          suspected_bot_opens: suspectedBotOpens,
          unique_clicks: uniqueClicks,
          unsubscribed,
          inquiries,
          quotations,
          converted_leads: convertedLeads,
          delivery_rate: pct(delivered, sent),
          open_rate: pct(uniqueOpens, delivered),
          click_rate: pct(uniqueClicks, delivered),
          inquiry_rate: pct(inquiries, targetLeads),
          conversion_ratio: pct(convertedLeads, targetLeads)
        },
        funnel: [
          { stage: 'Eligible Leads', count: targetLeads },
          { stage: 'Delivered', count: delivered },
          { stage: 'Unique Opens', count: uniqueOpens },
          { stage: 'Unique Clicks', count: uniqueClicks },
          { stage: 'Inquiries', count: inquiries },
          { stage: 'Quotations', count: quotations },
          { stage: 'Converted Leads', count: convertedLeads }
        ],
        geo: {
          countries: Array.from(countryMap.values()),
          states: Array.from(stateMap.values()),
          districts: Array.from(districtMap.values()),
          clusters: Array.from(clusterMap.values())
        },
        recipients: recipients.slice(0, 200),
        attributed_conversions: conversions
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 6. Overall Combined Conversion & Attribution Dashboard (Section 10 & 13)
 */
const getOverallConversionDashboard = async (req, res) => {
  try {
    if (req.query.sync === 'true') await syncLiveConversions().catch(() => { });

    const settings = await LeadMarketingSettings.findOne({ key: 'global' }).lean();
    const attributionModel = req.query.attribution_model || settings?.attribution_config?.default_model || 'last_touch';
    const segmentFilter = req.query.primary_segment_key && VALID_PRIMARY_SEGMENTS.includes(req.query.primary_segment_key)
      ? req.query.primary_segment_key
      : null;

    const dateRange = buildDateRangeFilter(req.query.date_preset, req.query.start_date, req.query.end_date);
    const leadMatch = { deleted_at: null };
    if (segmentFilter) leadMatch.primary_segment_key = segmentFilter;
    if (dateRange) leadMatch.created_at = dateRange;

    const convMatch = {};
    if (segmentFilter) convMatch.primary_segment_key = segmentFilter;
    if (dateRange) convMatch.converted_at = dateRange;

    const recMatch = {};
    if (segmentFilter) recMatch.primary_segment_key = segmentFilter;
    if (dateRange) recMatch.created_at = dateRange;

    const [leads, subgroups, campaigns, recipients, conversions] = await Promise.all([
      LeadMaster.find(leadMatch).lean(),
      LeadSubgroup.countDocuments({ deleted_at: null, is_active: true }),
      LeadCampaign.find({ deleted_at: null, ...(dateRange ? { created_at: dateRange } : {}) }).lean(),
      LeadCampaignRecipient.find(recMatch).lean(),
      LeadConversion.find(convMatch).lean()
    ]);

    const attrField = attributionModel === 'first_touch' ? 'first_touch_campaign_id' : 'last_touch_campaign_id';

    // Anti-double counting per unique Lead ID
    const uniqueEligibleLeadIds = new Set(leads.map((l) => String(l._id)));
    const uniqueConvertedLeadIds = new Set(conversions.map((c) => String(c.lead_id)));

    const totalSent = recipients.filter((r) => r.sent_at || ['sent', 'delivered'].includes(r.status)).length;
    const totalDelivered = recipients.filter((r) => r.delivered_at || r.status === 'delivered').length;
    const uniqueEngagedLeadIds = new Set(recipients.filter((r) => r.first_opened_at || r.first_clicked_at).map((r) => String(r.lead_id)));
    const totalInquiries = recipients.filter((r) => r.inquired_at).length;
    const totalQuotations = recipients.filter((r) => r.quoted_at).length;

    const orders = conversions.filter((c) => c.conversion_type === 'epc_commercial_order');
    const totalRevenueInr = orders.reduce((a, o) => a + Number(o.order_value_inr || 0), 0);
    const totalConvertedKw = orders.reduce((a, o) => a + Number(o.order_capacity_kw || 0), 0);

    // 3-Segment Comparison Table (FRD Section 10.2)
    const comparison = VALID_PRIMARY_SEGMENTS.map((segKey) => {
      const segLeads = leads.filter((l) => l.primary_segment_key === segKey);
      const segRecs = recipients.filter((r) => r.primary_segment_key === segKey);
      const segConvs = conversions.filter((c) => {
        if (c.primary_segment_key !== segKey) return false;
        if (segKey === 'franchisee_leads') return c.conversion_type === 'franchisee_converted';
        if (segKey === 'epc_signup_leads') return c.conversion_type === 'epc_registered';
        return c.conversion_type === 'epc_commercial_order';
      });
      const uniqueConverted = new Set(segConvs.map((c) => String(c.lead_id))).size;
      const campaignsTargeting = campaigns.filter((cm) => (cm.target_primary_segments || []).includes(segKey)).length;

      return {
        primary_segment_key: segKey,
        total_leads: segLeads.length,
        campaigns_sent: campaignsTargeting,
        interested_leads: segLeads.filter((l) => ['Interested', 'Meeting Scheduled', 'Proposal Shared', 'Quotation Shared'].includes(l.lead_status)).length,
        followups: segLeads.filter((l) => Boolean(l.last_followup_at)).length || segRecs.filter((r) => r.inquired_at).length,
        converted_count: uniqueConverted,
        conversion_label: segKey === 'franchisee_leads' ? 'Franchisees' : segKey === 'epc_signup_leads' ? 'EPC Registrations' : 'Buyers',
        conversion_ratio: pct(uniqueConverted, segLeads.length)
      };
    });

    // Attributed Campaign Leaderboard under active First-Touch / Last-Touch model
    const campaignAttribution = campaigns.map((cm) => {
      const attConvs = conversions.filter((c) => c[attrField] && String(c[attrField]) === String(cm._id));
      const uniqueAttrLeads = new Set(attConvs.map((c) => String(c.lead_id))).size;
      const attrOrders = attConvs.filter((c) => c.conversion_type === 'epc_commercial_order');
      return {
        _id: cm._id,
        campaign_code: cm.campaign_code,
        campaign_name: cm.campaign_name,
        target_leads: cm.total_target_leads || 0,
        delivered: cm.delivered_count || 0,
        unique_opens: cm.unique_opens_count || 0,
        unique_clicks: cm.unique_clicks_count || 0,
        attributed_converted_leads: uniqueAttrLeads,
        attributed_orders: attrOrders.length,
        attributed_revenue_inr: attrOrders.reduce((a, o) => a + Number(o.order_value_inr || 0), 0),
        conversion_ratio: pct(uniqueAttrLeads, cm.total_target_leads || 0)
      };
    });

    // Geo aggregation (Unique leads + conversions by country/state)
    const stateGeoMap = new Map();
    const countryGeoMap = new Map();
    for (const l of leads) {
      const cn = l.country_name || 'India';
      if (!countryGeoMap.has(cn)) countryGeoMap.set(cn, { name: cn, leads: 0, converted: 0, revenue_inr: 0 });
      countryGeoMap.get(cn).leads += 1;
      if (uniqueConvertedLeadIds.has(String(l._id))) countryGeoMap.get(cn).converted += 1;

      if (l.state_name) {
        if (!stateGeoMap.has(l.state_name)) stateGeoMap.set(l.state_name, { name: l.state_name, leads: 0, converted: 0, revenue_inr: 0 });
        stateGeoMap.get(l.state_name).leads += 1;
        if (uniqueConvertedLeadIds.has(String(l._id))) stateGeoMap.get(l.state_name).converted += 1;
      }
    }
    for (const o of orders) {
      if (o.state_name && stateGeoMap.has(o.state_name)) stateGeoMap.get(o.state_name).revenue_inr += Number(o.order_value_inr || 0);
      if (o.country_name && countryGeoMap.has(o.country_name)) countryGeoMap.get(o.country_name).revenue_inr += Number(o.order_value_inr || 0);
    }

    res.json({
      success: true,
      data: {
        attribution_model: attributionModel,
        kpis: {
          total_unique_leads: uniqueEligibleLeadIds.size,
          total_subgroups: subgroups,
          total_campaigns_created: campaigns.length,
          total_campaigns_completed: campaigns.filter((c) => c.status === 'completed').length,
          total_emails_sent: totalSent,
          total_delivered: totalDelivered,
          total_unique_engagement: uniqueEngagedLeadIds.size,
          total_inquiries: totalInquiries,
          total_quotations: totalQuotations,
          total_unique_converted_leads: uniqueConvertedLeadIds.size,
          total_commercial_orders: orders.length,
          total_sales_value_inr: Math.round(totalRevenueInr * 100) / 100,
          total_converted_kw: Math.round(totalConvertedKw * 100) / 100,
          overall_conversion_ratio: pct(uniqueConvertedLeadIds.size, uniqueEligibleLeadIds.size)
        },
        segment_comparison: comparison,
        campaign_attribution: campaignAttribution,
        geo_comparison: {
          countries: Array.from(countryGeoMap.values()),
          states: Array.from(stateGeoMap.values())
        }
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 7. Build Report Rows & Export in Real Excel (.xlsx) or PDF (pdfkit) — FRD Section 15 (14 Reports)
 */
const buildReportDataset = async (reportType, query = {}) => {
  const filter = buildLeadFilterQuery(query);
  const dateRange = buildDateRangeFilter(query.date_preset, query.start_date, query.end_date);

  switch (reportType) {
    case 'lead_master':
    case 'segment_wise':
    case 'subgroup_wise':
    case 'geo_wise': {
      if (query.scope === 'epc_marketing') {
        const epcRows = await fetchUnifiedPlatformEpcs(query);
        return {
          title: `Solarkits EPC Report (${reportType.replace(/_/g, ' ').toUpperCase()})`,
          columns: ['Lead/EPC ID', 'Source', 'Company Name', 'Contact Person', 'Email', 'Mobile', 'GST Number', 'EPC Type', 'Country', 'State', 'Cluster', 'District', 'BDE', 'Status'],
          rows: epcRows.map((r) => [
            r.lead_id || '', r.source_label || 'Platform EPC', r.company_name || '', r.contact_person || '', r.email || '',
            `${r.country_code || '+91'} ${r.mobile_number || ''}`.trim(), r.gst_number || '', r.epc_type || 'Standard',
            r.country_name || 'India', r.state_name || '', r.cluster_name || '', r.district_name || '',
            r.assigned_bde_name || '', r.lead_status || 'Active'
          ])
        };
      }
      const rows = await LeadMaster.find(filter).sort({ created_at: -1 }).limit(50000).lean();
      return {
        title: `Solarkits Lead Report (${reportType.replace(/_/g, ' ').toUpperCase()})`,
        columns: ['Lead ID', 'Company Name', 'Contact Person', 'Email', 'Mobile', 'Primary Segment', 'Sub-Groups', 'Country', 'State', 'District', 'Cluster', 'BDE', 'Status', 'Lead Source', 'Created'],
        rows: rows.map((r) => [
          r.lead_id, r.company_name, r.contact_person || '', r.email || '', `${r.country_code || '+91'} ${r.mobile_number || ''}`.trim(),
          r.primary_segment_key, (r.subgroup_names || []).join(', '), r.country_name || '', r.state_name || '', r.district_name || '', r.cluster_name || '',
          r.assigned_bde_name || '', r.lead_status, r.lead_source, r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : ''
        ])
      };
    }
    case 'bde_allocation': {
      const rows = await LeadMaster.aggregate([
        { $match: filter },
        {
          $group: {
            _id: { bde: '$assigned_bde_name', seg: '$primary_segment_key' },
            leads: { $sum: 1 },
            converted: {
              $sum: {
                $cond: [
                  { $or: ['$milestones.franchisee_converted.is_converted', '$milestones.epc_registered.is_registered', '$milestones.epc_sales_converted.has_order'] },
                  1,
                  0
                ]
              }
            }
          }
        }
      ]);
      return {
        title: 'BDE-Wise Lead Allocation Report',
        columns: ['Assigned BDE', 'Primary Segment', 'Total Leads', 'Converted Leads', 'Conversion %'],
        rows: rows.map((r) => [r._id.bde || 'Unassigned', r._id.seg, r.leads, r.converted, `${pct(r.converted, r.leads)}%`])
      };
    }
    case 'campaign_performance':
    case 'combined_performance': {
      const rows = await LeadCampaign.find({ deleted_at: null, ...(dateRange ? { created_at: dateRange } : {}) }).sort({ created_at: -1 }).lean();
      return {
        title: 'Campaign Performance Report',
        columns: ['Campaign ID', 'Name', 'Segments', 'Status', 'Target', 'Sent', 'Delivered', 'Unique Opens', 'Unique Clicks', 'Converted Leads', 'Conversion %'],
        rows: rows.map((c) => [
          c.campaign_code, c.campaign_name, (c.target_primary_segments || []).join(', '), c.status,
          c.total_target_leads, c.sent_count, c.delivered_count, c.unique_opens_count, c.unique_clicks_count,
          c.converted_leads_count, `${pct(c.converted_leads_count, c.total_target_leads)}%`
        ])
      };
    }
    case 'campaign_geo': {
      const rows = await LeadCampaignRecipient.aggregate([
        { $group: { _id: { country: '$country_name', state: '$state_name', district: '$district_name' }, targeted: { $sum: 1 }, delivered: { $sum: { $cond: ['$delivered_at', 1, 0] } }, opens: { $sum: { $cond: ['$first_opened_at', 1, 0] } }, clicks: { $sum: { $cond: ['$first_clicked_at', 1, 0] } }, converted: { $sum: { $cond: ['$converted_at', 1, 0] } } } }
      ]);
      return {
        title: 'Campaign Geographical Analytics Report',
        columns: ['Country', 'State', 'District', 'Targeted', 'Delivered', 'Opens', 'Clicks', 'Converted'],
        rows: rows.map((r) => [r._id.country || 'India', r._id.state || '', r._id.district || '', r.targeted, r.delivered, r.opens, r.clicks, r.converted])
      };
    }
    case 'lead_engagement': {
      const rows = await LeadCampaignRecipient.find({}).sort({ updated_at: -1 }).limit(25000).lean();
      return {
        title: 'Lead Email Engagement Report',
        columns: ['Lead ID', 'Company', 'Email', 'Segment', 'State', 'Status', 'Opens', 'Clicks', 'Bot Flag', 'Unsubscribed'],
        rows: rows.map((r) => [r.lead_code, r.company_name, r.email, r.primary_segment_key, r.state_name, r.status, r.open_count, r.click_count, r.suspected_bot_open ? 'Suspected Bot' : 'Human/Normal', r.unsubscribed_at ? 'Yes' : 'No'])
      };
    }
    case 'inquiry_quotation': {
      const rows = await LeadMaster.find({ ...filter, $or: [{ lead_status: { $in: ['Interested', 'Quotation Shared', 'Proposal Shared'] } }, { 'milestones.quote_count': { $gt: 0 } }] }).limit(25000).lean();
      return {
        title: 'Inquiry & Quotation Report',
        columns: ['Lead ID', 'Company Name', 'Segment', 'State', 'District', 'BDE', 'Status', 'Quotations Count'],
        rows: rows.map((r) => [r.lead_id, r.company_name, r.primary_segment_key, r.state_name, r.district_name, r.assigned_bde_name || '', r.lead_status, r.milestones?.quote_count || 0])
      };
    }
    case 'franchisee_conversion':
    case 'epc_registration':
    case 'lead_to_order':
    case 'epc_sales_revenue': {
      const convType =
        reportType === 'franchisee_conversion'
          ? 'franchisee_converted'
          : reportType === 'epc_registration'
            ? 'epc_registered'
            : 'epc_commercial_order';
      const rows = await LeadConversion.find({ conversion_type: convType, ...(dateRange ? { converted_at: dateRange } : {}) })
        .populate('lead_id', 'company_name email mobile_number')
        .populate('first_touch_campaign_id', 'campaign_code campaign_name')
        .populate('last_touch_campaign_id', 'campaign_code campaign_name')
        .sort({ converted_at: -1 })
        .lean();
      return {
        title: `${reportType.replace(/_/g, ' ').toUpperCase()} Report`,
        columns: ['Lead ID', 'Company', 'Segment', 'State', 'Order / Ref #', 'Category', 'Value (INR)', 'Capacity (kW)', 'First-Touch Campaign', 'Last-Touch Campaign', 'Converted Date'],
        rows: rows.map((r) => [
          r.lead_code,
          r.lead_id?.company_name || '',
          r.primary_segment_key,
          r.state_name || '',
          r.order_number || String(r.source_entity_id),
          r.order_category || convType,
          r.order_value_inr || 0,
          r.order_capacity_kw || 0,
          r.first_touch_campaign_id?.campaign_code || '',
          r.last_touch_campaign_id?.campaign_code || '',
          r.converted_at ? new Date(r.converted_at).toLocaleDateString('en-IN') : ''
        ])
      };
    }
    default:
      return buildReportDataset('lead_master', query);
  }
};

const previewReport = async (req, res) => {
  try {
    const reportType = req.query.type || 'lead_master';
    const ds = await buildReportDataset(reportType, req.query);
    res.json({ success: true, data: { title: ds.title, columns: ds.columns, rows: ds.rows.slice(0, 200), total_rows: ds.rows.length } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const exportReport = async (req, res) => {
  try {
    const reportType = req.query.type || 'lead_master';
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const ds = await buildReportDataset(reportType, req.query);

    await logAudit(req, {
      action: `EXPORT_${format.toUpperCase()}`,
      entity_type: 'reports',
      entity_id: reportType,
      summary: `Exported ${reportType} report (${ds.rows.length} rows) as ${format.toUpperCase()}`
    });

    if (format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="solarkits_${reportType}.pdf"`);
      const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });
      doc.pipe(res);
      doc.fontSize(15).fillColor('#1E3A8A').text(ds.title, { align: 'left' });
      doc.fontSize(9).fillColor('#64748B').text(`Generated: ${new Date().toLocaleString('en-IN')} | Total Records: ${ds.rows.length}`, { align: 'left' });
      doc.moveDown(0.8);

      const headerLine = ds.columns.join('  |  ');
      doc.fontSize(8).fillColor('#0F172A').font('Helvetica-Bold').text(headerLine);
      doc.moveTo(30, doc.y + 2).lineTo(810, doc.y + 2).stroke('#CBD5E1');
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(7.5).fillColor('#334155');
      for (const row of ds.rows.slice(0, 400)) {
        doc.text(row.map((c) => String(c ?? '')).join('  |  '));
        if (doc.y > 530) doc.addPage();
      }
      doc.end();
      return;
    }

    // Real multi-column Excel Workbook (.xlsx)
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([ds.columns, ...ds.rows]);
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="solarkits_${reportType}.xlsx"`);
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  flushLeadSegmentCache,
  getOverviewDashboard,
  getSegmentDashboard,
  getGeoLeadMap,
  previewCampaignAudience,
  listCampaigns,
  createLeadCampaign,
  updateLeadCampaign,
  launchCampaignNow,
  resumeLeadCampaign,
  pauseLeadCampaign,
  cancelLeadCampaign,
  draftLeadCampaign,
  rerunLeadCampaign,
  testLeadEmail,
  trackEmailOpen,
  trackEmailClick,
  trackLeadUnsubscribe,
  recordManualOrWebhookEvent,
  getIndividualCampaignAnalytics,
  getOverallConversionDashboard,
  previewReport,
  exportReport
};
