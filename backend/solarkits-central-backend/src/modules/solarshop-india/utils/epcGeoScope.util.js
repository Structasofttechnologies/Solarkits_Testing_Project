const GeoLevel1 = require("../models/geolocation_db/geo_level_1.schema");
const GeoLevel2 = require("../models/geolocation_db/geo_level_2.schema");
const EpcCompany = require("../models/india_core_db/epc_companies.schema");
const EpcCompanyGst = require("../models/india_core_db/epc_company_gst.schema");
const EpcAccountLocation = require("../models/india_solarshop_db/epc_account_locations.schema");
const EpcOffice = require("../models/india_solarshop_db/epc_offices.schema");
const EpcWarehouse = require("../models/india_solarshop_db/epc_warehouses.schema");
const { getStateNameFromGstCode } = require("../../../utils/gstStateCodes");
const { normalizeGeoName, normalizeGeoKey } = require("../../../utils/geoNormalize.util");

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const INVALID_GST_PLACEHOLDERS = new Set(["PENDING", "UNREGISTERED", "N/A", "NA", "NONE", "NULL", "UNDEFINED"]);
function isValidGstinValue(gstin) {
  if (!gstin) return false;
  const cleaned = String(gstin).trim().toUpperCase();
  if (!cleaned || INVALID_GST_PLACEHOLDERS.has(cleaned)) return false;
  return /^[0-9]{2}[A-Z0-9]{13}$/.test(cleaned);
}

async function findGeoStateByName(name) {
  if (!name) return null;
  return GeoLevel1.findOne({
    name: new RegExp(`^${escapeRegex(name.trim())}$`, "i"),
    $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
  })
    .select("name is_active")
    .lean();
}

/**
 * Resolves ALL verified/registered GSTINs, States, and Districts for an EPC account
 * dynamically from MongoDB (`EpcCompanyGst`, `EpcAccountLocation`, `EpcOffice`, `EpcCompany`, `EpcAccount`).
 */
