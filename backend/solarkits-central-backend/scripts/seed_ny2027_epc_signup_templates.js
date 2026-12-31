/**
 * Idempotently seeds Happy New Year 2027 EPC Sign-Up & Procurement campaign templates
 * (Email + WhatsApp DRAFT) into the target MongoDB database specified by TARGET_MONGODB_URI.
 *
 * Zero hardcoded credentials. Does NOT touch orders, payments, or existing templates.
 * Re-running updates only these two named templates by { name, channel }.
 */
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4', '1.0.0.1']);

const mongoose = require('mongoose');

const TARGET_URI = (process.env.TARGET_MONGODB_URI || '').trim();
if (!TARGET_URI) {
  console.error('ERROR: Set TARGET_MONGODB_URI env variable.');
  process.exit(1);
}

const NY_BANNER_URL =
  'https://res.cloudinary.com/dggmbagax/image/upload/v1798714304/solarkits/solarkits-admin-panel-backend/public/uploads/website_content/FILE_1798714299625_345378871.jpg';

const SIGNUP_URL = 'https://store.solarkits.in/auth/signup';
const SHOP_URL = 'https://store.solarkits.in/shop';
// Replace these two URLs in Admin Panel -> Marketing Templates with your real video URLs before sending:
const EPC_SIGNUP_VIDEO_LINK = 'https://store.solarkits.in/auth/signup';
const PROCUREMENT_VIDEO_LINK = 'https://store.solarkits.in/shop';

const EMAIL_SUBJECT = 'Happy New Year 2027 {{name}}! Start Sourcing Solar Kits with {{company_name}}';
const EMAIL_PREVIEW = 'Watch our quick EPC Sign-Up & Solar Procurement video guides to unlock wholesale 2027 partner rates.';

