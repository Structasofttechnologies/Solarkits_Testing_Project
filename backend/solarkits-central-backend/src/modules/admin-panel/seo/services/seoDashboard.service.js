const mongoose = require('mongoose');
const {
  SeoWebsite,
  SeoPage,
  SeoGoal,
  SeoPageAnalytics,
  SeoHealthScore,
  SeoIntegration,
} = require('../models');
const { calculateGoalProgress, roundPct } = require('./seoGoalCalculator.service');

function buildDateWindow({ period = '30d', startDate, endDate }) {
  const end = endDate ? new Date(endDate) : new Date();
  end.setHours(23, 59, 59, 999);

  let start;
  if (startDate) {
    start = new Date(startDate);
  } else {
    start = new Date(end);
    if (period === '7d') start.setDate(end.getDate() - 6);
    else if (period === '90d') start.setDate(end.getDate() - 89);
    else if (period === '1y') start.setFullYear(end.getFullYear() - 1);
    else start.setDate(end.getDate() - 29); // default 30d
  }
  start.setHours(0, 0, 0, 0);

  const durationMs = end.getTime() - start.getTime() + 1;
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);

  return { start, end, prevStart, prevEnd };
}

function pctDelta(current, previous) {
  if (!previous) return current > 0 ? 100 : 0;
  return roundPct(((current - previous) / previous) * 100);
}

async function aggregateMetrics(matchQuery) {
  const [agg] = await SeoPageAnalytics.aggregate([
    { $match: matchQuery },
    {
      $group: {
        _id: null,
        organicVisitors: { $sum: '$organicVisitors' },
        sessions: { $sum: '$sessions' },
        impressions: { $sum: '$impressions' },
        clicks: { $sum: '$clicks' },
        avgPosition: { $avg: { $cond: [{ $gt: ['$avgPosition', 0] }, '$avgPosition', null] } },
        keywordsTop10: { $max: '$keywordsTop10' },
        enquiries: { $sum: '$enquiries' },
        registrations: { $sum: '$registrations' },
        quotations: { $sum: '$quotations' },
        orders: { $sum: '$orders' },
        revenue: { $sum: '$revenue' },
        desktop: { $sum: '$deviceBreakdown.desktop' },
        mobile: { $sum: '$deviceBreakdown.mobile' },
        tablet: { $sum: '$deviceBreakdown.tablet' },
      },
    },
  ]);

  const base = agg || {
    organicVisitors: 0,
    sessions: 0,
    impressions: 0,
    clicks: 0,
    avgPosition: 0,
    keywordsTop10: 0,
    enquiries: 0,
    registrations: 0,
    quotations: 0,
    orders: 0,
    revenue: 0,
    desktop: 0,
    mobile: 0,
    tablet: 0,
  };

  base.ctr = base.impressions > 0 ? roundPct((base.clicks / base.impressions) * 100) : 0;
  base.avgPosition = base.avgPosition ? Math.round(base.avgPosition * 10) / 10 : 0;
  base.totalConversions = base.enquiries + base.registrations + base.quotations + base.orders;
  return base;
}

