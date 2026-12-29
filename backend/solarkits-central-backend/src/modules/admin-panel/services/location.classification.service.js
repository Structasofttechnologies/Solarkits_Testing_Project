const mongoose = require('mongoose');
const GeoLevel2 = require('../models/geolocation_db/geolocation_level_2.schema');
const EpcAccount = require('../../solarshop-india/models/india_solarshop_db/epc_accounts.schema');
const EpcOffice = require('../../solarshop-india/models/india_solarshop_db/epc_offices.schema');

/**
 * Resolve an EPC or office location category ('urban' | 'rural' | 'unclassified')
 * from the configured Location Master (GeoLevel2 district + optional pincode-level override).
 */
async function resolveLocationCategory({ districtId = null, districtName = null, pincode = null } = {}) {
  const cleanPin = pincode ? String(pincode).trim() : '';
  const cleanDistName = districtName ? String(districtName).trim() : '';
  let district = null;

  if (districtId && mongoose.Types.ObjectId.isValid(districtId)) {
    district = await GeoLevel2.findById(districtId).select('area_type pincodes').lean();
  } else if (cleanPin) {
    district = await GeoLevel2.findOne({
      'pincodes.pincode': cleanPin,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    }).select('area_type pincodes').lean();
  }

  if (!district && cleanDistName) {
    const escaped = cleanDistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    district = await GeoLevel2.findOne({
      name: new RegExp(`^${escaped}$`, 'i'),
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    }).select('area_type pincodes').lean();
  }

  if (!district) {
    return 'unclassified';
  }

  // 1. Pincode-level classification takes precedence (essential for 'mixed' districts)
  if (cleanPin && Array.isArray(district.pincodes)) {
    const pinEntry = district.pincodes.find((p) => (p.pincode || '').trim() === cleanPin);
    if (pinEntry && (pinEntry.area_type === 'urban' || pinEntry.area_type === 'rural')) {
      return pinEntry.area_type;
    }
  }

  // 2. District-level classification if unambiguously urban or rural
  if (district.area_type === 'urban' || district.area_type === 'rural') {
    return district.area_type;
  }

  // 3. Mixed or unassigned districts without a classified pincode stay unclassified for Admin review
  return 'unclassified';
}

/**
 * Compute and persist location_category on an EPC account.
 */
async function syncEpcLocationCategory(epcId, { districtId = null, districtName = null, pincode = null, block_sub_district = undefined, village_town = undefined } = {}) {
  if (!epcId || !mongoose.Types.ObjectId.isValid(epcId)) return 'unclassified';
  const epc = await EpcAccount.findById(epcId).select('districts district_name pincode').lean();
  if (!epc) return 'unclassified';

  const resolvedDistrictId = districtId || (Array.isArray(epc.districts) && epc.districts.length > 0 ? epc.districts[0] : null);
  const resolvedDistrictName = districtName || epc.district_name || null;
  const resolvedPincode = pincode || epc.pincode || null;
  const category = await resolveLocationCategory({
    districtId: resolvedDistrictId,
    districtName: resolvedDistrictName,
    pincode: resolvedPincode
  });

  const updateSet = {
    location_category: category,
    location_classified_at: new Date()
  };
  if (block_sub_district !== undefined) updateSet.block_sub_district = block_sub_district;
  if (village_town !== undefined) updateSet.village_town = village_town;

  await EpcAccount.updateOne({ _id: epcId }, { $set: updateSet });
  bustEpcClassificationCache();
  return category;
}

/**
 * Auto-sync all EPC accounts & offices when Admin classifies or updates district(s).
 */
