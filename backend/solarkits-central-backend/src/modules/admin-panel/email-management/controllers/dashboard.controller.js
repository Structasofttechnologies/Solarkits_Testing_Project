const { getUnifiedDashboardOverview } = require('../services/liveTelemetry.service');

class DashboardController {
  static async getOverview(req, res) {
    try {
      const data = await getUnifiedDashboardOverview();

      return res.status(200).json({
        success: true,
        data
      });
    } catch (err) {
      console.error('[DashboardController] getOverview error:', err);
      return res.status(500).json({
        success: false,
        message: err.message || 'Failed to fetch dashboard metrics.'
      });
    }
  }
}

module.exports = DashboardController;