async function getOverviewDashboard({ websiteId, countryCode, period = '30d', granularity = 'daily', startDate, endDate }) {
  const { start, end, prevStart, prevEnd } = buildDateWindow({ period, startDate, endDate });

  const baseFilter = {};
  if (websiteId && websiteId !== 'all' && mongoose.Types.ObjectId.isValid(websiteId)) {
    baseFilter.websiteId = new mongoose.Types.ObjectId(websiteId);
  }
  if (countryCode && countryCode !== 'ALL') {
    baseFilter.countryCode = countryCode.toUpperCase();
  }

  const currentMatch = { ...baseFilter, date: { $gte: start, $lte: end } };
  const prevMatch = { ...baseFilter, date: { $gte: prevStart, $lte: prevEnd } };

  const goalFilter = { isActive: true, goalScope: 'website' };
  if (baseFilter.websiteId) goalFilter.websiteId = baseFilter.websiteId;
  if (baseFilter.countryCode) goalFilter.countryCode = baseFilter.countryCode;

  const [current, previous, websiteGoals, latestHealth, integrations, totalPages] = await Promise.all([
    aggregateMetrics(currentMatch),
    aggregateMetrics(prevMatch),
    SeoGoal.find(goalFilter).lean(),
    SeoHealthScore.findOne(baseFilter.websiteId ? { websiteId: baseFilter.websiteId } : {})
      .sort({ recordedAt: -1 })
      .lean(),
    SeoIntegration.find({}, 'provider displayName status lastSyncAt lastSyncStatus').lean(),
    SeoPage.countDocuments({
      ...(baseFilter.websiteId ? { websiteId: baseFilter.websiteId } : {}),
      ...(baseFilter.countryCode ? { countryCode: baseFilter.countryCode } : {}),
      isActive: true,
    }),
  ]);

  const targetVisitors = websiteGoals.reduce((acc, g) => acc + (g.organicTrafficTarget || 0), 0);
  const targetTop10 = websiteGoals.reduce((acc, g) => acc + (g.keywordsTop10Target || 0), 0);
  const targetConversions = websiteGoals.reduce((acc, g) => acc + (g.conversionTarget || 0), 0);
  const targetHealth = websiteGoals.length
    ? Math.round(websiteGoals.reduce((acc, g) => acc + (g.seoHealthTarget || 80), 0) / websiteGoals.length)
    : 80;

  // Trend series
  const dateFormat =
    granularity === 'yearly' ? '%Y' : granularity === 'monthly' ? '%Y-%m' : '%Y-%m-%d';

  const trend = await SeoPageAnalytics.aggregate([
    { $match: currentMatch },
    {
      $group: {
        _id: { $dateToString: { format: dateFormat, date: '$date' } },
        visitors: { $sum: '$organicVisitors' },
        clicks: { $sum: '$clicks' },
        impressions: { $sum: '$impressions' },
        conversions: { $sum: { $add: ['$enquiries', '$registrations', '$orders'] } },
      },
    },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, label: '$_id', visitors: 1, clicks: 1, impressions: 1, conversions: 1 } },
  ]);

  // Visitors by country
  const byCountry = await SeoPageAnalytics.aggregate([
    { $match: currentMatch },
    {
      $group: {
        _id: '$countryCode',
        visitors: { $sum: '$organicVisitors' },
        clicks: { $sum: '$clicks' },
        conversions: { $sum: { $add: ['$enquiries', '$registrations', '$orders'] } },
      },
    },
    { $sort: { visitors: -1 } },
    { $project: { _id: 0, countryCode: '$_id', visitors: 1, clicks: 1, conversions: 1 } },
  ]);

  // Page-wise performance & goal achievement
  const pageAgg = await SeoPageAnalytics.aggregate([
    { $match: currentMatch },
    {
      $group: {
        _id: { pageId: '$pageId', pageUrl: '$pageUrl' },
        visitors: { $sum: '$organicVisitors' },
        impressions: { $sum: '$impressions' },
        clicks: { $sum: '$clicks' },
        avgPosition: { $avg: { $cond: [{ $gt: ['$avgPosition', 0] }, '$avgPosition', null] } },
        conversions: { $sum: { $add: ['$enquiries', '$registrations', '$quotations', '$orders'] } },
        keywordsMeetingTarget: { $max: '$keywordsMeetingTarget' },
        totalTrackedKeywords: { $max: '$totalTrackedKeywords' },
      },
    },
    { $sort: { visitors: -1 } },
    { $limit: 15 },
  ]);

  const pageIds = pageAgg.map((p) => p._id.pageId).filter(Boolean);
  const [pagesMeta, pageGoals] = await Promise.all([
    SeoPage.find({ _id: { $in: pageIds } }).lean(),
    SeoGoal.find({ goalScope: 'page', pageId: { $in: pageIds }, isActive: true }).lean(),
  ]);

  const pageMetaMap = new Map(pagesMeta.map((p) => [p._id.toString(), p]));
  const pageGoalMap = new Map(pageGoals.map((g) => [g.pageId.toString(), g]));

  const pagePerformance = pageAgg.map((row) => {
    const pid = row._id.pageId ? row._id.pageId.toString() : null;
    const meta = pid ? pageMetaMap.get(pid) : null;
    const goal = pid ? pageGoalMap.get(pid) : null;
    const progress = goal
      ? calculateGoalProgress(goal, {
          organicVisitors: row.visitors,
          keywordsMeetingTarget: row.keywordsMeetingTarget,
          totalTrackedKeywords: row.totalTrackedKeywords,
          conversions: row.conversions,
        })
      : { trafficAchievement: null, keywordAchievement: null, conversionAchievement: null, status: 'untracked' };

    return {
      pageId: pid,
      url: meta?.url || row._id.pageUrl || '-',
      title: meta?.title || row._id.pageUrl || 'Untitled',
      category: meta?.pageCategory || 'other',
      countryCode: meta?.countryCode || countryCode || 'IN',
      visitors: row.visitors,
      targetVisitors: goal?.organicTrafficTarget || 0,
      impressions: row.impressions,
      clicks: row.clicks,
      ctr: row.impressions > 0 ? roundPct((row.clicks / row.impressions) * 100) : 0,
      avgPosition: row.avgPosition ? Math.round(row.avgPosition * 10) / 10 : null,
      conversions: row.conversions,
      ...progress,
    };
  });

  const healthScoreValue = latestHealth?.overallScore ?? 0;

  return {
    period: { start, end, prevStart, prevEnd, granularity },
    totalTrackedPages: totalPages,
    kpis: {
      organicVisitors: {
        actual: current.organicVisitors,
        target: targetVisitors,
        achievementPct: targetVisitors > 0 ? roundPct((current.organicVisitors / targetVisitors) * 100) : null,
        previous: previous.organicVisitors,
        deltaPct: pctDelta(current.organicVisitors, previous.organicVisitors),
      },
      seoHealthScore: {
        actual: healthScoreValue,
        target: targetHealth,
        achievementPct: targetHealth > 0 ? roundPct((healthScoreValue / targetHealth) * 100) : null,
        previous: latestHealth?.previousScore ?? healthScoreValue,
        delta: latestHealth?.scoreDelta ?? 0,
      },
      keywordsTop10: {
        actual: current.keywordsTop10,
        target: targetTop10,
        achievementPct: targetTop10 > 0 ? roundPct((current.keywordsTop10 / targetTop10) * 100) : null,
        previous: previous.keywordsTop10,
        deltaPct: pctDelta(current.keywordsTop10, previous.keywordsTop10),
      },
      organicConversions: {
        actual: current.totalConversions,
        target: targetConversions,
        achievementPct: targetConversions > 0 ? roundPct((current.totalConversions / targetConversions) * 100) : null,
        previous: previous.totalConversions,
        deltaPct: pctDelta(current.totalConversions, previous.totalConversions),
        breakdown: {
          enquiries: current.enquiries,
          registrations: current.registrations,
          quotations: current.quotations,
          orders: current.orders,
        },
      },
      seoTasksPending: {
        actual: 0,
        note: 'Task Manager activates in Phase 3',
      },
      contentPublishing: {
        published: 0,
        planned: 0,
        note: 'Content Planner activates in Phase 4',
      },
    },
    searchMetrics: {
      impressions: current.impressions,
      clicks: current.clicks,
      ctr: current.ctr,
      avgPosition: current.avgPosition,
    },
    trend,
    byCountry,
    byDevice: [
      { name: 'Mobile', value: current.mobile },
      { name: 'Desktop', value: current.desktop },
      { name: 'Tablet', value: current.tablet },
    ],
    pagePerformance,
    healthBreakdown: latestHealth || null,
    integrations,
  };
}

module.exports = { getOverviewDashboard };
