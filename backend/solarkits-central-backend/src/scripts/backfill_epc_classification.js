/**
 * backfill_epc_classification.js
 *
 * One-time idempotent migration & backfill script for the Dynamic EPC Types Engine.
 * Usage:
 *   node src/scripts/backfill_epc_classification.js --dry-run
 *   node src/scripts/backfill_epc_classification.js --apply
 *
 * What it does:
 *   1. Seeds the 3 core categories (Tagging & Source, Database & GST, Region Urban/Rural)
 *      and upgrades existing epc_types rows non-destructively with hierarchy & rule_group.
 *   2. Backfills gst_verification_logs.registration_date from existing response_snapshot
 *      (zero paid external API calls!).
 *   3. Preserves legacy manual epc_type values (e.g. Government Contractor, Tender Bidder)
 *      into epc_tags / epc_tag_ids so GST verification/orders never overwrite them.
 *   4. Recomputes classification_snapshot, verified_epc_subtype, gstin_registered_at,
 *      gst_state_code, and gst_location_category across all EPC records.
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const isApply = process.argv.includes('--apply');

const {
  EpcAccount,
  EpcType,
  GstVerificationLog,
} = require('../modules/admin-panel/models/india_solarshop_db');
const { EpcCompany } = require('../modules/admin-panel/models/india_core_db');
const { parseValidDate, resolveGstGeoRefs, extractPincode } = require('../modules/admin-panel/services/gst.verification.service');
const {
  ensureDefaultTaxonomy,
  syncAllClassificationSnapshots,
  slugify,
} = require('../modules/admin-panel/services/epc.classification.service');

const GENERIC_LIFECYCLE_LABELS = new Set([
  'registered epc',
  'verified epc',
  'buyer epc',
  'new epc',
  'experienced epc',
  'solar epc contractor',
]);

async function run() {
  console.log(`\n=== EPC Classification Backfill (${isApply ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===\n`);

  // 1. Backfill gst_verification_logs.registration_date & derived geo refs
  const logsMissingDate = await GstVerificationLog.find({
    is_valid: true,
    $or: [{ registration_date: null }, { derived_district_id: null }],
  }).lean();

  let gstLogRecoverable = 0;
  let gstLogGeoRecoverable = 0;
  for (const log of logsMissingDate) {
    const rawDate =
      log.registration_date ||
      log.response_snapshot?.data?.date_of_registration ||
      log.response_snapshot?.data?.rgdt ||
      null;
    const parsed = parseValidDate(rawDate);
    const patch = {};
    if (!log.registration_date && parsed) {
      patch.registration_date = parsed;
      gstLogRecoverable += 1;
    }
    if (!log.derived_district_id) {
      const pin = extractPincode({
        principal_address: log.principal_address,
        address: log.response_snapshot?.data?.address,
      });
      const geoRefs = await resolveGstGeoRefs({
        registration_state: log.registration_state || log.response_snapshot?.data?.pradr?.addr?.stcd,
        district_name: log.principal_address?.addr?.dst || log.principal_address?.dst || log.response_snapshot?.data?.pradr?.addr?.dst,
        pincode: pin,
      });
      if (geoRefs.derivedStateId && !log.derived_state_id) patch.derived_state_id = geoRefs.derivedStateId;
      if (geoRefs.derivedDistrictId) {
        patch.derived_district_id = geoRefs.derivedDistrictId;
        gstLogGeoRecoverable += 1;
      }
    }
    if (isApply && Object.keys(patch).length > 0) {
      await GstVerificationLog.updateOne({ _id: log._id }, { $set: patch });
    }
  }
  console.log(`1. GST Logs scanned: ${logsMissingDate.length} | dates recoverable: ${gstLogRecoverable} | districts recoverable: ${gstLogGeoRecoverable}`);

  // 2. Seed taxonomy in apply mode (or report in dry-run)
  if (isApply) {
    await ensureDefaultTaxonomy({ force: true });
    console.log('2. Default 3 categories, core types, sub-types & rules seeded/upgraded.');
  } else {
    console.log('2. [Dry-run] Would seed/upgrade 3 categories + default system types/sub-types.');
  }

  // 3. Preserve legacy manual epc_type values into epc_tags / epc_tag_ids
  const allTypes = await EpcType.find({ deleted_at: null }).lean();
  const typeBySlug = new Map(allTypes.map((t) => [slugify(t.code || t.name), t]));

  const accountsWithLegacyType = await EpcAccount.find({
    deleted_at: null,
    epc_type: { $nin: [null, ''] },
  }).select('_id epc_type epc_type_id epc_tags epc_tag_ids').lean();

  let accTagsMigrated = 0;
  for (const a of accountsWithLegacyType) {
    const label = String(a.epc_type || '').trim();
    if (!label || GENERIC_LIFECYCLE_LABELS.has(label.toLowerCase())) continue;
    const matchedType = typeBySlug.get(slugify(label));
    const hasTag = (a.epc_tags || []).some((t) => String(t).toLowerCase() === label.toLowerCase());
    if (hasTag) continue;
    accTagsMigrated += 1;
    if (isApply) {
      const update = { $addToSet: { epc_tags: matchedType?.name || label } };
      if (matchedType?._id) update.$addToSet.epc_tag_ids = matchedType._id;
      await EpcAccount.updateOne({ _id: a._id }, update);
    }
  }

  let compTagsMigrated = 0;
  if (EpcCompany) {
    const compsWithLegacyType = await EpcCompany.find({
      deleted_at: null,
      epc_type: { $nin: [null, ''] },
    }).select('_id epc_type epc_tags epc_tag_ids').lean();

    for (const c of compsWithLegacyType) {
      const label = String(c.epc_type || '').trim();
      if (!label || GENERIC_LIFECYCLE_LABELS.has(label.toLowerCase())) continue;
      const matchedType = typeBySlug.get(slugify(label));
      const hasTag = (c.epc_tags || []).some((t) => String(t).toLowerCase() === label.toLowerCase());
      if (hasTag) continue;
      compTagsMigrated += 1;
      if (isApply) {
        const update = { $addToSet: { epc_tags: matchedType?.name || label } };
        if (matchedType?._id) update.$addToSet.epc_tag_ids = matchedType._id;
        await EpcCompany.updateOne({ _id: c._id }, update);
      }
    }
  }
  console.log(`3. Legacy manual tags preserved: ${accTagsMigrated} accounts, ${compTagsMigrated} directory companies.`);

  // 4. Sync classification snapshots
  if (isApply) {
    const res = await syncAllClassificationSnapshots();
    console.log('4. Snapshot sync complete:', JSON.stringify(res.summary, null, 2));
  } else {
    console.log('4. [Dry-run] Run with --apply to write changes to MongoDB.');
  }

  console.log('\n=== Done ===\n');
  process.exit(0);
}

run().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
