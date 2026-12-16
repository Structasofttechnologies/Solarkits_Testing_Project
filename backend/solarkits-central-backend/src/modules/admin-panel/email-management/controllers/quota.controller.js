const QuotaService = require('../services/quota.service');

class QuotaController {
  static async getOverview(req, res) {
    try {
      const base = String(req.baseUrl || '');
      const panelFilter = String(
        req.query.panel ||
        (base.includes('lead-marketing') ? 'lead_marketing' : base.includes('/marketing') ? 'epc_marketing' : '')
      ).trim();
      const data = await QuotaService.getQuotaOverview(panelFilter);
      return res.status(200).json({ success: true, data });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async updateConfig(req, res) {
    try {
      const { provider } = req.params;
      const { allocated_limit, daily_limit, monthly_limit, low_quota_threshold, reset_period, topup_url, plan_name, plan_tier, is_panel_split_enabled, panel_allocations } = req.body;
      const updated = await QuotaService.updateQuotaConfig(provider, {
        allocated_limit,
        daily_limit,
        monthly_limit,
        low_quota_threshold,
        reset_period,
        topup_url,
        plan_name,
        plan_tier,
        is_panel_split_enabled,
        panel_allocations
      });
      return res.status(200).json({ success: true, message: 'Quota limits updated.', data: updated });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async resetUsage(req, res) {
    try {
      const { provider } = req.params;
      const reset = await QuotaService.resetQuotaUsage(provider);
      return res.status(200).json({ success: true, message: `Usage counter for ${provider} reset successfully.`, data: reset });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async createCreditRequest(req, res) {
    try {
      const base = String(req.baseUrl || '');
      const fullUrl = String(req.originalUrl || req.path || '');
      const inferredPanel = base.includes('lead-marketing')
        ? 'lead_marketing'
        : base.includes('/marketing')
          ? 'epc_marketing'
          : req.body?.panel;
      const inferredChannel = fullUrl.includes('whatsapp-quota')
        ? 'whatsapp'
        : (req.body?.channel === 'whatsapp' ? 'whatsapp' : 'email');
      const actor = req.user || req.admin || {};
      const created = await QuotaService.createCreditRequest({
        panel: inferredPanel,
        channel: inferredChannel,
        provider: req.body?.provider || (inferredChannel === 'whatsapp' ? 'meta_cloud_api' : 'resend'),
        requested_credits: req.body?.requested_credits,
        reason: req.body?.reason,
        requested_by: {
          user_id: actor._id || actor.id || '',
          name: actor.name || actor.full_name || actor.username || '',
          email: actor.email || '',
          role: actor.role || ''
        }
      });
      return res.status(201).json({
        success: true,
        message: 'Credit allocation request sent to Admin.',
        data: created
      });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }

  static async listCreditRequests(req, res) {
    try {
      const base = String(req.baseUrl || '');
      const fullUrl = String(req.originalUrl || req.path || '');
      const panelFilter = String(
        req.query.panel ||
        (base.includes('lead-marketing') ? 'lead_marketing' : base.includes('/marketing') ? 'epc_marketing' : '')
      ).trim();
      const channelFilter = String(
        req.query.channel ||
        (fullUrl.includes('whatsapp-quota') ? 'whatsapp' : fullUrl.includes('email-quota') ? 'email' : '')
      ).trim();
      const status = String(req.query.status || '').trim();
      const data = await QuotaService.listCreditRequests({
        panel: panelFilter,
        channel: channelFilter,
        status,
        limit: req.query.limit
      });
      return res.status(200).json({ success: true, data });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async reviewCreditRequest(req, res) {
    try {
      const { id } = req.params;
      const actor = req.user || req.admin || {};
      const result = await QuotaService.reviewCreditRequest(id, {
        action: req.body?.action,
        approved_credits: req.body?.approved_credits,
        admin_note: req.body?.admin_note,
        reviewed_by: {
          user_id: actor._id || actor.id || '',
          name: actor.name || actor.full_name || actor.username || 'Admin',
          email: actor.email || ''
        }
      });
      const verb = req.body?.action === 'reject' ? 'rejected' : 'approved and allocated';
      return res.status(200).json({
        success: true,
        message: `Credit request ${verb} successfully.`,
        data: result
      });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }
}

module.exports = QuotaController;