async function syncEpcsByDistrictIds(districtIds = []) {
  const validIds = (districtIds || [])
    .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  if (validIds.length === 0) return 0;

  const districts = await GeoLevel2.find({ _id: { $in: validIds } }).select('_id name area_type pincodes').lean();
  const distNames = districts.map((d) => d.name).filter(Boolean);
  const nameRegexes = distNames.map((n) => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));

  const [epcs, offices] = await Promise.all([
    EpcAccount.find({
      deleted_at: null,
      $or: [
        { districts: { $in: validIds } },
        ...(nameRegexes.length > 0 ? [{ district_name: { $in: nameRegexes } }] : [])
      ]
    }).select('_id districts district_name pincode').lean(),
    EpcOffice.find({
      deleted_at: null,
      district_id: { $in: validIds }
    }).select('_id account_id district_id district_name pincode is_home_office').lean()
  ]);

  let updated = 0;
  for (const off of offices) {
    const cat = await resolveLocationCategory({
      districtId: off.district_id,
      districtName: off.district_name,
      pincode: off.pincode
    });
    await EpcOffice.updateOne({ _id: off._id }, { $set: { location_category: cat } });
  }

  for (const epc of epcs) {
    const homeOff = offices.find((o) => String(o.account_id) === String(epc._id) && o.is_home_office);
    const cat = await resolveLocationCategory({
      districtId: homeOff?.district_id || (Array.isArray(epc.districts) && epc.districts[0]) || null,
      districtName: homeOff?.district_name || epc.district_name || null,
      pincode: homeOff?.pincode || epc.pincode || null
    });
    await EpcAccount.updateOne(
      { _id: epc._id },
      { $set: { location_category: cat, gst_location_category: cat, location_classified_at: new Date() } }
    );
    updated++;
  }

  // Also sync directory EpcCompany & EPCLead location_category for affected districts
  try {
    const { EpcCompany } = require('../models/india_core_db');
    const { EPCLead } = require('../models/india_solarshop_db');
    for (const d of districts) {
      const catVal = (d.area_type === 'urban' || d.area_type === 'rural') ? d.area_type : (d.area_type === 'mixed' ? 'mixed' : 'unclassified');
      const dRegex = d.name ? new RegExp(`^${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') : null;
      const conds = [{ district_id: d._id }, ...(dRegex ? [{ district_name: dRegex }] : [])];
      if (EpcCompany) {
        await EpcCompany.updateMany({ deleted_at: null, $or: conds }, { $set: { location_category: catVal } }).catch(() => {});
      }
      if (EPCLead) {
        await EPCLead.updateMany({ deleted_at: null, $or: conds }, { $set: { location_category: catVal } }).catch(() => {});
      }
    }
  } catch (_) {}

  bustEpcClassificationCache();
  return updated;
}

function bustEpcClassificationCache() {
  try {
    const { invalidateClassificationCache } = require('./epc.classification.service');
    invalidateClassificationCache();
  } catch (_) {}
}

/**
 * Sync any currently unclassified EPCs (e.g. existing EPCs created before district classification).
 */
async function syncUnclassifiedEpcs() {
  const unclassifiedEpcs = await EpcAccount.find({
    deleted_at: null,
    $or: [{ location_category: 'unclassified' }, { location_category: null }, { location_category: { $exists: false } }]
  }).select('_id districts district_name pincode').lean();

  if (unclassifiedEpcs.length === 0) return 0;

  const epcIds = unclassifiedEpcs.map((e) => e._id);
  const offices = await EpcOffice.find({
    account_id: { $in: epcIds },
    deleted_at: null
  }).select('account_id district_id district_name pincode is_home_office').lean();

  let synced = 0;
  for (const epc of unclassifiedEpcs) {
    const epcOffices = offices.filter((o) => String(o.account_id) === String(epc._id));
    const homeOff = epcOffices.find((o) => o.is_home_office) || epcOffices[0] || null;
    const cat = await resolveLocationCategory({
      districtId: homeOff?.district_id || (Array.isArray(epc.districts) && epc.districts[0]) || null,
      districtName: homeOff?.district_name || epc.district_name || null,
      pincode: homeOff?.pincode || epc.pincode || null
    });
    if (cat !== 'unclassified') {
      await EpcAccount.updateOne(
        { _id: epc._id },
        { $set: { location_category: cat, location_classified_at: new Date() } }
      );
      synced++;
    }
  }
  return synced;
}

module.exports = {
  resolveLocationCategory,
  syncEpcLocationCategory,
  syncEpcsByDistrictIds,
  syncUnclassifiedEpcs
};