async function resolveEpcRegisteredGeoAndGst(accountDoc) {
  if (!accountDoc) {
    return {
      primaryLocation: null,
      registeredStates: [],
      registeredDistricts: [],
      gstNumbers: [],
      gstCount: 0,
      gstin: null,
      stateDoc: null,
      districtDoc: null,
    };
  }

  const companyId = accountDoc.company_id || null;

  const [accountLocations, companyGsts, companyPendingGsts, companyDoc, offices, verifiedWarehouses] = await Promise.all([
    EpcAccountLocation.find({ account_id: accountDoc._id, deleted_at: null })
      .sort({ is_primary: -1, created_at: 1 })
      .lean(),
    companyId
      ? EpcCompanyGst.find({
          company_id: companyId,
          deleted_at: null,
          verification_status: { $in: ["verified_automatic", "verified_admin"] }
        }).lean()
      : Promise.resolve([]),
    companyId
      ? EpcCompanyGst.find({
          company_id: companyId,
          deleted_at: null,
          verification_status: { $in: ["pending_admin", "rejected"] }
        }).select("state_id").lean()
      : Promise.resolve([]),
    companyId
      ? EpcCompany.findOne({ _id: companyId, deleted_at: null })
          .select("working_states name legal_name brand_name")
          .lean()
      : Promise.resolve(null),
    EpcOffice.find({
      deleted_at: null,
      is_active: true,
      $or: [
        { account_id: accountDoc._id },
        ...(companyId ? [{ company_id: companyId }] : []),
      ],
    })
      .select("state_id district_id state_name district_name office_name is_home_office")
      .lean(),
    EpcWarehouse.find({
      deleted_at: null,
      gst_verification_status: "verified",
      status: "active",
      $or: [
        { account_id: accountDoc._id },
        ...(companyId ? [{ company_id: companyId }] : []),
      ],
    })
      .select("state_id district_id state_name district_name gstin warehouse_name pincode is_default")
      .lean(),
  ]);

  const stateCache = new Map();
  const districtCache = new Map();

  // Pre-batch all state & district IDs in 2 parallel $in queries instead of sequential findById loops
  const allStateIds = new Set();
  const allDistrictIds = new Set();
  for (const r of companyGsts) if (r.state_id) allStateIds.add(String(r.state_id));
  for (const loc of accountLocations) {
    if (loc.state_id) allStateIds.add(String(loc.state_id));
    if (loc.district_id) allDistrictIds.add(String(loc.district_id));
  }
  for (const off of offices) {
    if (off.state_id) allStateIds.add(String(off.state_id));
    if (off.district_id) allDistrictIds.add(String(off.district_id));
  }
  for (const wh of verifiedWarehouses) {
    if (wh.state_id) allStateIds.add(String(wh.state_id));
    if (wh.district_id) allDistrictIds.add(String(wh.district_id));
  }
  if (Array.isArray(accountDoc.states)) accountDoc.states.forEach(id => id && allStateIds.add(String(id)));
  if (Array.isArray(companyDoc?.working_states)) companyDoc.working_states.forEach(id => id && allStateIds.add(String(id)));
  if (Array.isArray(accountDoc.districts)) accountDoc.districts.forEach(id => id && allDistrictIds.add(String(id)));

  const [prefetchedStates, prefetchedDistricts] = await Promise.all([
    allStateIds.size > 0
      ? GeoLevel1.find({ _id: { $in: Array.from(allStateIds) } }).select("name is_active").lean().catch(() => [])
      : Promise.resolve([]),
    allDistrictIds.size > 0
      ? GeoLevel2.find({ _id: { $in: Array.from(allDistrictIds) } }).select("name level_1").lean().catch(() => [])
      : Promise.resolve([]),
  ]);
  for (const s of prefetchedStates) stateCache.set(String(s._id), s);
  for (const d of prefetchedDistricts) districtCache.set(String(d._id), d);

  const getStateDocById = async (sId) => {
    if (!sId) return null;
    const key = String(sId);
    if (stateCache.has(key)) return stateCache.get(key);
    const doc = await GeoLevel1.findById(sId).select("name is_active").lean().catch(() => null);
    stateCache.set(key, doc);
    return doc;
  };
  const getDistrictDocById = async (dId) => {
    if (!dId) return null;
    const key = String(dId);
    if (districtCache.has(key)) return districtCache.get(key);
    const doc = await GeoLevel2.findById(dId).select("name level_1").lean().catch(() => null);
    districtCache.set(key, doc);
    return doc;
  };

  const registeredStatesMap = new Map();
  const seenStateKeys = new Set();
  const addRegisteredState = (doc) => {
    if (!doc || !doc._id) return;
    const idStr = doc._id.toString();
    const normName = normalizeGeoName(doc.name);
    const nameKey = normalizeGeoKey(normName);
    if (!registeredStatesMap.has(idStr) && (!nameKey || !seenStateKeys.has(nameKey))) {
      if (nameKey) seenStateKeys.add(nameKey);
      registeredStatesMap.set(idStr, { id: idStr, _id: idStr, name: normName });
    }
  };

  const registeredDistrictsMap = new Map();
  const seenDistKeys = new Set();
  const addRegisteredDistrict = (doc, fallbackStateId = null) => {
    if (!doc || !doc._id) return;
    const idStr = doc._id.toString();
    const stateIdStr = (doc.level_1 || fallbackStateId || "").toString() || null;
    const normName = normalizeGeoName(doc.name);
    const distKey = `${stateIdStr || "all"}:${normalizeGeoKey(normName)}`;
    if (!registeredDistrictsMap.has(idStr) && (!normalizeGeoKey(normName) || !seenDistKeys.has(distKey))) {
      if (normalizeGeoKey(normName)) seenDistKeys.add(distKey);
      registeredDistrictsMap.set(idStr, {
        id: idStr,
        _id: idStr,
        name: normName,
        ...(stateIdStr ? { state_id: stateIdStr } : {}),
      });
    }
  };

  // 1. Resolve all GSTINs from EpcCompanyGst + primary account.gstin (1 verified GSTIN per state)
  const gstMap = new Map();
  const verifiedGstStateIds = new Set();
  const verifiedGstStateNames = new Set();
  const markVerifiedGstState = (stDoc, fallbackStateName) => {
    if (stDoc?._id) verifiedGstStateIds.add(stDoc._id.toString());
    const nm = normalizeGeoKey(stDoc?.name || fallbackStateName || "");
    if (nm) verifiedGstStateNames.add(nm);
  };
  const resolveStateForGstRecord = async (stateId, gstNumber) => {
    let stDoc = await getStateDocById(stateId);
    if (!stDoc && gstNumber && gstNumber.length >= 2) {
      const codeStateName = getStateNameFromGstCode(gstNumber.slice(0, 2));
      if (codeStateName) {
        stDoc = await findGeoStateByName(codeStateName);
      }
    }
    return stDoc;
  };

  for (const gstRec of companyGsts) {
    const cleanGst = String(gstRec.gst_number || "").trim().toUpperCase();
    if (!isValidGstinValue(cleanGst)) continue;
    const stDoc = await resolveStateForGstRecord(gstRec.state_id, cleanGst);
    if (stDoc) addRegisteredState(stDoc);
    markVerifiedGstState(stDoc, getStateNameFromGstCode(cleanGst.slice(0, 2)));
    if (!gstMap.has(cleanGst)) {
      gstMap.set(cleanGst, {
        gstin: cleanGst,
        state_id: stDoc ? stDoc._id.toString() : gstRec.state_id ? gstRec.state_id.toString() : null,
        state_name: stDoc ? stDoc.name : getStateNameFromGstCode(cleanGst.slice(0, 2)) || null,
        is_verified: true,
        source: "company_gst",
      });
    }
  }

  const isAccountGstVerified =
    Boolean(accountDoc.is_gstin_active) ||
    Boolean(accountDoc.gstin_verified_at) ||
    ["verified_automatic", "verified_admin"].includes(accountDoc.gst_verification_status);

  if (isValidGstinValue(accountDoc.gstin) && isAccountGstVerified) {
    const accGst = String(accountDoc.gstin).trim().toUpperCase();
    if (accGst) {
      const stDoc = await resolveStateForGstRecord(null, accGst);
      if (stDoc) addRegisteredState(stDoc);
      markVerifiedGstState(stDoc, getStateNameFromGstCode(accGst.slice(0, 2)));
      if (!gstMap.has(accGst)) {
        gstMap.set(accGst, {
          gstin: accGst,
          state_id: stDoc ? stDoc._id.toString() : null,
          state_name: stDoc ? stDoc.name : getStateNameFromGstCode(accGst.slice(0, 2)) || null,
          is_verified: true,
          source: "account_login",
        });
      }
    }
  }

  // 2. Collect all locations from EpcAccountLocation (including primary and additional)
  let primaryStateDoc = null;
  let primaryDistrictDoc = null;

  for (const loc of accountLocations) {
    const [stDoc, dtDoc] = await Promise.all([
      getStateDocById(loc.state_id),
      getDistrictDocById(loc.district_id),
    ]);
    if (stDoc) addRegisteredState(stDoc);
    if (dtDoc) addRegisteredDistrict(dtDoc, stDoc?._id);

    if (loc.is_primary) {
      if (!primaryStateDoc && stDoc) primaryStateDoc = stDoc;
      if (!primaryDistrictDoc && dtDoc) primaryDistrictDoc = dtDoc;
    }
  }

  // 3. Collect states & districts from active verified EPC Offices
  for (const off of offices) {
    const [stDoc, dtDoc] = await Promise.all([
      getStateDocById(off.state_id),
      getDistrictDocById(off.district_id),
    ]);
    if (stDoc) addRegisteredState(stDoc);
    if (dtDoc) addRegisteredDistrict(dtDoc, stDoc?._id);
  }

  // 3B. Collect states, districts & GSTINs from verified & active EPC Warehouses
  for (const wh of verifiedWarehouses) {
    const [stDoc, dtDoc] = await Promise.all([
      getStateDocById(wh.state_id),
      getDistrictDocById(wh.district_id),
    ]);
    if (stDoc) addRegisteredState(stDoc);
    if (dtDoc) addRegisteredDistrict(dtDoc, stDoc?._id);

    const whGst = String(wh.gstin || "").trim().toUpperCase();
    const whStateId = stDoc ? stDoc._id.toString() : wh.state_id ? wh.state_id.toString() : null;
    const whStateName = stDoc ? stDoc.name : wh.state_name || getStateNameFromGstCode(whGst.slice(0, 2)) || null;
    const whStateKey = normalizeGeoKey(whStateName || "");
    const alreadyHasStateGst =
      (whStateId && verifiedGstStateIds.has(whStateId)) ||
      (whStateKey && verifiedGstStateNames.has(whStateKey));

    if (isValidGstinValue(whGst) && !alreadyHasStateGst && !gstMap.has(whGst)) {
      markVerifiedGstState(stDoc, whStateName);
      gstMap.set(whGst, {
        gstin: whGst,
        state_id: whStateId,
        state_name: whStateName,
        is_verified: true,
        source: "warehouse",
      });
    }
  }

  // 4. Collect account.states, company.working_states, account.state_name fallbacks
  const extraStateIds = [
    ...(Array.isArray(accountDoc.states) ? accountDoc.states : []),
    ...(Array.isArray(companyDoc?.working_states) ? companyDoc.working_states : []),
  ];
  for (const sId of extraStateIds) {
    const stDoc = await getStateDocById(sId);
    if (stDoc) {
      addRegisteredState(stDoc);
      if (!primaryStateDoc) primaryStateDoc = stDoc;
    }
  }

  if (!primaryStateDoc && accountDoc.state_name) {
    const stDoc = await findGeoStateByName(accountDoc.state_name);
    if (stDoc) {
      addRegisteredState(stDoc);
      primaryStateDoc = stDoc;
    }
  }

  // 5. Collect account.districts / district_name fallbacks
  if (Array.isArray(accountDoc.districts)) {
    for (const dId of accountDoc.districts) {
      const dtDoc = await getDistrictDocById(dId);
      if (dtDoc) {
        addRegisteredDistrict(dtDoc);
        if (!primaryDistrictDoc) primaryDistrictDoc = dtDoc;
      }
    }
  }

  if (!primaryDistrictDoc && accountDoc.district_name) {
    const distQuery = { name: new RegExp(`^${escapeRegex(accountDoc.district_name.trim())}$`, "i") };
    if (primaryStateDoc?._id) distQuery.level_1 = primaryStateDoc._id;
    const dtDoc = await GeoLevel2.findOne(distQuery).select("name level_1").lean().catch(() => null);
    if (dtDoc) {
      addRegisteredDistrict(dtDoc);
      primaryDistrictDoc = dtDoc;
    }
  }

  // Final primary fallback from collected maps
  if (!primaryStateDoc && registeredStatesMap.size > 0) {
    const firstState = registeredStatesMap.values().next().value;
    primaryStateDoc = { _id: firstState._id, name: firstState.name };
  }
  if (!primaryDistrictDoc && registeredDistrictsMap.size > 0) {
    const firstDist = registeredDistrictsMap.values().next().value;
    primaryDistrictDoc = { _id: firstDist._id, name: firstDist.name };
  }

  // Auto-repair missing primary EpcAccountLocation when both stateDoc & districtDoc resolve
  const existingPrimary = accountLocations.find((l) => l.is_primary);
  if (primaryStateDoc && primaryDistrictDoc && (!existingPrimary || !existingPrimary.state_id || !existingPrimary.district_id)) {
    try {
      await EpcAccountLocation.findOneAndUpdate(
        { account_id: accountDoc._id, is_primary: true },
        {
          account_id: accountDoc._id,
          state_id: primaryStateDoc._id,
          district_id: primaryDistrictDoc._id,
          is_primary: true,
          deleted_at: null,
        },
        { upsert: true }
      );
    } catch (locErr) {
      console.warn("EpcAccountLocation auto-repair notice:", locErr.message);
    }
  }

  const resolveDefaultPincodeForLocation = async (stDoc, dtDoc, allowAccountPin = true) => {
    const cleanSixDigit = (val) => {
      const s = String(val || "").trim();
      return /^\d{6}$/.test(s) ? s : null;
    };
    const dtIdStr = dtDoc?._id ? dtDoc._id.toString() : "";
    const stIdStr = stDoc?._id ? stDoc._id.toString() : "";

    // 1. Prefer verified warehouse pincode in the target district (default warehouse first)
    const sortedWhs = [...verifiedWarehouses].sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
    if (dtIdStr) {
      const distWh = sortedWhs.find((w) => w.district_id && String(w.district_id) === dtIdStr && cleanSixDigit(w.pincode));
      if (distWh) return cleanSixDigit(distWh.pincode);
    }

    // 2. Fallback to account pincode when allowed and district wasn't overridden
    if (allowAccountPin) {
      const accPin = cleanSixDigit(accountDoc.pincode);
      if (accPin) return accPin;
    }

    // 3. Fallback to first active pincode of the target district from GeoLevel2
    if (dtIdStr) {
      const dtWithPins = await GeoLevel2.findById(dtIdStr).select("pincodes").lean().catch(() => null);
      const firstActivePin = (dtWithPins?.pincodes || []).find((p) => p && p.is_active !== false && cleanSixDigit(p.pincode));
      if (firstActivePin) return cleanSixDigit(firstActivePin.pincode);
    }

    // 4. Last fallback: verified warehouse pincode in the same state
    if (stIdStr) {
      const stWh = sortedWhs.find((w) => w.state_id && String(w.state_id) === stIdStr && cleanSixDigit(w.pincode));
      if (stWh) return cleanSixDigit(stWh.pincode);
    }
    return null;
  };

  const originalPrimaryStateId = primaryStateDoc?._id ? primaryStateDoc._id.toString() : "";
  const originalPrimaryDistrictId = primaryDistrictDoc?._id ? primaryDistrictDoc._id.toString() : "";
  const primaryLocation =
    primaryStateDoc && primaryDistrictDoc
      ? {
          state: { id: primaryStateDoc._id.toString(), name: primaryStateDoc.name },
          district: { id: primaryDistrictDoc._id.toString(), name: primaryDistrictDoc.name },
          pincode: null,
        }
      : null;

  const isRestrictedSubUser = Boolean(
    accountDoc.parent_account_id &&
    accountDoc.role !== "admin" &&
    accountDoc.role !== "owner"
  );
  const allowedStateIds = isRestrictedSubUser && Array.isArray(accountDoc.states) && accountDoc.states.length > 0
    ? new Set(accountDoc.states.map(String))
    : null;
  const rawSubDistricts = accountDoc.assigned_districts?.length ? accountDoc.assigned_districts : accountDoc.districts;
  const allowedDistrictIds = isRestrictedSubUser && Array.isArray(rawSubDistricts) && rawSubDistricts.length > 0
    ? new Set(rawSubDistricts.map(String))
    : null;

  let registeredStates = Array.from(registeredStatesMap.values());
  let registeredDistricts = Array.from(registeredDistrictsMap.values());
  let gstNumbers = Array.from(gstMap.values());

  // Prevent unverified/pending/rejected GST states from leaking into Header/Pincode dropdowns
  // when the account already has at least one verified GST state.
  if (verifiedGstStateIds.size > 0 && Array.isArray(companyPendingGsts) && companyPendingGsts.length > 0) {
    const pendingOnlyStateIds = new Set(
      companyPendingGsts
        .map((g) => (g?.state_id ? String(g.state_id) : ""))
        .filter((sid) => sid && !verifiedGstStateIds.has(sid))
    );
    if (pendingOnlyStateIds.size > 0) {
      const filteredStates = registeredStates.filter((s) => !pendingOnlyStateIds.has(String(s.id || s._id)));
      if (filteredStates.length > 0) {
        registeredStates = filteredStates;
        registeredDistricts = registeredDistricts.filter(
          (d) => !d.state_id || !pendingOnlyStateIds.has(String(d.state_id))
        );
        if (primaryStateDoc && pendingOnlyStateIds.has(String(primaryStateDoc._id))) {
          const firstVerified = registeredStates[0];
          primaryStateDoc = { _id: firstVerified._id, name: firstVerified.name };
          if (primaryDistrictDoc && (!primaryDistrictDoc.level_1 || pendingOnlyStateIds.has(String(primaryDistrictDoc.level_1)))) {
            const firstDistInVerified = registeredDistricts.find(
              (d) => !d.state_id || String(d.state_id) === String(firstVerified._id)
            );
            primaryDistrictDoc = firstDistInVerified
              ? { _id: firstDistInVerified._id, name: firstDistInVerified.name }
              : null;
          }
        }
      }
    }
  }

  if (allowedStateIds) {
    registeredStates = registeredStates.filter((s) => allowedStateIds.has(String(s.id || s._id)));
    gstNumbers = gstNumbers.filter((g) => !g.state_id || allowedStateIds.has(String(g.state_id)));
    if (primaryStateDoc && !allowedStateIds.has(String(primaryStateDoc._id))) {
      const firstAllowedState = registeredStates[0] || null;
      primaryStateDoc = firstAllowedState ? { _id: firstAllowedState._id, name: firstAllowedState.name } : null;
    }
  }
  if (allowedDistrictIds) {
    registeredDistricts = registeredDistricts.filter((d) => allowedDistrictIds.has(String(d.id || d._id)));
    if (primaryDistrictDoc && !allowedDistrictIds.has(String(primaryDistrictDoc._id))) {
      const firstAllowedDist = registeredDistricts[0] || null;
      primaryDistrictDoc = firstAllowedDist ? { _id: firstAllowedDist._id, name: firstAllowedDist.name } : null;
    }
  }

  const wasOverridden =
    (primaryStateDoc?._id ? primaryStateDoc._id.toString() : "") !== originalPrimaryStateId ||
    (primaryDistrictDoc?._id ? primaryDistrictDoc._id.toString() : "") !== originalPrimaryDistrictId;
  const defaultPincode =
    primaryStateDoc && primaryDistrictDoc
      ? await resolveDefaultPincodeForLocation(primaryStateDoc, primaryDistrictDoc, !isRestrictedSubUser && !wasOverridden)
      : null;

  const scopedPrimaryLocation =
    primaryStateDoc && primaryDistrictDoc
      ? {
          state: { id: primaryStateDoc._id.toString(), name: primaryStateDoc.name },
          district: { id: primaryDistrictDoc._id.toString(), name: primaryDistrictDoc.name },
          pincode: defaultPincode,
        }
      : primaryLocation;

  return {
    primaryLocation: scopedPrimaryLocation,
    registeredStates,
    registeredDistricts,
    gstNumbers,
    gstCount: gstNumbers.length,
    gstin: isValidGstinValue(accountDoc.gstin) ? String(accountDoc.gstin).trim().toUpperCase() : (gstNumbers[0]?.gstin || null),
    stateDoc: primaryStateDoc,
    districtDoc: primaryDistrictDoc,
  };
}

module.exports = {
  resolveEpcRegisteredGeoAndGst,
};
