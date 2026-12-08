const mongoose = require('mongoose');
const { SeoGoal, SeoPageAnalytics } = require('../models');
const { calculateGoalProgress } = require('../services/seoGoalCalculator.service');

exports.getGoals = async (req, res) => {
  try {
    const filter = { isActive: true };
    if (req.query.goalScope) filter.goalScope = req.query.goalScope;
    if (req.query.websiteId && req.query.websiteId !== 'all') filter.websiteId = req.query.websiteId;
    if (req.query.countryCode && req.query.countryCode !== 'ALL') filter.countryCode = req.query.countryCode.toUpperCase();

    const goals = await SeoGoal.find(filter)
      .populate('websiteId', 'name domain')
      .populate('pageId', 'url path title pageCategory')
      .sort({ createdAt: -1 })
      .lean();

    // Enrich each goal with actuals from SeoPageAnalytics within [startDate, endDate]
    const enriched = await Promise.all(
      goals.map(async (goal) => {
        const match = {
          websiteId: new mongoose.Types.ObjectId(goal.websiteId?._id || goal.websiteId),
          date: { $gte: new Date(goal.startDate), $lte: new Date(goal.endDate) },
        };
        if (goal.countryCode && goal.countryCode !== 'ALL') {
          match.countryCode = goal.countryCode;
        }
        if (goal.goalScope === 'page' && goal.pageId) {
          match.pageId = new mongoose.Types.ObjectId(goal.pageId._id || goal.pageId);
        }

        const [agg] = await SeoPageAnalytics.aggregate([
          { $match: match },
          {
            $group: {
              _id: null,
              organicVisitors: { $sum: '$organicVisitors' },
              impressions: { $sum: '$impressions' },
              clicks: { $sum: '$clicks' },
              keywordsMeetingTarget: { $max: '$keywordsMeetingTarget' },
              totalTrackedKeywords: { $max: '$totalTrackedKeywords' },
              conversions: { $sum: { $add: ['$enquiries', '$registrations', '$quotations', '$orders'] } },
            },
          },
        ]);

        const actuals = agg || {
          organicVisitors: 0,
          impressions: 0,
          clicks: 0,
          keywordsMeetingTarget: 0,
          totalTrackedKeywords: 0,
          conversions: 0,
        };

        return {
          ...goal,
          actuals,
          progress: calculateGoalProgress(goal, actuals),
        };
      })
    );

    res.json({ status: 'success', data: enriched });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.createGoal = async (req, res) => {
  try {
    const goal = await SeoGoal.create({ ...req.body, createdBy: req.user?._id || null });
    res.status(201).json({ status: 'success', data: goal });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updateGoal = async (req, res) => {
  try {
    const goal = await SeoGoal.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!goal) return res.status(404).json({ status: 'error', message: 'Goal not found' });
    res.json({ status: 'success', data: goal });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.deleteGoal = async (req, res) => {
  try {
    const goal = await SeoGoal.findByIdAndUpdate(req.params.id, { isActive: false }, { returnDocument: 'after' });
    if (!goal) return res.status(404).json({ status: 'error', message: 'Goal not found' });
    res.json({ status: 'success', message: 'Goal archived' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};
