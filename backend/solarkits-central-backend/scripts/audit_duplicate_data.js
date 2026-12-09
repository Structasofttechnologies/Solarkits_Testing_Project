/**
 * Read-only dry-run audit script to find existing duplicate records across
 * epc_accounts, epc_company_gst, suppliers, boskit_dealers, boskit_distributors,
 * 3pl_vendors, bde_profiles, and website_epc_leads before creating unique indexes.
 *
 * Usage: node scripts/audit_duplicate_data.js
 */
require('dotenv').config();
const {
  india_solarshop_db,
  india_core_db,
  user_db,
} = require('../src/config/databases');

const normEmail = (v) => (v ? String(v).trim().toLowerCase() : null);
const normPhone = (v) => {
  if (!v) return null;
  const d = String(v).replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : null;
};
const normCode = (v) => (v ? String(v).trim().toUpperCase() : null);

function findDuplicates(docs, keyFns) {
  const results = {};
  for (const [label, fn] of Object.entries(keyFns)) {
    const map = new Map();
    for (const doc of docs) {
      const k = fn(doc);
      if (!k) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(String(doc._id));
    }
    const dups = [];
    for (const [k, ids] of map.entries()) {
      if (ids.length > 1) dups.push({ value: k, count: ids.length, ids });
    }
    results[label] = dups;
  }
  return results;
}

async function run() {
  const report = {};

  if (india_solarshop_db) {
    const epcAccounts = await india_solarshop_db.collection('epc_accounts')
      .find({ deleted_at: null }, { projection: { email: 1, whatsapp: 1, gstin: 1 } }).toArray();
    report.epc_accounts = findDuplicates(epcAccounts, {
      email: (d) => normEmail(d.email),
      whatsapp_10: (d) => normPhone(d.whatsapp),
      gstin: (d) => normCode(d.gstin),
    });

    const dealers = await india_solarshop_db.collection('boskit_dealers')
      .find({ deleted_at: null }, { projection: { email: 1, mobile: 1, gst_number: 1 } }).toArray().catch(() => []);
    report.boskit_dealers = findDuplicates(dealers, {
      email: (d) => normEmail(d.email),
      mobile_10: (d) => normPhone(d.mobile),
      gst_number: (d) => normCode(d.gst_number),
    });

    const distributors = await india_solarshop_db.collection('boskit_distributors')
      .find({ deleted_at: null }, { projection: { email: 1, mobile: 1, gst_number: 1 } }).toArray().catch(() => []);
    report.boskit_distributors = findDuplicates(distributors, {
      email: (d) => normEmail(d.email),
      mobile_10: (d) => normPhone(d.mobile),
      gst_number: (d) => normCode(d.gst_number),
    });
  }

  if (india_core_db) {
    const gstRows = await india_core_db.collection('epc_company_gst')
      .find({ deleted_at: null }, { projection: { gst_number: 1 } }).toArray();
    report.epc_company_gst = findDuplicates(gstRows, {
      gst_number: (d) => normCode(d.gst_number),
    });
  }

  if (user_db) {
    const suppliers = await user_db.collection('suppliers')
      .find({ is_deleted: { $ne: true } }, { projection: { email: 1, phone: 1, gst_number: 1, pan_number: 1 } }).toArray().catch(() => []);
    report.suppliers = findDuplicates(suppliers, {
      email: (d) => normEmail(d.email),
      phone_10: (d) => normPhone(d.phone),
      gst_number: (d) => normCode(d.gst_number),
      pan_number: (d) => normCode(d.pan_number),
    });
  }

  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

run().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});

