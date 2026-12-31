const mongoose = require('mongoose');
const { SeoHealthScore, SeoKeywordRanking } = require('../models');
const { getOverviewDashboard } = require('../services/seoDashboard.service');
const { ensureInitialSeoSetup } = require('../services/seoSeed.service');

exports.getOverview = async (req, res) => {
  try {
    await ensureInitialSeoSetup();
    const { websiteId, countryCode, stateName, period, granularity, startDate, endDate } = req.query;
    const data = await getOverviewDashboard({
      websiteId,
      countryCode,
      stateName,
      period,
      granularity,
      startDate,
      endDate,
    });
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getKeywords = async (req, res) => {
  try {
    const { websiteId, countryCode, maxPosition = '10', search = '', limit = '100' } = req.query;
    const baseFilter = {};
    if (websiteId && websiteId !== 'all' && mongoose.Types.ObjectId.isValid(websiteId)) {
      baseFilter.websiteId = new mongoose.Types.ObjectId(websiteId);
    }
    if (countryCode && countryCode !== 'ALL') {
      baseFilter.countryCode = String(countryCode).toUpperCase();
    }

    const filter = { ...baseFilter };
    const maxPos = Number(maxPosition);
    if (Number.isFinite(maxPos) && maxPos > 0) {
      filter.position = { $gt: 0, $lte: maxPos };
    }
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.query = { $regex: escaped, $options: 'i' };
    }

    const lim = Math.min(300, Math.max(10, Number(limit) || 100));

    const [items, totalTop3, totalTop10, totalTop20, totalAll] = await Promise.all([
      SeoKeywordRanking.find(filter)
        .sort({ position: 1, clicks: -1, impressions: -1 })
        .limit(lim)
        .lean(),
      SeoKeywordRanking.countDocuments({ ...baseFilter, position: { $gt: 0, $lte: 3 } }),
      SeoKeywordRanking.countDocuments({ ...baseFilter, position: { $gt: 0, $lte: 10 } }),
      SeoKeywordRanking.countDocuments({ ...baseFilter, position: { $gt: 0, $lte: 20 } }),
      SeoKeywordRanking.countDocuments(baseFilter),
    ]);

    res.json({
      status: 'success',
      data: {
        items,
        summary: { totalTop3, totalTop10, totalTop20, totalAll },
      },
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getHealthHistory = async (req, res) => {
  try {
    const filter = {};
    if (req.query.websiteId && req.query.websiteId !== 'all') filter.websiteId = req.query.websiteId;
    const history = await SeoHealthScore.find(filter).sort({ recordedAt: -1 }).limit(30).lean();
    res.json({ status: 'success', data: history });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.updateHealthWeights = async (req, res) => {
  try {
    const { websiteId, weights } = req.body;
    if (!websiteId || !weights) {
      return res.status(400).json({ status: 'error', message: 'websiteId and weights are required' });
    }
    const sum = Object.values(weights).reduce((acc, v) => acc + Number(v || 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      return res.status(400).json({ status: 'error', message: 'Health score weights must sum to 100%' });
    }

    const latest = await SeoHealthScore.findOne({ websiteId }).sort({ recordedAt: -1 }).lean();
    const categoryScores = latest?.categoryScores || {
      technical: 0,
      onPage: 0,
      content: 0,
      performance: 0,
      indexing: 0,
      links: 0,
    };

    const overallScore = Math.round(
      (categoryScores.technical * weights.technical +
        categoryScores.onPage * weights.onPage +
        categoryScores.content * weights.content +
        categoryScores.performance * weights.performance +
        categoryScores.indexing * weights.indexing +
        categoryScores.links * weights.links) /
        100
    );

    const record = await SeoHealthScore.create({
      websiteId,
      weights,
      categoryScores,
      overallScore,
      previousScore: latest?.overallScore ?? null,
      scoreDelta: latest ? overallScore - latest.overallScore : 0,
      changeReasons: ['Scoring weights updated by Admin'],
      isConfigOnly: true,
    });

    res.json({ status: 'success', data: record });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};
