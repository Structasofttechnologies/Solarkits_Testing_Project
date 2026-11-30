const {
  getUnifiedDashboardOverview,
  getUnifiedDeliverabilityAnalytics
} = require('./liveTelemetry.service');

/**
 * Email Analytics & Reporting Service — 100% Live Unified Telemetry
 */
class AnalyticsService {
  static async getDashboardKPIs() {
    const overview = await getUnifiedDashboardOverview();
    return overview.kpis;
  }

  static async getTimeSeriesTrends(days = 14) {
    if (days >= 20) {
      const full = await getUnifiedDeliverabilityAnalytics();
      return full.trends;
    }
    const overview = await getUnifiedDashboardOverview();
    return overview.trends;
  }

  static async getProviderComparison() {
    const full = await getUnifiedDeliverabilityAnalytics();
    return full.providers;
  }
}

module.exports = AnalyticsService;