const EMAIL_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Happy New Year 2027 — SolarKits EPC Sign-Up &amp; Procurement</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f6fa;padding:18px 8px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:2px solid #f59e0b;">
          <!-- Top Festive Ribbon -->
          <tr>
            <td align="center" style="background:linear-gradient(90deg,#7f1d1d,#b91c1c,#b45309);background-color:#991b1b;padding:12px 18px;color:#fef08a;font-size:13px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">
              &#10024; Happy New Year 2027 &bull; Exclusive EPC Partner Invitation &#10024;
            </td>
          </tr>
          <!-- Hero Banner -->
          <tr>
            <td style="padding:0;background-color:#0d1e3a;">
              <a href="${SIGNUP_URL}" target="_blank" style="display:block;text-decoration:none;">
                <img src="${NY_BANNER_URL}" alt="Happy New Year 2027 SolarKits EPC Sale" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />
              </a>
            </td>
          </tr>
          <!-- Greeting & Pitch -->
          <tr>
            <td style="padding:26px 28px 14px 28px;">
              <p style="margin:0 0 10px 0;font-size:15px;color:#0f172a;">Dear <strong>{{name}}</strong>,</p>
              <h1 style="margin:0 0 12px 0;font-size:24px;line-height:1.3;color:#0d1e3a;">
                Wishing You &amp; <strong>{{company_name}}</strong> a Bright &amp; Profitable 2027!
              </h1>
              <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#334155;">
                Start the New Year with faster solar procurement, verified ALMM/DCR ready combo kits, direct warehouse dispatch, and full GST ITC invoicing. Complete your <strong>free EPC Sign-Up</strong> in under 2 minutes — watch the two quick videos below to get started:
              </p>
            </td>
          </tr>
          <!-- Two Video Guide Cards (Editable Links) -->
          <tr>
            <td style="padding:0 24px 18px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <!-- Video Card 1: EPC Sign-Up -->
                  <td width="48%" valign="top" style="background-color:#fef2f2;border:1.5px solid #f59e0b;border-radius:12px;padding:16px;text-align:center;">
                    <div style="font-size:11px;font-weight:bold;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px;">Video 1 &bull; 2 Min Guide</div>
                    <div style="font-size:15px;font-weight:bold;color:#0d1e3a;margin-bottom:8px;">&#9654; EPC Sign-Up Video</div>
                    <p style="margin:0 0 12px 0;font-size:12px;line-height:1.45;color:#475569;">
                      Step-by-step walkthrough: select your EPC, verify GSTIN &amp; activate your B2B partner account.
                    </p>
                    <a href="${EPC_SIGNUP_VIDEO_LINK}" target="_blank" style="display:inline-block;background-color:#b91c1c;color:#ffffff;font-size:12px;font-weight:bold;text-decoration:none;padding:9px 14px;border-radius:8px;border:1px solid #fde047;">
                      Watch Sign-Up Video &rarr;
                    </a>
                  </td>
                  <td width="4%"></td>
                  <!-- Video Card 2: Procurement -->
                  <td width="48%" valign="top" style="background-color:#eff6ff;border:1.5px solid #253880;border-radius:12px;padding:16px;text-align:center;">
                    <div style="font-size:11px;font-weight:bold;color:#1e3a8a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px;">Video 2 &bull; Ordering Guide</div>
                    <div style="font-size:15px;font-weight:bold;color:#0d1e3a;margin-bottom:8px;">&#9654; Solar Procurement Video</div>
                    <p style="margin:0 0 12px 0;font-size:12px;line-height:1.45;color:#475569;">
                      How to order 1kW&ndash;10kW DCR Combo Kits, unlock coupons &amp; track direct warehouse delivery.
                    </p>
                    <a href="${PROCUREMENT_VIDEO_LINK}" target="_blank" style="display:inline-block;background-color:#1e3a8a;color:#ffffff;font-size:12px;font-weight:bold;text-decoration:none;padding:9px 14px;border-radius:8px;border:1px solid #fbbf24;">
                      Watch Procurement Video &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Key Benefits Box -->
          <tr>
            <td style="padding:0 28px 20px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0d1e3a;border-radius:12px;padding:16px 20px;color:#ffffff;">
                <tr>
                  <td style="font-size:13px;font-weight:bold;color:#fde047;padding-bottom:8px;">Why EPC Partners Choose SolarKits in 2027:</td>
                </tr>
                <tr>
                  <td style="font-size:13px;line-height:1.75;color:#f1f5f9;">
                    &#10003; Verified ALMM / DCR Solar Combo Kits (1kW to Commercial)<br/>
                    &#10003; Wholesale B2B Pricing &amp; Exclusive New Year Coupon Offers<br/>
                    &#10003; Fast Regional Warehouse Dispatch Across India<br/>
                    &#10003; 100% GST Invoice &amp; Dedicated Partner Desk: <strong>+91 77779 39842</strong>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Primary CTA -->
          <tr>
            <td align="center" style="padding:4px 28px 28px 28px;">
              <a href="${SIGNUP_URL}" target="_blank" style="display:inline-block;background-color:#d97706;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 30px;border-radius:10px;border:2px solid #fde047;">
                Complete Your Free EPC Sign-Up Now &rarr;
              </a>
              <p style="margin:12px 0 0 0;font-size:12px;color:#64748b;">
                Need onboarding help? Call or WhatsApp our desk at <strong>+91 77779 39842</strong>
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" style="background-color:#f1f5f9;padding:14px 20px;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;">
              SolarKits India &bull; B2B Solar Kits &amp; Procurement Platform<br/>
              If you wish to unsubscribe from our updates, click <a href="{{unsubscribe_url}}" target="_blank" style="color:#1e3a8a;text-decoration:underline;">here</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const EMAIL_PLAIN = `Happy New Year 2027, {{name}}!

Wishing you & {{company_name}} a bright and profitable 2027 with SolarKits India.

Complete your free EPC Sign-Up in under 2 minutes and watch both quick video guides below:
1. EPC Sign-Up Video Guide: ${EPC_SIGNUP_VIDEO_LINK}
2. Solar Procurement Video Guide: ${PROCUREMENT_VIDEO_LINK}

Complete EPC Sign-Up Now: ${SIGNUP_URL}
Need help? Call or WhatsApp SolarKits Desk: +91 77779 39842

Unsubscribe: {{unsubscribe_url}}`;

