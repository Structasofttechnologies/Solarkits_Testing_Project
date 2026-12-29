const { SeoHealthScore } = require('../models');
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
