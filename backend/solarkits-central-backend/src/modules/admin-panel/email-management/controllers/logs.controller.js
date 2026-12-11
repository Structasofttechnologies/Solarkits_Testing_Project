const { EmailLog, EmailAttempt } = require('../models');
const { getUnifiedLogs } = require('../services/liveTelemetry.service');
const { MarketingDeliveryLog, MarketingSender } = require('../../marketing/models');

class LogsController {
  static async getLogs(req, res) {
    try {
      const data = await getUnifiedLogs(req.query || {});
      return res.status(200).json({
        success: true,
        data
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async getLogDetail(req, res) {
    try {
      const { id } = req.params;
      if (String(id).startsWith('lm_wa_') || String(id).startsWith('lm_')) {
        const rawId = String(id).replace(/^lm_wa_/, '').replace(/^lm_/, '');
        const isWa = String(id).startsWith('lm_wa_');
        const { LeadCampaignRecipient, LeadCampaign } = require('../../lead-marketing/models/LeadCampaignAndAnalytics.schema');
        const rec = await LeadCampaignRecipient.findById(rawId).lean();
        if (!rec) {
          return res.status(404).json({ success: false, message: 'Lead log entry not found.' });
        }
        const camp = rec.campaign_id ? await LeadCampaign.findById(rec.campaign_id).select('campaign_name campaign_code subject wa_template_name').lean().catch(() => null) : null;
        return res.status(200).json({
          success: true,
          data: {
            log: {
              ...rec,
              _id: id,
              channel: isWa ? 'whatsapp' : 'email',
              recipient: isWa ? (rec.phone || rec.contact_person || '-') : (rec.email || '-'),
              recipient_name: rec.contact_person || rec.company_name || '',
              subject: isWa ? (camp?.wa_template_name || camp?.campaign_name || 'Lead WhatsApp') : (camp?.subject || camp?.campaign_name || 'Lead Email'),
              campaign_name: camp?.campaign_name || '',
              campaign_code: camp?.campaign_code || '',
              from_email: isWa ? 'Meta WhatsApp (Lead)' : (process.env.RESEND_FROM_EMAIL || 'marketing@solarkits.in'),
              provider: isWa ? 'meta_whatsapp' : 'resend',
              purpose: 'lead_marketing',
              status: ['sent', 'delivered', 'read', 'opened', 'clicked', 'converted'].includes(String(rec.status || '').toLowerCase()) ? 'delivered' : rec.status,
              created_at: rec.sent_at || rec.created_at
            },
            attempts: [
              {
                _id: rec._id,
                attempt_number: 1,
                provider: isWa ? 'meta_whatsapp' : 'resend',
                status: rec.status === 'failed' ? 'failed' : 'success',
                duration_ms: 0,
                dispatched_at: rec.sent_at || rec.created_at
              }
            ]
          }
        });
      }

      const log = await EmailLog.findById(id).lean();
      if (log) {
        const attempts = await EmailAttempt.find({ email_log_id: id }).sort({ attempt_number: 1 }).lean();
        return res.status(200).json({ success: true, data: { log: { ...log, channel: 'email' }, attempts } });
      }

      const mktLog = await MarketingDeliveryLog.findById(id).lean();
      if (!mktLog) {
        return res.status(404).json({ success: false, message: 'Log entry not found.' });
      }
      const sender = mktLog.sender_id ? await MarketingSender.findById(mktLog.sender_id).lean().catch(() => null) : null;
      const isWaMkt = mktLog.channel === 'whatsapp';
      return res.status(200).json({
        success: true,
        data: {
          log: {
            ...mktLog,
            channel: mktLog.channel || 'email',
            recipient: isWaMkt ? (mktLog.recipient_phone || mktLog.recipient_name || '-') : (mktLog.recipient_email || '-'),
            subject: mktLog.subject_or_template || (isWaMkt ? 'WhatsApp Message' : 'Marketing Email'),
            from_email: isWaMkt ? (sender?.wa_phone_number || sender?.sender_name || 'Meta WhatsApp') : (sender?.sender_email || ''),
            from_name: sender?.sender_name || sender?.name || '',
            provider: isWaMkt ? 'meta_whatsapp' : (mktLog.provider || sender?.email_provider || 'resend'),
            purpose: mktLog.source_type || 'marketing',
            message_id: mktLog.message_id || mktLog.wa_message_id || '',
            status: ['sent', 'delivered', 'read', 'opened', 'clicked'].includes(String(mktLog.status || '').toLowerCase()) ? 'delivered' : mktLog.status,
            created_at: mktLog.dispatched_at || mktLog.created_at
          },
          attempts: [
            {
              _id: mktLog._id,
              attempt_number: mktLog.attempt || 1,
              provider: isWaMkt ? 'meta_whatsapp' : (mktLog.provider || sender?.email_provider || 'resend'),
              status: mktLog.status === 'failed' ? 'failed' : 'success',
              duration_ms: 0,
              error: mktLog.error_message || null,
              dispatched_at: mktLog.dispatched_at || mktLog.created_at
            }
          ]
        }
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  static async exportCsv(req, res) {
    try {
      const { provider, status, channel = 'email' } = req.query;
      const { logs } = await getUnifiedLogs({ page: 1, limit: 1000, provider, status, channel });

      let csv = 'ID,Date,FromSender,Recipient,SubjectOrTemplate,Provider,Purpose,Status,MessageID,Error\n';
      logs.forEach(l => {
        const safeSubject = (l.subject || l.template || '').replace(/"/g, '""');
        const safeError = (l.error_message || '').replace(/"/g, '""');
        const dt = l.created_at ? new Date(l.created_at).toISOString() : '';
        csv += `"${l._id}","${dt}","${l.from_email || l.from_sender || ''}","${l.recipient}","${safeSubject}","${l.provider}","${l.purpose}","${l.status}","${l.message_id || ''}","${safeError}"\n`;
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=${channel === 'whatsapp' ? 'whatsapp' : 'email'}_logs_${Date.now()}.csv`);
      return res.status(200).send(csv);
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
}

module.exports = LogsController;
