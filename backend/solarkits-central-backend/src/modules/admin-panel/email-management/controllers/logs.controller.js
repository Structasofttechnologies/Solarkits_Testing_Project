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
      const log = await EmailLog.findById(id).lean();
      if (log) {
        const attempts = await EmailAttempt.find({ email_log_id: id }).sort({ attempt_number: 1 }).lean();
        return res.status(200).json({ success: true, data: { log, attempts } });
      }

      const mktLog = await MarketingDeliveryLog.findById(id).lean();
      if (!mktLog) {
        return res.status(404).json({ success: false, message: 'Email log entry not found.' });
      }
      const sender = mktLog.sender_id ? await MarketingSender.findById(mktLog.sender_id).lean().catch(() => null) : null;
      return res.status(200).json({
        success: true,
        data: {
          log: {
            ...mktLog,
            recipient: mktLog.recipient_email || '-',
            subject: mktLog.subject_or_template || 'Marketing Email',
            from_email: sender?.sender_email || '',
            from_name: sender?.sender_name || sender?.name || '',
            purpose: mktLog.source_type || 'marketing',
            status: mktLog.status === 'sent' ? 'delivered' : mktLog.status
          },
          attempts: [
            {
              _id: mktLog._id,
              attempt_number: mktLog.attempt || 1,
              provider: mktLog.provider || sender?.email_provider || 'resend',
              status: mktLog.status === 'failed' ? 'failed' : 'success',
              error: mktLog.error_message || null,
              created_at: mktLog.dispatched_at || mktLog.created_at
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
      const { provider, status } = req.query;
      const { logs } = await getUnifiedLogs({ page: 1, limit: 1000, provider, status });

      let csv = 'ID,Date,FromEmail,Recipient,Subject,Provider,Purpose,Status,MessageID,Error\n';
      logs.forEach(l => {
        const safeSubject = (l.subject || '').replace(/"/g, '""');
        const safeError = (l.error_message || '').replace(/"/g, '""');
        const dt = l.created_at ? new Date(l.created_at).toISOString() : '';
        csv += `"${l._id}","${dt}","${l.from_email || ''}","${l.recipient}","${safeSubject}","${l.provider}","${l.purpose}","${l.status}","${l.message_id || ''}","${safeError}"\n`;
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=email_logs_${Date.now()}.csv`);
      return res.status(200).send(csv);
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
}

module.exports = LogsController;