const emailTemplate = {
  name: 'Happy New Year 2027 — EPC Sign-Up & Procurement Campaign (Video Ready)',
  channel: 'email',
  purpose: 'epc_onboarding',
  sub_heading: 'EPC Onboarding & KYC Verification',
  type: 'marketing',
  tags: ['new-year-2027', 'epc-signup', 'procurement', 'video-campaign'],
  is_active: true,
  subject: EMAIL_SUBJECT,
  preview_text: EMAIL_PREVIEW,
  html_content: EMAIL_HTML,
  plain_text: EMAIL_PLAIN,
  banner_url: NY_BANNER_URL,
  brochure_pdf_url: '',
  language: 'en',
  category: 'MARKETING',
  header_type: 'NONE',
  wa_status: 'DRAFT',
  meta_template_id: null,
  rejection_reason: null,
  last_synced_at: null,
  version: 1,
  sample_values: {
    name: 'Partner',
    company_name: 'Your Solar Company',
    state_name: 'Gujarat',
  },
  dynamic_data_config: { enabled: false },
  dynamic_variables: ['{{name}}', '{{company_name}}', '{{state_name}}', '{{unsubscribe_url}}'],
  blocks_json: null,
  thumbnail_url: NY_BANNER_URL,
  buttons: [],
};

const waTemplate = {
  name: 'Happy New Year 2027 — EPC Sign-Up & Procurement (WA Video)',
  channel: 'whatsapp',
  purpose: 'epc_onboarding',
  sub_heading: 'EPC Onboarding & KYC Verification',
  type: 'marketing',
  tags: ['new-year-2027', 'epc-signup', 'procurement', 'video-campaign'],
  is_active: true,
  wa_template_name: 'sk_ny2027_epc_signup_video_v1',
  language: 'en',
  category: 'MARKETING',
  header_type: 'IMAGE',
  header_text: '',
  header_media_url: NY_BANNER_URL,
  body_text:
    'Happy New Year 2027, {{1}}! 🎉\n\nGrow *{{2}}* this year with SolarKits India — India\'s B2B solar kit & procurement platform.\n\nComplete your free EPC Sign-Up in 2 minutes & watch our quick video guides:\n1) EPC Sign-Up Step-by-Step Video\n2) Solar Kit Procurement Video\n\nTap below to watch & unlock exclusive 2027 wholesale offers! Reply STOP to opt out.',
  footer_text: 'SolarKits India | Help Desk: +91 77779 39842',
  buttons: [
    {
      type: 'URL',
      text: 'EPC Sign-Up Video',
      url: EPC_SIGNUP_VIDEO_LINK,
      is_tracked: true,
      meta_url: null,
    },
    {
      type: 'URL',
      text: 'Procurement Video',
      url: PROCUREMENT_VIDEO_LINK,
      is_tracked: true,
      meta_url: null,
    },
    {
      type: 'PHONE_NUMBER',
      text: 'Call SolarKits Desk',
      phone_number: '+917777939842',
      is_tracked: false,
    },
  ],
  wa_status: 'DRAFT',
  meta_template_id: null,
  rejection_reason: null,
  last_synced_at: null,
  version: 1,
  sample_values: { '1': 'Partner', '2': 'Your Solar Company' },
  dynamic_data_config: { enabled: false },
  dynamic_variables: ['{{name}}', '{{company_name}}'],
  blocks_json: null,
  thumbnail_url: NY_BANNER_URL,
};

(async () => {
  await mongoose.connect(TARGET_URI, { serverSelectionTimeoutMS: 10000 });
  const dbName = mongoose.connection.name;
  const col = mongoose.connection.db.collection('marketing_templates');
  const now = new Date();

  const results = [];
  for (const tpl of [emailTemplate, waTemplate]) {
    const res = await col.findOneAndUpdate(
      { name: tpl.name, channel: tpl.channel },
      {
        $set: { ...tpl, updated_at: now },
        $setOnInsert: {
          created_at: now,
          sent_count: 0,
          opened_or_read_count: 0,
          click_count: 0,
          last_tested_at: null,
          last_test_target: null,
          last_error: null,
          last_error_source: null,
          created_by: null,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    results.push({ db: dbName, channel: tpl.channel, id: res?._id?.toString(), name: tpl.name });
  }
  console.log('TEMPLATES_SEEDED:', JSON.stringify(results));
  await mongoose.disconnect();
})().catch((err) => {
  console.error('SEED_FAILED:', err.message);
  process.exit(1);
});
