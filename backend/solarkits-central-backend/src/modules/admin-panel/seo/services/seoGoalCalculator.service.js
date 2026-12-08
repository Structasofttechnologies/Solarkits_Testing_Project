/**
 * Calculates goal achievement percentages and status from actual metrics & configured thresholds.
 */
function roundPct(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.round(val * 100) / 100;
}

function deriveGoalStatus(achievementPct, thresholds = {}) {
  if (achievementPct === null || achievementPct === undefined) return 'untracked';
  const achievedMin = thresholds.achievedMin ?? 100;
  const onTrackMin = thresholds.onTrackMin ?? 80;
  const atRiskMin = thresholds.atRiskMin ?? 50;

  if (achievementPct >= achievedMin) return 'achieved';
  if (achievementPct >= onTrackMin) return 'on_track';
  if (achievementPct >= atRiskMin) return 'at_risk';
  return 'behind_target';
}

function calculateGoalProgress(goal, actuals = {}) {
  const actualTraffic = Number(actuals.organicVisitors || 0);
  const targetTraffic = Number(goal.organicTrafficTarget || 0);
  const trafficAchievement = targetTraffic > 0 ? roundPct((actualTraffic / targetTraffic) * 100) : null;

  const keywordsMeetingTarget = Number(actuals.keywordsMeetingTarget || 0);
  const totalTrackedKeywords = Number(actuals.totalTrackedKeywords || goal.targetTrackedKeywordsCount || 0);
  const keywordAchievement =
    totalTrackedKeywords > 0 ? roundPct((keywordsMeetingTarget / totalTrackedKeywords) * 100) : null;

  const actualConversions = Number(actuals.conversions || 0);
  const targetConversions = Number(goal.conversionTarget || 0);
  const conversionAchievement =
    targetConversions > 0 ? roundPct((actualConversions / targetConversions) * 100) : null;

  const primaryPct = trafficAchievement ?? conversionAchievement ?? keywordAchievement;
  const status = deriveGoalStatus(primaryPct, goal.statusThresholds);

  return {
    trafficAchievement,
    keywordAchievement,
    conversionAchievement,
    overallAchievement: primaryPct,
    status,
  };
}

module.exports = {
  roundPct,
  deriveGoalStatus,
  calculateGoalProgress,
};
