const { 
  GeoLevel0, GeoLevel1, GeoLevel2, GeoLevel3, GeoLevel4, 
  Cluster, Zone, ExcludedUrbanCity, ExcludedRuralCity 
} = require('../models/geolocation_db');
const { Level0: BoundaryLevel0, Level1: BoundaryLevel1, Level2: BoundaryLevel2 } = require('../models/boundary_db');
const { CmsUser, Otp } = require('../models/user_db');
const bcrypt = require('bcrypt');
const { sendOTP } = require("../utils/nodemailer");
const { geolocation_db } = require("../config/databases");
const mongoose = require("mongoose");
const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { FranchiseeCluster } = require('../models/india_solarshop_db');
const {
  normalizeGeoName,
  normalizeGeoKey,
  validateGeoName,
  validateCoordinates,
  validatePincode,
} = require('../../../utils/geoNormalize.util');
const NodeCache = require('node-cache');
const geoCountriesCache = new NodeCache({ stdTTL: 120, checkperiod: 30, useClones: false });
const geoEndpointCache = new NodeCache({ stdTTL: 600, checkperiod: 120, useClones: false });

const clearGeoCache = () => {
  geoCountriesCache.flushAll();
  geoEndpointCache.flushAll();
};

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Sends OTP for deactivation of country, state, or district.
 * Req Payload: { type, country, state, district }
 */
const deactivation_otp = async (req, res) => {
  try {
    const { type, country, state, district } = req.body;
    const { id } = req.user;

    if (!type) {
      return res.status(400).json({ status: "error", message: "type is required." });
    }
    if (!['country', 'state', 'district'].includes(type)) {
      return res.status(400).json({ status: "error", message: "Invalid type. Must be one of 'country', 'state', or 'district'." });
    }
    if (type === 'country' && !country) {
      return res.status(400).json({ status: "error", message: "country is required for type 'country'." });
    }
    if (type === 'state' && !state) {
      return res.status(400).json({ status: "error", message: "state is required for type 'state'." });
    }
    if (type === 'district' && !district) {
      return res.status(400).json({ status: "error", message: "district is required for type 'district'." });
    }

    const user = await CmsUser.findById(id);
    if (!user) {
      return res.status(404).json({ status: "error", message: "User not found." });
    }

    let entityName = "";
    let purpose = "";

    if (type === 'country') {
      const countryData = await GeoLevel0.findById(country);
      if (!countryData) return res.status(404).json({ status: "error", message: "Country not found." });
      entityName = countryData.name;
      purpose = 'deactivate_country';
    } else if (type === 'state') {
      const stateData = await GeoLevel1.findById(state);
      if (!stateData) return res.status(404).json({ status: "error", message: "State not found." });
      entityName = stateData.name;
      purpose = 'deactivate_state';
    } else if (type === 'district') {
      const districtData = await GeoLevel2.findById(district);
      if (!districtData) return res.status(404).json({ status: "error", message: "District not found." });
      entityName = districtData.name;
      purpose = 'deactivate_district';
    }

    const otp = await sendOTP(user.email, `Code for deactivate ${type}.`, `This OTP for deactivate ${entityName}.`);
    const hashed_otp = await bcrypt.hash(otp.otp, 10);
    const expires_at = new Date(Date.now() + 3 * 60 * 1000);

    await Otp.create({
      user_id: id,
      otp: hashed_otp,
      purpose,
      expires_at
    });

    return res.status(200).json({ status: "success", message: "OTP sent successfully." });
  } catch (err) {
    console.error("Γ¥î deactivation_otp error:", err);
    return res.status(500).json({
      status: "error",
      message: "Failed to send OTP",
      error: err.message,
    });
  }
};

/**
 * Fetches all countries with counts of active states, districts, clusters, and zones.
 * Optimized with parallel Promise.all execution and lean field projections.
 */
const get_countries = async (req, res) => {
  try {
    if (req.query.refresh !== 'true') {
      const cached = geoCountriesCache.get('countries_list_v1');
      if (cached) return res.status(200).json(cached);
    }
    // ΓöÇΓöÇ 1. Fetch countries & boundary metadata in parallel ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
    const [countries_raw, boundaries] = await Promise.all([
      GeoLevel0.find(
        { $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] },
        'name iso2 phone_code min_phone_length max_phone_length currency_name currency_code is_active'
      ).lean(),
      BoundaryLevel0.find({}, 'iso2 lat lng geometry_type').lean()
    ]);

    if (!countries_raw.length) {
      return res.status(200).json({ message: "Fetched all countries successfully.", status: "success", countries: [], data: [] });
    }

    const countryIds = countries_raw.map(c => c._id);

    // ΓöÇΓöÇ 2. Active states per country ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
    const stateGroups = await GeoLevel1.aggregate([
      { $match: { level_0: { $in: countryIds }, is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
      { $project: { level_0: 1 } },
      { $group: { _id: '$level_0', stateIds: { $push: '$_id' }, count: { $sum: 1 } } }
    ]);
    const stateMap = {};
    const allStateIds = [];
    for (const sg of stateGroups) {
      stateMap[sg._id.toString()] = { count: sg.count, stateIds: sg.stateIds };
      allStateIds.push(...sg.stateIds);
    }

    // ΓöÇΓöÇ 3. Active districts & clusters in parallel ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
    const [districtGroups, clusterGroups] = await Promise.all([
      allStateIds.length > 0 
        ? GeoLevel2.aggregate([
            { $match: { level_1: { $in: allStateIds }, is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
            { $project: { level_1: 1, pincodes_count: { $size: { $ifNull: ['$pincodes', []] } } } },
            { $group: { _id: '$level_1', count: { $sum: 1 }, pincodes_count: { $sum: '$pincodes_count' } } }
          ])
        : Promise.resolve([]),
      allStateIds.length > 0
        ? Cluster.aggregate([
            { $match: { level_1: { $in: allStateIds }, is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
            { $project: { level_1: 1 } },
            { $group: { _id: '$level_1', clusterIds: { $push: '$_id' }, count: { $sum: 1 } } }
          ])
        : Promise.resolve([])
    ]);

    const districtByState = {};
    const pincodesByState = {};
    for (const d of districtGroups) {
      districtByState[d._id.toString()] = d.count;
      pincodesByState[d._id.toString()] = d.pincodes_count || 0;
    }

    const clusterByState = {};
    const allClusterIds = [];
    for (const cg of clusterGroups) {
      clusterByState[cg._id.toString()] = { count: cg.count, clusterIds: cg.clusterIds };
      allClusterIds.push(...cg.clusterIds);
    }

    // ΓöÇΓöÇ 4. Zone counts per cluster ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
    const zoneByCluster = {};
    if (allClusterIds.length > 0) {
      const zoneGroups = await Zone.aggregate([
        { $match: { cluster: { $in: allClusterIds }, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
        { $project: { cluster: 1 } },
        { $group: { _id: '$cluster', count: { $sum: 1 } } }
      ]);
      for (const z of zoneGroups) zoneByCluster[z._id.toString()] = z.count;
    }

    // ΓöÇΓöÇ 5. Build final response ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
    const bMap = boundaries.reduce((acc, b) => { acc[b.iso2] = b; return acc; }, {});

    const countries = countries_raw.map(country => {
      const cId = country._id.toString();
      const sg = stateMap[cId] || { count: 0, stateIds: [] };
      let districtCount = 0, clusterCount = 0, zoneCount = 0, totalPincodesCount = 0;
      for (const sId of sg.stateIds) {
        const sIdStr = sId.toString();
        districtCount += districtByState[sIdStr] || 0;
        totalPincodesCount += pincodesByState[sIdStr] || 0;
        const cg = clusterByState[sIdStr] || { count: 0, clusterIds: [] };
        clusterCount += cg.count;
        for (const clId of (cg.clusterIds || [])) {
          zoneCount += zoneByCluster[clId.toString()] || 0;
        }
      }
      const b = bMap[country.iso2] || {};
      return {
        id: cId,
        _id: country._id,
        name: country.name,
        iso2: country.iso2,
        phone_code: country.phone_code,
        currency_name: country.currency_name,
        currency_code: country.currency_code,
        is_active: country.is_active,
        active_states_count: sg.count,
        active_districts_count: districtCount,
        total_pincodes_count: totalPincodesCount,
        active_clusters_count: clusterCount,
        active_zones_count: zoneCount,
        lat: b.lat || 0,
        lng: b.lng || 0,
        geometry: { type: b.geometry_type || 'Point', coordinates: [] },
        boundary: []
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const payload = {
      message: "Fetched all countries successfully.",
      status: "success",
      countries,
      data: countries,
    };
    geoCountriesCache.set('countries_list_v1', payload);
    return res.status(200).json(payload);
  } catch (err) {
    console.error("Γ¥î get_countries error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches all active countries.
 */
const get_active_countries = async (req, res) => {
  try {
    const countries = await GeoLevel0.find({ 
      is_active: true, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    }).sort({ name: 1 });
    const formatted = countries.map(c => ({ ...c.toObject({ virtuals: true }), id: c._id.toString() }));
    return res.status(200).json({
      message: "Fetched all active countries successfully.",
      status: "success",
      countries: formatted,
      data: formatted,
    });
  } catch (err) {
    console.error("Γ¥î get_active_countries error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches single country details by name.
 * Req Payload: { country }
 */
const get_country = async (req, res) => {
  try {
    const { country } = req.body;
    if (!country) {
      return res.status(400).json({
        message: "Country name is required.",
        status: "error",
      });
    }

    const geoData = await GeoLevel0.findOne({
      name: { $regex: new RegExp(`^${country}$`, "i") },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    });

    if (!geoData) {
      return res.status(404).json({ message: "Country not found.", status: "error" });
    }

    const boundaryData = await BoundaryLevel0.findOne({ iso2: geoData.iso2 });

    return res.status(200).json({
      message: "Fetched country successfully.",
      status: "success",
      country: {
        id: geoData._id.toString(),
        name: geoData.name,
        iso2: geoData.iso2,
        lat: boundaryData?.lat || 0,
        lng: boundaryData?.lng || 0,
        geometry: {
          type: boundaryData?.geometry_type || (boundaryData?.coordinates ? boundaryData.coordinates.type : 'Point'),
          coordinates: boundaryData?.coordinates?.coordinates || [],
        },
        boundary: boundaryData?.coordinates?.coordinates || [],
      },
    });
  } catch (err) {
    console.error("Γ¥î get_country error:", err);
    res.status(500).json({ message: "Internal server error.", error: err.message });
  }
};

/**
 * Activates a country.
 * Req Payload: { country_id }
 */
const activate_country = async (req, res) => {
  try {
    const { country_id } = req.body;
    if (!country_id) {
      return res.status(400).json({
        message: "country is required",
        status: "error",
      });
    }

    const country = await GeoLevel0.findById(country_id);
    if (!country) {
      return res.status(404).json({
        message: "Country not found",
        status: "error",
      });
    }

    if (country.is_active) {
      return res.status(200).json({
        message: "Country is already active.",
        status: "success",
        country,
      });
    }

    await GeoLevel0.updateOne({ _id: country_id }, { $set: { is_active: true } });
    clearGeoCache();

    return res.status(200).json({
      message: `Country '${country.name}' has been activated successfully.`,
      status: "success",
      country_id: country_id.toString(),
    });
  } catch (err) {
    console.error("Γ¥î activate country error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Deactivates a country after OTP verification.
 * Req Payload: { country_id, otp }
 */
const deactivate_country = async (req, res) => {
  try {
    const { country_id, otp } = req.body;
    const { id } = req.user;

    if (!country_id || !otp) {
      return res.status(400).json({
        message: "country_id and otp are required",
        status: "error",
      });
    }

    const otp_record = await Otp.findOne({ user_id: id, purpose: 'deactivate_country' }).sort({ created_at: -1 });
    if (!otp_record) {
      return res.status(404).json({ status: "error", message: "No OTP found. Please request a new OTP." });
    }
    if (new Date(otp_record.expires_at) < new Date()) {
      return res.status(410).json({ status: "error", message: "OTP has expired. Please request a new one." });
    }
    const is_otp_valid = await bcrypt.compare(otp, otp_record.otp);
    if (!is_otp_valid) {
      return res.status(400).json({ status: "error", message: "Invalid OTP. Please try again." });
    }

    const result = await deactivate_country_logic(country_id);
    if (!result.success) {
      return res.status(result.statusCode).json({ status: "error", message: result.message });
    }
    return res.status(result.statusCode).json({ 
      message: result.message, 
      status: "success", 
      country_id: result.data.id.toString() 
    });
  } catch (err) {
    console.error("Γ¥î deactivate_country error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

const deactivate_country_logic = async (country_id) => {
  try {
    const country = await GeoLevel0.findById(country_id);
    if (!country) return { success: false, statusCode: 404, message: "Country not found" };
    
    if (!country.is_active) {
      return { success: true, statusCode: 200, message: "Country is already deactivated.", data: country };
    }
    
    await GeoLevel0.updateOne({ _id: country_id }, { $set: { is_active: false } });
    return {
      success: true,
      statusCode: 200,
      message: `Country '${country.name}' has been deactivated successfully.`,
      data: { id: country_id.toString() }
    };
  } catch (err) {
    throw err;
  }
};

/**
 * Fetches states for a country with counts.
 * Req Payload: { country_id }
 */
const get_states = async (req, res) => {
  try {
    let country_id = req.params?.country_id || req.body?.country_id || req.query?.country_id || req.body?.country;
    const cacheKey = `states:${country_id || 'default'}`;
    res.set('Cache-Control', 'private, max-age=60');
    const cached = geoEndpointCache.get(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    let countryObjId = null;

    if (country_id && mongoose.Types.ObjectId.isValid(country_id)) {
      countryObjId = new mongoose.Types.ObjectId(country_id);
    } else if (country_id && typeof country_id === 'string') {
      const geoByName = await GeoLevel0.findOne({
        name: { $regex: new RegExp(`^${escapeRegex(country_id)}$`, "i") },
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).select('_id').lean();
      if (geoByName) countryObjId = geoByName._id;
    }

    if (!countryObjId) {
      const defaultCountry = await GeoLevel0.findOne({ 
        is_active: true, 
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
      }).select('_id').sort({ name: 1 }).lean();
      if (defaultCountry) countryObjId = defaultCountry._id;
    }

    if (!countryObjId) {
      return res.status(400).json({
        message: "country_id is required",
        status: "error",
      });
    }

    const geoCountry = await GeoLevel0.findById(countryObjId).select('_id iso2').lean();
    if (!geoCountry) {
      return res.status(404).json({ message: "Country not found", status: "error" });
    }

    const [states_raw, boundaryCountry] = await Promise.all([
      GeoLevel1.aggregate([
        { 
          $match: { 
            level_0: countryObjId, 
            $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
          } 
        },
        {
          $lookup: {
            from: 'geolocation_level_2',
            localField: '_id',
            foreignField: 'level_1',
            pipeline: [
              { $match: { is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
              { $project: { _id: 1, area_type: 1, pincode_count: { $size: { $ifNull: ['$pincodes', []] } } } }
            ],
            as: 'active_districts'
          }
        },
        {
          $lookup: {
            from: 'clusters',
            localField: '_id',
            foreignField: 'level_1',
            pipeline: [
              { $match: { is_active: true, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
              { $project: { _id: 1 } }
            ],
            as: 'active_clusters'
          }
        },
        {
          $lookup: {
            from: 'zones',
            let: { clusterIds: { $ifNull: ['$active_clusters._id', []] } },
            pipeline: [
              { $match: { $expr: { $in: ['$cluster', '$$clusterIds'] } } },
              { $match: { $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] } },
              { $project: { _id: 1 } }
            ],
            as: 'active_zones'
          }
        },
        {
          $project: {
            id: { $toString: '$_id' },
            name: 1,
            is_active: 1,
            lat: { $ifNull: ['$lat', 0] },
            lng: { $ifNull: ['$lng', 0] },
            expected_districts_count: { $ifNull: ['$expected_districts_count', 0] },
            expected_pincodes_count: { $ifNull: ['$expected_pincodes_count', 0] },
            state_pincodes_count: { $size: { $ifNull: ['$pincodes', []] } },
            pincodes: { $ifNull: ['$pincodes', []] },
            active_districts_count: { $size: { $ifNull: ['$active_districts', []] } },
            urban_districts_count: {
              $size: {
                $filter: { input: { $ifNull: ['$active_districts', []] }, as: 'd', cond: { $eq: ['$$d.area_type', 'urban'] } }
              }
            },
            rural_districts_count: {
              $size: {
                $filter: { input: { $ifNull: ['$active_districts', []] }, as: 'd', cond: { $eq: ['$$d.area_type', 'rural'] } }
              }
            },
            total_pincodes_count: { $sum: '$active_districts.pincode_count' },
            active_clusters_count: { $size: { $ifNull: ['$active_clusters', []] } },
            active_zones_count: { $size: { $ifNull: ['$active_zones', []] } }
          }
        },
        { $sort: { name: 1 } }
      ]),
      BoundaryLevel0.findOne({ iso2: geoCountry.iso2 }).select('_id').lean()
    ]);

    // Merge boundary data
    let bMap = {};
    if (boundaryCountry) {
      const boundaries = await BoundaryLevel1.find({ level_0: boundaryCountry._id }).select('name lat lng geometry_type').lean();
      bMap = boundaries.reduce((acc, b) => { acc[b.name.toLowerCase()] = b; return acc; }, {});
    }

    const states = states_raw.map(s => {
      const b = bMap[s.name.toLowerCase()] || {};
      return {
        ...s,
        lat: b.lat || 0,
        lng: b.lng || 0,
        geometry: {
          type: b.geometry_type || 'Point',
          coordinates: []
        },
        boundary: []
      };
    });

    const responseBody = {
      message: "Fetched states successfully.",
      status: "success",
      states,
      data: states,
    };
    geoEndpointCache.set(cacheKey, responseBody);
    return res.status(200).json(responseBody);
  } catch (err) {
    console.error("Γ¥î get_states error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches all active states for a country.
 * Req Payload: { country_id }
 */
const get_active_states = async (req, res) => {
  try {
    const country_id = req.body?.country_id || req.query?.country_id || req.body?.country;
    const cacheKey = `active_states:${country_id || 'all'}`;
    res.set('Cache-Control', 'private, max-age=60');
    const cached = geoEndpointCache.get(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    const query = { 
      is_active: true, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    };
    if (country_id) query.level_0 = country_id;

    const states = await GeoLevel1.find(query).sort({ name: 1 }).lean();
    const formatted = states.map(s => ({ ...s, id: s._id.toString(), country_id: s.level_0 ? s.level_0.toString() : null }));
    const responseBody = {
      message: "Fetched all active states successfully.",
      status: "success",
      states: formatted,
      data: formatted,
    };
    geoEndpointCache.set(cacheKey, responseBody);
    return res.status(200).json(responseBody);
  } catch (err) {
    console.error("Γ¥î get_active_states error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches details for a single state.
 * Req Payload: { state, country }
 */
const get_state = async (req, res) => {
  try {
    const { state, country } = req.body;

    if (!state || !country) {
      return res.status(400).json({
        message: "Both state and country names are required.",
        status: "error",
      });
    }

    const country_doc = await GeoLevel0.findOne({
      name: { $regex: new RegExp(`^${country}$`, "i") },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    });

    if (!country_doc) {
      return res.status(404).json({
        message: `Country "${country}" not found.`,
        status: "error",
      });
    }

    const geoData = await GeoLevel1.findOne({
      name: { $regex: new RegExp(`^${state}$`, "i") },
      level_0: country_doc._id,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    });

    if (!geoData) {
      return res.status(404).json({ message: `State "${state}" not found under country "${country}".`, status: "error" });
    }

    const boundaryCountry = await BoundaryLevel0.findOne({ iso2: country_doc.iso2 });
    let boundaryData = null;
    if (boundaryCountry) {
      boundaryData = await BoundaryLevel1.findOne({ level_0: boundaryCountry._id, name: { $regex: new RegExp(`^${state}$`, "i") } });
    }

    return res.status(200).json({
      message: "Fetched state successfully.",
      status: "success",
      state: {
        id: geoData._id.toString(),
        name: geoData.name,
        lat: boundaryData?.lat || 0,
        lng: boundaryData?.lng || 0,
        geometry: {
          type: boundaryData?.geometry_type || (boundaryData?.coordinates ? boundaryData.coordinates.type : 'Point'),
          coordinates: boundaryData?.coordinates?.coordinates || [],
        },
        boundary: boundaryData?.coordinates?.coordinates || [],
      },
    });
  } catch (err) {
    console.error("Γ¥î get_state error:", err);
    res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Activates a state.
 * Req Payload: { state_id }
 */
const activate_state = async (req, res) => {
  try {
    const { state_id } = req.body;
    if (!state_id) {
      return res.status(400).json({
        message: "state_id is required",
        status: "error",
      });
    }

    const state = await GeoLevel1.findById(state_id).populate('level_0');
    if (!state) {
      return res.status(404).json({
        message: "State not found",
        status: "error",
      });
    }

    if (!state.level_0 || !state.level_0.is_active) {
      return res.status(400).json({
        message: "Cannot activate state because its parent country is inactive.",
        status: "error",
      });
    }

    if (state.is_active) {
      return res.status(200).json({
        message: "State is already active.",
        status: "success",
        state,
      });
    }

    await GeoLevel1.updateOne({ _id: state_id }, { $set: { is_active: true } });
    clearGeoCache();

    return res.status(200).json({
      message: `State '${state.name}' has been activated successfully.`,
      status: "success",
      state_id: state_id.toString(),
    });
  } catch (err) {
    console.error("Γ¥î activate_state error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Deactivates a state after OTP verification.
 * Req Payload: { state_id, otp }
 */
const deactivate_state = async (req, res) => {
  try {
    const { state_id, otp } = req.body;
    const { id } = req.user;

    if (!state_id || !otp) {
      return res.status(400).json({
        message: "state_id and otp are required",
        status: "error",
      });
    }

    const otp_record = await Otp.findOne({ user_id: id, purpose: 'deactivate_state' }).sort({ created_at: -1 });
    if (!otp_record) {
      return res.status(404).json({ status: "error", message: "No OTP found. Please request a new OTP." });
    }
    if (new Date(otp_record.expires_at) < new Date()) {
      return res.status(410).json({ status: "error", message: "OTP has expired. Please request a new one." });
    }
    const is_otp_valid = await bcrypt.compare(otp, otp_record.otp);
    if (!is_otp_valid) {
      return res.status(400).json({ status: "error", message: "Invalid OTP. Please try again." });
    }

    const result = await deactivate_state_logic(state_id);
    if (!result.success) {
      return res.status(result.statusCode).json({ status: "error", message: result.message });
    }
    return res.status(result.statusCode).json({ 
      message: result.message, 
      status: "success", 
      state_id: result.data.id.toString() 
    });
  } catch (err) {
    console.error("Γ¥î deactivate_state error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

const deactivate_state_logic = async (state_id) => {
  try {
    const state = await GeoLevel1.findById(state_id);
    if (!state) return { success: false, statusCode: 404, message: "State not found" };
    
    if (!state.is_active) {
      return { success: true, statusCode: 200, message: "State is already deactivated.", data: state };
    }
    
    await GeoLevel1.updateOne({ _id: state_id }, { $set: { is_active: false } });
    clearGeoCache();
    return {
      success: true,
      statusCode: 200,
      message: `State '${state.name}' has been deactivated successfully.`,
      data: { id: state_id.toString() }
    };
  } catch (err) {
    throw err;
  }
};

/**
 * Fetches districts for a state with urban/rural city counts.
 * Req Payload: { state_id }
 */
const get_districts = async (req, res) => {
  try {
    const state_id = req.params?.state_id || req.body?.state_id || req.query?.state_id || req.body?.state;
    const cacheKey = `districts:${state_id || 'all'}`;
    res.set('Cache-Control', 'private, max-age=60');
    const cached = geoEndpointCache.get(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }
    
    // When state_id is omitted or 'all', return all active districts across India
    if (!state_id || state_id === 'all') {
      const allDistricts = await GeoLevel2.find({
        is_active: true,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      })
      .populate('level_1', 'name is_active')
      .sort({ name: 1 })
      .lean();

      const districts = allDistricts.map(d => ({
        id: d._id.toString(),
        _id: d._id.toString(),
        name: d.name,
        state_id: d.level_1?._id ? d.level_1._id.toString() : (d.level_1 ? d.level_1.toString() : null),
        state_name: d.level_1?.name || '',
        is_active: d.is_active,
        area_type: d.area_type || 'unassigned',
        pincodes_count: d.pincodes ? d.pincodes.length : 0,
        pincodes: d.pincodes || [],
        lat: d.lat || 0,
        lng: d.lng || 0
      }));

      const responseBody = {
        message: "Fetched all active districts successfully.",
        status: "success",
        districts,
        data: districts
      };
      geoEndpointCache.set(cacheKey, responseBody);
      return res.status(200).json(responseBody);
    }

    let stateObjId = null;
    if (mongoose.Types.ObjectId.isValid(state_id)) {
      stateObjId = new mongoose.Types.ObjectId(state_id);
    } else if (typeof state_id === 'string') {
      const stateByName = await GeoLevel1.findOne({
        name: { $regex: new RegExp(`^${escapeRegex(state_id)}$`, "i") },
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      });
      if (stateByName) stateObjId = stateByName._id;
    }

    if (!stateObjId) {
      return res.status(404).json({ message: "State not found", status: "error" });
    }

    const geoState = await GeoLevel1.findById(stateObjId).populate('level_0');
    if (!geoState) {
      return res.status(404).json({ message: "State not found", status: "error" });
    }

    const districts_raw = await GeoLevel2.aggregate([
      { 
        $match: { 
          level_1: stateObjId, 
          $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
        } 
      },
      {
        $lookup: {
          from: 'geolocation_level_3',
          localField: '_id',
          foreignField: 'level_2',
          pipeline: [{ $project: { _id: 1 } }],
          as: 'urban_cities'
        }
      },
      {
        $lookup: {
          from: 'geolocation_level_4',
          let: { urbanIds: { $ifNull: ['$urban_cities._id', []] } },
          pipeline: [
            { $match: { $expr: { $in: ['$level_3', '$$urbanIds'] } } },
            { $project: { _id: 1 } }
          ],
          as: 'rural_cities'
        }
      },
      {
        $project: {
          id: { $toString: '$_id' },
          name: 1,
          is_active: 1,
          area_type: { $ifNull: ['$area_type', 'unassigned'] },
          urban_cities_count: { $size: { $ifNull: ['$urban_cities', []] } },
          rural_cities_count: { $size: { $ifNull: ['$rural_cities', []] } },
          pincodes_count: { $size: { $ifNull: ['$pincodes', []] } },
          expected_pincodes_count: { $ifNull: ['$expected_pincodes_count', 0] },
          pincodes: { $ifNull: ['$pincodes', []] },
          lat: 1,
          lng: 1
        }
      },
      { $sort: { name: 1 } }
    ]);

    // Merge boundary data
    const boundaryCountry = await BoundaryLevel0.findOne({ iso2: geoState.level_0.iso2 }).select('_id').lean();
    let bMap = {};
    if (boundaryCountry) {
      const boundaryState = await BoundaryLevel1.findOne({ level_0: boundaryCountry._id, name: { $regex: new RegExp(`^${escapeRegex(geoState.name)}$`, 'i') } }).select('_id').lean();
      if (boundaryState) {
        const boundaries = await BoundaryLevel2.find({ level_1: boundaryState._id }).select('name lat lng geometry_type').lean();
        bMap = boundaries.reduce((acc, b) => { acc[b.name.toLowerCase()] = b; return acc; }, {});
      }
    }

    const districts = districts_raw.map(d => {
      const b = bMap[d.name.toLowerCase()] || {};
      return {
        ...d,
        lat: d.lat || b.lat || 0,
        lng: d.lng || b.lng || 0,
        pincodes_count: d.pincodes_count || (d.pincodes ? d.pincodes.length : 0),
        pincodes: d.pincodes || [],
        geometry: {
          type: b.geometry_type || 'Point',
          coordinates: []
        },
        boundary: []
      };
    });

    const responseBody = {
      message: "Fetched districts successfully.",
      status: "success",
      districts,
      data: districts,
    };
    geoEndpointCache.set(cacheKey, responseBody);
    return res.status(200).json(responseBody);
  } catch (err) {
    console.error("Γ¥î get_districts error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches all active districts for a state.
 * Req Payload: { state_id }
 */
const get_active_districts = async (req, res) => {
  try {
    const state_id = req.body?.state_id || req.query?.state_id || req.body?.state;
    const query = { 
      is_active: true, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    };
    if (state_id) query.level_1 = state_id;

    const districts = await GeoLevel2.find(query).sort({ name: 1 });
    const formatted = districts.map(d => ({ ...d.toObject({ virtuals: true }), id: d._id.toString(), state_id: d.level_1 ? d.level_1.toString() : null }));
    return res.status(200).json({
      message: "Fetched all active districts successfully.",
      status: "success",
      districts: formatted,
      data: formatted,
    });
  } catch (err) {
    console.error("Γ¥î get_active_districts error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Fetches details for a single district.
 * Req Payload: { district, state, country }
 */
const get_district = async (req, res) => {
  try {
    const { district, state, country } = req.body;

    if (!district || !state || !country) {
      return res.status(400).json({
        message: "District, state, and country names are required.",
        status: "error",
      });
    }

    const country_doc = await GeoLevel0.findOne({ 
      name: { $regex: new RegExp(`^${country}$`, "i") }, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    });
    if (!country_doc) {
      return res.status(404).json({ message: `Country "${country}" not found.`, status: "error" });
    }

    const state_doc = await GeoLevel1.findOne({ 
      name: { $regex: new RegExp(`^${state}$`, "i") }, 
      level_0: country_doc._id, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    });
    if (!state_doc) {
      return res.status(404).json({ message: `State "${state}" not found under "${country}".`, status: "error" });
    }

    const district_doc = await GeoLevel2.findOne({ 
      name: { $regex: new RegExp(`^${district}$`, "i") }, 
      level_1: state_doc._id, 
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] 
    });
    if (!district_doc) {
      return res.status(404).json({ message: `District "${district}" not found under "${state}".`, status: "error" });
    }

    const boundaryCountry = await BoundaryLevel0.findOne({ iso2: country_doc.iso2 });
    let boundaryState = null;
    let boundaryData = null;
    if (boundaryCountry) {
      boundaryState = await BoundaryLevel1.findOne({ level_0: boundaryCountry._id, name: { $regex: new RegExp(`^${state}$`, "i") } });
      if (boundaryState) {
        boundaryData = await BoundaryLevel2.findOne({ level_1: boundaryState._id, name: { $regex: new RegExp(`^${district}$`, "i") } });
      }
    }

    return res.status(200).json({
      message: "Fetched district successfully.",
      status: "success",
      district: {
        id: district_doc._id.toString(),
        name: district_doc.name,
        lat: boundaryData?.lat || 0,
        lng: boundaryData?.lng || 0,
        geometry: {
          type: boundaryData?.geometry_type || (boundaryData?.coordinates ? boundaryData.coordinates.type : 'Point'),
          coordinates: boundaryData?.coordinates?.coordinates || [],
        },
        boundary: boundaryData?.coordinates?.coordinates || [],
      },
    });
  } catch (err) {
    console.error("Γ¥î get_district error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Activates a district.
 * Req Payload: { district_id }
 */
const activate_district = async (req, res) => {
  try {
    const { district_id } = req.body;
    if (!district_id) {
      return res.status(400).json({
        message: "district_id is required",
        status: "error",
      });
    }

    const district = await GeoLevel2.findById(district_id).populate({
      path: 'level_1',
      populate: { path: 'level_0' }
    });

    if (!district) {
      return res.status(404).json({
        message: "District not found",
        status: "error",
      });
    }

    if (!district.level_1 || !district.level_1.level_0 || !district.level_1.level_0.is_active) {
      return res.status(400).json({
        message: "Cannot activate district because its parent country is inactive.",
        status: "error",
      });
    }

    if (!district.level_1.is_active) {
      return res.status(400).json({
        message: "Cannot activate district because its parent state is inactive.",
        status: "error",
      });
    }

    if (district.is_active) {
      return res.status(200).json({
        message: "District is already active.",
        status: "success",
        district,
      });
    }

    await GeoLevel2.updateOne({ _id: district_id }, { $set: { is_active: true } });
    clearGeoCache();

    return res.status(200).json({
      message: `District '${district.name}' has been activated successfully.`,
      status: "success",
      district_id: district_id.toString(),
    });
  } catch (err) {
    console.error("Γ¥î activate_district error:", err);
    return res.status(500).json({
      message: "Internal server error.",
      status: "error",
      error: err.message,
    });
  }
};

/**
 * Deactivates a district after OTP verification.
 * Req Payload: { district_id, otp }
 */
const deactivate_district = async (req, res) => {
  try {
    const { district_id, otp } = req.body;
    const { id } = req.user;

    if (!district_id || !otp) {
      return res.status(400).json({
        message: "district_id and otp are required",
        status: "error",
      });
    }

    const otp_record = await Otp.findOne({ user_id: id, purpose: 'deactivate_district' }).sort({ created_at: -1 });
    if (!otp_record) {
      return res.status(404).json({ status: "error", message: "No OTP found. Please request a new OTP." });
    }
    if (new Date(otp_record.expires_at) < new Date()) {
      return res.status(410).json({ status: "error", message: "OTP has expired. Please request a new one." });
    }
    const is_otp_valid = await bcrypt.compare(otp, otp_record.otp);
    if (!is_otp_valid) {
      return res.status(400).json({ status: "error", message: "Invalid OTP. Please try again." });
    }

    const result = await deactivate_district_logic(district_id);
    if (!result.success) {
      return res.status(result.statusCode).json({ status: "error", message: result.message });
    }
    return res.status(result.statusCode).json({ 
      message: result.message, 
      status: "success", 
      district_id: result.data.id.toString() 
    });
  } catch (err) {
    console.error("Γ¥î deactivate_district error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

const deactivate_district_logic = async (district_id) => {
  try {
    const district = await GeoLevel2.findById(district_id);
    if (!district) return { success: false, statusCode: 404, message: "District not found" };
    
    if (!district.is_active) {
      return { success: true, statusCode: 200, message: "District is already deactivated.", data: district };
    }
    
    await GeoLevel2.updateOne({ _id: district_id }, { $set: { is_active: false } });
    clearGeoCache();
    return {
      success: true,
      statusCode: 200,
      message: `District '${district.name}' has been deactivated successfully.`,
      data: { id: district_id.toString() }
    };
  } catch (err) {
    throw err;
  }
};

/**
 * Fetches urban cities for a district.
 * Req Params: { district_id }
 */
const get_urban_cities = async (req, res) => {
  try {
    const { district_id } = req.params;
    if (!district_id) {
      return res.status(400).json({ message: "district_id is required", status: "error" });
    }
    const urban_cities = await GeoLevel3.find({ level_2: district_id }).sort({ name: 1 });
    return res.status(200).json({
      message: "Fetched urban cities successfully.",
      status: "success",
      urban_cities: urban_cities.map(u => ({ ...u.toObject({ virtuals: true }), id: u._id.toString(), district_id: u.level_2 ? u.level_2.toString() : null })),
    });
  } catch (err) {
    console.error("Γ¥î get_urban_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Adds multiple urban cities to a district.
 * Req Payload: { district_id, cities: [{ name, lat, lng }] }
 */
const add_urban_cities = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { district_id, cities } = req.body;
    if (!district_id || !cities || !Array.isArray(cities) || cities.length === 0) {
      return res.status(400).json({ message: "district_id and cities array are required", status: "error" });
    }

    const seen = new Set();
    for (const c of cities) {
      const key = `${c.lat}_${c.lng}`;
      if (seen.has(key)) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Duplicate coordinates inside request: lat=${c.lat}, lng=${c.lng}`, status: "error" });
      }
      seen.add(key);
    }

    for (const city of cities) {
      await ExcludedUrbanCity.deleteOne({ lat: city.lat, lng: city.lng }).session(session);
      
      const existing = await GeoLevel3.findOne({ lat: city.lat, lng: city.lng }).populate('level_2').session(session);
      if (existing) {
        await session.abortTransaction();
        return res.status(409).json({
          message: `Urban city ${existing.name} already exists for lat=${city.lat}, lng=${city.lng} in district ${existing.level_2 ? existing.level_2.name : 'unknown'}.`,
          status: "error",
        });
      }

      const existingRural = await GeoLevel4.findOne({ lat: city.lat, lng: city.lng }).populate({ path: 'level_3', populate: { path: 'level_2' } }).session(session);
      if (existingRural) {
        await session.abortTransaction();
        return res.status(409).json({
          message: `Urban city conflicts with existing rural city ${existingRural.name} under urban city ${existingRural.level_3.name} in district ${existingRural.level_3.level_2.name} for lat=${city.lat}, lng=${city.lng}.`,
          status: "error",
        });
      }

      const existingExcludedRural = await ExcludedRuralCity.findOne({ lat: city.lat, lng: city.lng }).session(session);
      if (existingExcludedRural) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Urban city conflicts with excluded rural city for lat=${city.lat}, lng=${city.lng}.`, status: "error" });
      }
    }

    const insertDocs = cities.map(city => ({
      level_2: district_id,
      name: city.name,
      lat: city.lat,
      lng: city.lng
    }));

    await GeoLevel3.insertMany(insertDocs, { session });
    await session.commitTransaction();

    return res.status(201).json({ message: "Urban cities added successfully.", status: "success" });
  } catch (err) {
    await session.abortTransaction();
    console.error("Γ¥î add_urban_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  } finally {
    session.endSession();
  }
};

/**
 * Excludes an urban city.
 * Req Payload: { name, lat, lng, district_id? }
 */
const exclude_urban_city = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { name, lat, lng, district_id } = req.body;
    if (!name || !lat || !lng) {
      return res.status(400).json({ message: "name, lat and lng are required", status: "error" });
    }

    if (district_id) {
      const district = await GeoLevel2.findById(district_id).session(session);
      if (!district) {
        await session.abortTransaction();
        return res.status(404).json({ message: "District not found.", status: "error" });
      }
      
      const alreadyExcluded = await ExcludedUrbanCity.findOne({ lat, lng }).session(session);
      if (alreadyExcluded) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This urban city is already excluded.", status: "error" });
      }

      const existingUrban = await GeoLevel3.findOne({ lat, lng, level_2: district_id }).session(session);
      if (!existingUrban) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This urban city does not exist in this district.", status: "error" });
      }

      const ruralCities = await GeoLevel4.find({ level_3: existingUrban._id }).session(session);
      if (ruralCities.length > 0) {
        const excludeRuralDocs = ruralCities.map(rc => ({ name: rc.name, lat: rc.lat, lng: rc.lng }));
        await ExcludedRuralCity.insertMany(excludeRuralDocs, { session });
        await GeoLevel4.deleteMany({ level_3: existingUrban._id }).session(session);
      }

      await GeoLevel3.deleteOne({ _id: existingUrban._id }).session(session);
      await ExcludedUrbanCity.create([{ name, lat, lng }], { session });
    } else {
      const alreadyExcluded = await ExcludedUrbanCity.findOne({ lat, lng }).session(session);
      if (alreadyExcluded) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This urban city is already excluded.", status: "error" });
      }

      const existingUrban = await GeoLevel3.findOne({ lat, lng }).populate('level_2').session(session);
      if (existingUrban) {
        await session.abortTransaction();
        return res.status(409).json({ message: `This urban city already exists in another district: ${existingUrban.level_2.name}`, status: "error" });
      }

      const existingRural = await GeoLevel4.findOne({ lat, lng }).populate({ path: 'level_3', populate: { path: 'level_2' } }).session(session);
      if (existingRural) {
        await session.abortTransaction();
        return res.status(409).json({ message: `This urban city conflicts with an existing rural city ${existingRural.name}, district ${existingRural.level_3.level_2.name}`, status: "error" });
      }

      const existingExcludedRural = await ExcludedRuralCity.findOne({ lat, lng }).session(session);
      if (existingExcludedRural) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This urban city conflicts with an excluded rural city.", status: "error" });
      }

      await ExcludedUrbanCity.create([{ name, lat, lng }], { session });
    }

    await session.commitTransaction();
    return res.status(201).json({ status: "success", message: "Urban city and its associated rural cities have been excluded successfully." });
  } catch (err) {
    await session.abortTransaction();
    console.error("Γ¥î exclude_urban_city error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  } finally {
    session.endSession();
  }
};

const delete_excluded_urban_city = async (req, res) => {
  try {
    const { city_id } = req.params;
    if (!city_id) return res.status(400).json({ message: "city_id is required", status: "error" });
    await ExcludedUrbanCity.findByIdAndDelete(city_id);
    return res.status(200).json({ message: "Excluded urban city deleted successfully.", status: "success" });
  } catch (err) {
    console.error("Γ¥î delete_excluded_urban_city error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Fetches all excluded urban cities.
 */
const get_excluded_urban_cities = async (req, res) => {
  try {
    const excluded_cities = await ExcludedUrbanCity.find().sort({ name: 1 });
    return res.status(200).json({ 
      message: "Fetched excluded urban cities successfully.", 
      status: "success", 
      excluded_cities: excluded_cities.map(c => ({ ...c.toObject({ virtuals: true }), id: c._id.toString() })) 
    });
  } catch (err) {
    console.error("Γ¥î get_excluded_urban_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Fetches rural cities for an urban city.
 * Req Params: { urban_city_id }
 */
const get_rural_cities = async (req, res) => {
  try {
    const { urban_city_id } = req.params;
    if (!urban_city_id) return res.status(400).json({ message: "urban_city_id is required", status: "error" });
    const rural_cities = await GeoLevel4.find({ level_3: urban_city_id }).sort({ name: 1 });
    return res.status(200).json({
      message: "Fetched rural cities successfully.",
      status: "success",
      rural_cities: rural_cities.map(r => ({ ...r.toObject({ virtuals: true }), id: r._id.toString(), urban_city_id: r.level_3 ? r.level_3.toString() : null })),
    });
  } catch (err) {
    console.error("Γ¥î get_rural_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Adds multiple rural cities to an urban city.
 * Req Payload: { urban_city_id, cities: [{ name, lat, lng }] }
 */
const add_rural_cities = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { urban_city_id, cities } = req.body;
    if (!urban_city_id || !cities || !Array.isArray(cities) || cities.length === 0) {
      return res.status(400).json({ message: "urban_city_id and cities array are required", status: "error" });
    }

    const parentUrban = await GeoLevel3.findById(urban_city_id).session(session);
    if (!parentUrban) {
      await session.abortTransaction();
      return res.status(404).json({ message: "Urban city not found.", status: "error" });
    }

    const seen = new Set();
    for (const c of cities) {
      const key = `${c.lat}_${c.lng}`;
      if (seen.has(key)) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Duplicate coordinates: lat=${c.lat}, lng=${c.lng}`, status: "error" });
      }
      seen.add(key);
    }

    for (const city of cities) {
      await ExcludedRuralCity.deleteOne({ lat: city.lat, lng: city.lng }).session(session);

      const existingUrban = await GeoLevel3.findOne({ lat: city.lat, lng: city.lng }).session(session);
      if (existingUrban) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Conflict: This location already exists as an Urban city: ${existingUrban.name} (lat=${city.lat}, lng=${city.lng})`, status: "error" });
      }

      const existingRural = await GeoLevel4.findOne({ lat: city.lat, lng: city.lng }).populate('level_3').session(session);
      if (existingRural) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Conflict: Rural city '${existingRural.name}' already exists under urban '${existingRural.level_3.name}' (lat=${city.lat}, lng=${city.lng})`, status: "error" });
      }

      const existingExcludedUrban = await ExcludedUrbanCity.findOne({ lat: city.lat, lng: city.lng }).session(session);
      if (existingExcludedUrban) {
        await session.abortTransaction();
        return res.status(409).json({ message: `Conflict: This point exists inside Excluded Urban Cities (lat=${city.lat}, lng=${city.lng})`, status: "error" });
      }
    }

    const insertDocs = cities.map(city => ({
      level_3: urban_city_id,
      name: city.name,
      lat: city.lat,
      lng: city.lng
    }));

    await GeoLevel4.insertMany(insertDocs, { session });
    await session.commitTransaction();

    return res.status(201).json({ message: "Rural cities added successfully.", status: "success" });
  } catch (err) {
    await session.abortTransaction();
    console.error("Γ¥î add_rural_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  } finally {
    session.endSession();
  }
};

/**
 * Excludes a rural city.
 * Req Payload: { name, lat, lng, urban_city_id? }
 */
const exclude_rural_city = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { name, lat, lng, urban_city_id } = req.body;
    if (!name || !lat || !lng) return res.status(400).json({ message: "name, lat, lng are required", status: "error" });

    if (urban_city_id) {
      const urban = await GeoLevel3.findById(urban_city_id).session(session);
      if (!urban) {
        await session.abortTransaction();
        return res.status(404).json({ message: "Urban city not found.", status: "error" });
      }

      const alreadyExcluded = await ExcludedRuralCity.findOne({ lat, lng }).session(session);
      if (alreadyExcluded) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This rural city is already excluded.", status: "error" });
      }

      const existingRural = await GeoLevel4.findOne({ lat, lng, level_3: urban_city_id }).session(session);
      if (!existingRural) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This rural city does not exist under this urban city.", status: "error" });
      }

      await GeoLevel4.deleteOne({ _id: existingRural._id }).session(session);
      await ExcludedRuralCity.create([{ name, lat, lng }], { session });
    } else {
      const alreadyExcluded = await ExcludedRuralCity.findOne({ lat, lng }).session(session);
      if (alreadyExcluded) {
        await session.abortTransaction();
        return res.status(409).json({ message: "This rural city is already excluded.", status: "error" });
      }

      const existingRural = await GeoLevel4.findOne({ lat, lng }).session(session);
      if (existingRural) {
        await GeoLevel4.deleteOne({ _id: existingRural._id }).session(session);
      }

      const excludedUrbanConflict = await ExcludedUrbanCity.findOne({ lat, lng }).session(session);
      if (excludedUrbanConflict) {
        await session.abortTransaction();
        return res.status(409).json({ message: "Conflict: This point belongs to excluded urban city.", status: "error" });
      }

      await ExcludedRuralCity.create([{ name, lat, lng }], { session });
    }

    await session.commitTransaction();
    return res.status(201).json({ status: "success", message: "Rural city excluded successfully." });
  } catch (err) {
    await session.abortTransaction();
    console.error("Γ¥î exclude_rural_city error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  } finally {
    session.endSession();
  }
};

/**
 * Deletes an excluded rural city by ID.
 */
const delete_excluded_rural_city = async (req, res) => {
  try {
    const { city_id } = req.params;
    if (!city_id) return res.status(400).json({ message: "city_id is required", status: "error" });
    await ExcludedRuralCity.findByIdAndDelete(city_id);
    return res.status(200).json({ message: "Excluded rural city deleted successfully.", status: "success" });
  } catch (err) {
    console.error("Γ¥î delete_excluded_rural_city error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Fetches all excluded rural cities.
 */
const get_excluded_rural_cities = async (req, res) => {
  try {
    const excluded_cities = await ExcludedRuralCity.find().sort({ name: 1 });
    return res.status(200).json({ 
      message: "Fetched excluded rural cities successfully.", 
      status: "success", 
      excluded_cities: excluded_cities.map(c => ({ ...c.toObject({ virtuals: true }), id: c._id.toString() })) 
    });
  } catch (err) {
    console.error("Γ¥î get_excluded_rural_cities error:", err);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: err.message });
  }
};

/**
 * Adds a new cluster and assigns districts to it.
 * Req Payload: { name, state_id, district_ids: [] }
 */
const add_cluster = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { name, state_id, district_ids } = req.body;
    if (!name || !state_id) return res.status(400).json({ message: "name and state_id are required", status: "error" });
    if (!district_ids || district_ids.length === 0) return res.status(400).json({ message: "minimum one district_id is required to create a cluster", status: "error" });

    const existingCluster = await Cluster.findOne({ name, level_1: state_id, deleted_at: null }).session(session);
    if (existingCluster) {
      await session.abortTransaction();
      return res.status(409).json({ message: "Cluster already exists.", status: "error" });
    }

    const [newCluster] = await Cluster.create([{ name, level_1: state_id }], { session });
    
    for (const district_id of district_ids) {
      const updateRes = await GeoLevel2.updateOne({ _id: district_id }, { $set: { cluster: newCluster._id } }).session(session);
      if (updateRes.matchedCount === 0) {
        await session.abortTransaction();
        return res.status(404).json({ status: "error", message: `District with id ${district_id} not found` });
      }
    }

    const assignedDistricts = await GeoLevel2.find({ _id: { $in: district_ids } }).select('id name').session(session);
    await session.commitTransaction();

    return res.status(201).json({
      status: "success",
      message: "Cluster added successfully.",
      cluster: {
        id: newCluster._id.toString(),
        name,
        districts: assignedDistricts.map(d => ({ id: d._id.toString(), name: d.name })),
      }
    });
  } catch (error) {
    await session.abortTransaction();
    console.error("Γ¥î add_cluster error:", error);
    return res.status(500).json({ status: "error", message: "Internal server error.", error: error.message });
  } finally {
    session.endSession();
  }
};

/**
 * Fetches clusters for a state.
 * Req Params: { state_id }
 */
const get_clusters = async (req, res) => {
  try {
    const { state_id } = req.params;
    if (!state_id) return res.status(400).json({ message: "state_id is required", status: "error" });

    // Find clusters in the state
    const allClusters = await Cluster.find({ level_1: state_id, deleted_at: null }).lean();
    
    const uniqueId = req.query.unique_id;
    let clusters = allClusters;

    const exemptModules = [
      'ADM_CLUSTER_SETUP',
      'ADM_WAREHOUSES',
      'ADM_BETCHMARK_PRICE_MASTER',
      'ADM_BENCHMARK_PRICE_MASTER',
      'ADM_WH_KIT_ACT',
      'ADM_BULK_COMBO',
      'ADM_PO_ORDERS',
      'ADM_CO_MARGIN',
      'ADM_ORDER_SETTINGS',
      'ADM_COMBO_KITS',
      'ADM_CUSTOMIZE_KITS'
    ];

    if (!exemptModules.includes(uniqueId)) {
      // Fetch active warehouse kit activations
      const { WarehouseKitActivation } = require('../models/core_db');
      const activations = await WarehouseKitActivation.find({
        is_active: true,
        deleted_at: null
      }).select('warehouse_id').lean();

      const activeWarehouseIds = activations.map(a => a.warehouse_id).filter(Boolean);

      // Find active warehouses for these activations
      const warehouses = await CompanyWarehouse.find({
        _id: { $in: activeWarehouseIds },
        is_active: true,
        deleted_at: null
      }).select('level_2').lean();

      const activeDistrictIds = warehouses.map(w => w.level_2).filter(Boolean);

      // Find districts to get their cluster IDs
      const districtsWithActiveKits = await GeoLevel2.find({
        _id: { $in: activeDistrictIds },
        deleted_at: null
      }).select('cluster').lean();

      const activeClusterIdsSet = new Set(
        districtsWithActiveKits.map(d => d.cluster?.toString()).filter(Boolean)
      );

      // Filter to keep only clusters that have active warehouse kits
      clusters = allClusters.filter(c => activeClusterIdsSet.has(c._id.toString()));
    }

    for (let cluster of clusters) {
      const districts = await GeoLevel2.find({ cluster: cluster._id }).select('name').lean();
      cluster.districts = districts.map(d => ({ id: d._id.toString(), name: d.name }));
      cluster.id = cluster._id.toString();
      cluster.state_id = cluster.level_1 ? cluster.level_1.toString() : null;
    }

    return res.status(200).json({ message: "Fetched clusters successfully.", status: "success", clusters });
  } catch (error) {
    console.error("Γ¥î get_clusters error:", error);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: error.message });
  }
};

/**
 * Assigns a district to a cluster.
 * Req Payload: { cluster_id, district_id }
 */
const assign_district_to_cluster = async (req, res) => {
  try {
    const { cluster_id, district_id } = req.body;
    if (!cluster_id || !district_id) return res.status(400).json({ message: "cluster_id and district_id are required", status: "error" });

    const cluster = await Cluster.findById(cluster_id);
    if (!cluster) return res.status(404).json({ status: "error", message: "Cluster not found" });

    const district = await GeoLevel2.findById(district_id).populate('cluster');
    if (!district) return res.status(404).json({ status: "error", message: "District not found" });

    if (district.cluster) {
      return res.status(400).json({ status: "error", message: `District is already assigned to a cluster ${district.cluster.name}.` });
    }

    if (district.level_1.toString() !== cluster.level_1.toString()) {
      return res.status(400).json({ status: "error", message: "Cluster and District do not belong to the same state." });
    }

    await GeoLevel2.updateOne({ _id: district_id }, { $set: { cluster: cluster_id } });
    return res.status(200).json({ status: "success", message: "Cluster assigned to district successfully." });
  } catch (error) {
    console.error("Γ¥î assign_district_to_cluster error:", error);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: error.message });
  }
};

/**
 * Sends OTP for reassigning a district to another cluster.
 * Req Payload: { cluster_id, district_id }
 */
const reassign_district_to_another_cluster_otp = async (req, res) => {
  try {
    const { cluster_id, district_id } = req.body;
    const { id } = req.user;
    if (!cluster_id || !district_id) return res.status(400).json({ message: "cluster_id, district_id are required." });

    const user = await CmsUser.findById(id);
    if (!user) return res.status(404).json({ status: "error", message: "User not found" });

    const cluster = await Cluster.findById(cluster_id);
    if (!cluster) return res.status(404).json({ status: "error", message: "Cluster not found" });

    const district = await GeoLevel2.findById(district_id).populate('cluster');
    if (!district) return res.status(404).json({ status: "error", message: "District not found" });

    if (district.level_1.toString() !== cluster.level_1.toString()) {
      return res.status(400).json({ status: "error", message: "Cluster and District do not belong to the same state." });
    }

    const otp = await sendOTP(user.email, 'Code for reassigning districts to another cluster', `This is the OTP to reassign district ${district.name} from cluster ${district.cluster ? district.cluster.name : 'none'} to another cluster ${cluster.name}`);
    const hashed_otp = await bcrypt.hash(otp.otp, 10);
    const expires_at = new Date(Date.now() + 3 * 60 * 1000);

    await Otp.create({
      user_id: id,
      otp: hashed_otp,
      purpose: 'reassign_districts_to_another_cluster',
      expires_at
    });

    return res.status(200).json({ message: "OTP sent to registered email. Please verify to proceed.", status: "success" });
  } catch (error) {
    console.error("Γ¥î reassign_district_to_another_cluster_otp error:", error);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: error.message });
  }
};

/**
 * Reassigns a district to another cluster after OTP verification.
 * Req Payload: { cluster_id, district_id, otp }
 */
const reassign_district_to_another_cluster = async (req, res) => {
  try {
    const { cluster_id, district_id, otp } = req.body;
    const { id } = req.user;
    if (!cluster_id || !district_id || !otp) return res.status(400).json({ message: "cluster_id, district_id and otp are required." });

    const otp_record = await Otp.findOne({ user_id: id, purpose: 'reassign_districts_to_another_cluster' }).sort({ created_at: -1 });
    if (!otp_record) return res.status(400).json({ status: "error", message: "OTP not found. Please request a new OTP." });
    if (new Date() > otp_record.expires_at) return res.status(400).json({ status: "error", message: "OTP has expired. Please request a new OTP." });
    
    const is_otp_valid = await bcrypt.compare(otp, otp_record.otp);
    if (!is_otp_valid) return res.status(400).json({ status: "error", message: "Invalid OTP. Please try again." });

    const cluster = await Cluster.findById(cluster_id);
    if (!cluster) return res.status(404).json({ status: "error", message: "Cluster not found" });

    const district = await GeoLevel2.findById(district_id);
    if (!district) return res.status(404).json({ status: "error", message: "District not found" });

    if (district.level_1.toString() !== cluster.level_1.toString()) {
      return res.status(400).json({ status: "error", message: "Cluster and District do not belong to the same state." });
    }

    const source_cluster_id = district.cluster;
    if (source_cluster_id && source_cluster_id.toString() !== cluster_id.toString()) {
      // Find if there is a warehouse in the district being moved
      const movingWarehouse = await CompanyWarehouse.findOne({ level_2: district_id, deleted_at: null });

      if (movingWarehouse) {
        // Find districts in target cluster
        const targetDistrictIds = await GeoLevel2.find({ cluster: cluster_id, deleted_at: null }).distinct('_id');
        
        // Find if target cluster has a Master warehouse
        const targetMaster = await CompanyWarehouse.findOne({
          level_2: { $in: targetDistrictIds },
          warehouse_type: 'master',
          deleted_at: null
        });

        if (movingWarehouse.warehouse_type === 'master') {
          // Rule 1: A cluster can have at most one Master warehouse.
          if (targetMaster) {
            return res.status(400).json({
              status: "error",
              message: "Reassignment blocked: The target cluster already has a Master warehouse. You cannot move another Master warehouse into it."
            });
          }

          // Rule 2: Sub warehouses in source cluster cannot be left without a Master warehouse.
          const sourceDistrictIds = await GeoLevel2.find({ cluster: source_cluster_id, deleted_at: null }).distinct('_id');
          // Find if there are sub warehouses in the source cluster
          const sourceSubs = await CompanyWarehouse.findOne({
            level_2: { $in: sourceDistrictIds },
            warehouse_type: 'sub',
            deleted_at: null
          });
          if (sourceSubs) {
            return res.status(400).json({
              status: "error",
              message: "Reassignment blocked: Moving this Master warehouse would leave Sub warehouses in the source cluster without a Master."
            });
          }

        } else if (movingWarehouse.warehouse_type === 'sub') {
          // Rule 3: Sub warehouses must have a Master warehouse in the cluster.
          if (!targetMaster) {
            return res.status(400).json({
              status: "error",
              message: "Reassignment blocked: The target cluster does not have a Master warehouse yet. You must have a Master warehouse in a cluster before moving a Sub warehouse into it."
            });
          }
        }
      }
    }

    await GeoLevel2.updateOne({ _id: district_id }, { $set: { cluster: cluster_id } });
    return res.status(200).json({ status: "success", message: "District reassigned to another cluster successfully." });
  } catch (error) {
    console.error("Γ¥î reassign_district_to_another_cluster error:", error);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: error.message });
  }
};

/**
 * Sends OTP for deleting a cluster.
 * Req Params: { cluster_id, state_id }
 */
const delete_cluster_otp = async (req, res) => {
  try {
    const { id } = req.user;
    const { cluster_id, state_id } = req.params;
    if (!cluster_id || !state_id) return res.status(400).json({ message: "cluster_id and state_id are required", status: "error" });

    const cluster = await Cluster.findById(cluster_id);
    if (!cluster) return res.status(404).json({ status: "error", message: "Cluster not found" });

    if (cluster.level_1.toString() !== state_id) {
      return res.status(400).json({ status: "error", message: "Cluster does not belong to the same state." });
    }

    const user = await CmsUser.findById(id);
    if (!user) return res.status(404).json({ status: "error", message: "User not found" });

    const otp = await sendOTP(user.email, 'Code for deleting cluster', `This is the OTP to delete cluster ${cluster.name}`);
    const hashed_otp = await bcrypt.hash(otp.otp, 10);
    const expires_at = new Date(Date.now() + 3 * 60 * 1000);

    await Otp.create({
      user_id: id,
      otp: hashed_otp,
      purpose: 'delete_cluster',
      expires_at
    });

    return res.status(200).json({ status: 'success', message: 'OTP sent to registered email. Please verify to proceed.' });
  } catch (error) {
    console.error("Γ¥î delete_cluster_otp error:", error);
    return res.status(500).json({ message: "Internal server error.", status: "error", error: error.message });
  }
};

/**
 * Deletes a cluster after OTP verification.
 * Req Payload: { cluster_id, state_id, otp }
 */
const delete_cluster = async (req, res) => {
  const session = await geolocation_db.startSession();
  session.startTransaction();
  try {
    const { id } = req.user;
    const { cluster_id, state_id, otp } = req.body;
    if (!cluster_id || !state_id || !otp) return res.status(400).json({ message: "cluster_id, state_id and otp are required", status: "error" });

    const otp_record = await Otp.findOne({ user_id: id, purpose: 'delete_cluster' }).sort({ created_at: -1 });
    if (!otp_record) return res.status(400).json({ status: "error", message: "OTP not found. Please request a new OTP." });
    if (new Date() > otp_record.expires_at) return res.status(400).json({ status: "error", message: "OTP has expired. Please request a new OTP." });
    
    const is_otp_valid = await bcrypt.compare(otp, otp_record.otp);
    if (!is_otp_valid) return res.status(400).json({ status: "error", message: "Invalid OTP. Please try again." });

    const cluster = await Cluster.findById(cluster_id).session(session);
    if (!cluster) return res.status(404).json({ status: "error", message: "Cluster not found" });

    if (cluster.level_1.toString() !== state_id) {
      return res.status(400).json({ status: "error", message: "Cluster does not belong to the same state." });
    }

    await GeoLevel2.updateMany({ cluster: cluster_id }, { $set: { cluster: null } }).session(session);
    await Cluster.deleteOne({ _id: cluster_id }).session(session);
    
    await session.commitTransaction();
    return res.status(200).json({ status: 'success', message: 'Cluster deleted successfully.' });
  } catch (error) {
    await session.abortTransaction();
    console.error("Γ¥î delete_cluster error:", error);
    return res.status(500).json({ status: 'error', message: "Internal server error.", error: error.message });
  } finally {
    session.endSession();
  }
};

/**
 * Edits the name of an existing cluster.
 * Req Payload: { cluster_id, name }
 */
const edit_cluster_name = async (req, res) => {
  try {
    const { cluster_id, name } = req.body;
    if (!cluster_id || !name) {
      return res.status(400).json({ message: "cluster_id and name are required", status: "error" });
    }

    const cluster = await Cluster.findById(cluster_id);
    if (!cluster) {
      return res.status(404).json({ status: "error", message: "Cluster not found" });
    }

    const existingCluster = await Cluster.findOne({
      name: name.trim(),
      level_1: cluster.level_1,
      _id: { $ne: cluster_id },
      deleted_at: null
    });

    if (existingCluster) {
      return res.status(409).json({ message: "Another cluster with this name already exists in this state.", status: "error" });
    }

    cluster.name = name.trim();
    await cluster.save();

    return res.status(200).json({
      status: "success",
      message: "Cluster name updated successfully.",
      cluster: {
        id: cluster._id.toString(),
        name: cluster.name
      }
    });
  } catch (error) {
    console.error("Γ¥î edit_cluster_name error:", error);
    return res.status(500).json({ status: "error", message: "Internal server error.", error: error.message });
  }
};

const get_zones_by_cluster = async (req, res) => {
  try {
    const { cluster_id } = req.params;
    if (!cluster_id) {
      return res.status(400).json({ status: "error", message: "cluster_id is required." });
    }
    const zones = await Zone.find({ cluster: cluster_id, deleted_at: null })
      .populate('districts')
      .lean();
    return res.status(200).json({ status: "success", zones });
  } catch (error) {
    console.error("Error in get_zones_by_cluster:", error);
    return res.status(500).json({ status: "error", message: "Internal server error." });
  }
};

const add_zone = async (req, res) => {
  try {
    const { name, cluster_id, district_ids } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ status: "error", message: "Zone name is required." });
    }
    if (!cluster_id) {
      return res.status(400).json({ status: "error", message: "cluster_id is required." });
    }
    
    const zone = new Zone({
      name: name.trim(),
      cluster: cluster_id,
      districts: district_ids || []
    });
    await zone.save();
    
    const populated = await Zone.findById(zone._id).populate('districts').lean();
    return res.status(201).json({ status: "success", zone: populated });
  } catch (error) {
    console.error("Error in add_zone:", error);
    return res.status(500).json({ status: "error", message: "Internal server error." });
  }
};

const delete_zone = async (req, res) => {
  try {
    const { zone_id } = req.params;
    if (!zone_id) {
      return res.status(400).json({ status: "error", message: "zone_id is required." });
    }
    
    await Zone.findByIdAndUpdate(zone_id, { deleted_at: new Date() });
    return res.status(200).json({ status: "success", message: "Zone deleted successfully." });
  } catch (error) {
    console.error("Error in delete_zone:", error);
    return res.status(500).json({ status: "error", message: "Internal server error." });
  }
};

/**
 * Bulk upload / import locations (State, District, Pincode, Lat, Lng)
 * Body: { country_id, country_name, locations: [...] }
 */
const bulk_upload_locations = async (req, res) => {
  try {
    const { country_id, country_name, state_id, locations } = req.body;

    if (!Array.isArray(locations) || locations.length === 0) {
      return res.status(400).json({
        status: "error",
        message: "No locations data provided. Please provide an array of location records."
      });
    }

    // 1. Resolve Country (and optional locked State for state-level bulk upload)
    let lockedState = null;
    let targetCountry = null;

    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      lockedState = await GeoLevel1.findOne({
        _id: state_id,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).populate('level_0');
      if (!lockedState) {
        return res.status(404).json({ status: "error", message: "Target state not found." });
      }
      targetCountry = lockedState.level_0 || null;
    }

    if (!targetCountry && country_id && mongoose.Types.ObjectId.isValid(country_id)) {
      targetCountry = await GeoLevel0.findOne({
        _id: country_id,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      });
    }
    if (!targetCountry && country_name) {
      targetCountry = await GeoLevel0.findOne({
        name: { $regex: new RegExp('^' + escapeRegex(country_name.trim()) + '$', 'i') },
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      });
    }
    if (!targetCountry) {
      return res.status(400).json({
        status: "error",
        message: "Valid country_id or state_id is required for bulk upload."
      });
    }

    const countryIso2 = (targetCountry.iso2 || 'IN').toUpperCase();

    // 2. Parse, Normalize & Validate rows (deduplicated by canonical normalizeGeoKey)
    const groupedData = new Map();
    const rejectedRows = [];

    for (let idx = 0; idx < locations.length; idx++) {
      const raw = locations[idx];
      if (!raw || typeof raw !== 'object') continue;
      const rowNum = idx + 1;

      const rawState = (raw.state || raw.State || raw.STATE || raw.state_name || raw['State Name'] || raw.StateName || (lockedState ? lockedState.name : '')).toString().trim();
      const rawDistrict = (raw.district || raw.District || raw.DISTRICT || raw.district_name || raw['District Name'] || raw.DistrictName || '').toString().trim();
      const pincodeRaw = (raw.pincode || raw.Pincode || raw.PINCODE || raw.pin || raw.PIN || raw['Pin Code'] || raw['Postal Code'] || raw.zip || raw.zipcode || '').toString().trim();

      const latVal = raw.latitude !== undefined ? raw.latitude : (raw.Latitude !== undefined ? raw.Latitude : (raw.lat !== undefined ? raw.lat : raw.Lat));
      const lngVal = raw.longitude !== undefined ? raw.longitude : (raw.Longitude !== undefined ? raw.Longitude : (raw.lng !== undefined ? raw.lng : (raw.Lng !== undefined ? raw.Lng : raw.long)));
      const locality = (raw.locality || raw.Locality || raw.area || raw.Area || raw.city || raw.City || raw.taluk || raw.Taluk || '').toString().trim();

      const stateCheck = lockedState
        ? { valid: true, value: normalizeGeoName(lockedState.name), key: normalizeGeoKey(lockedState.name) }
        : validateGeoName(rawState, 'State');

      if (!stateCheck.valid) {
        rejectedRows.push({ row: rowNum, state: rawState, district: rawDistrict, pincode: pincodeRaw, reason: stateCheck.message });
        continue;
      }

      const distCheck = validateGeoName(rawDistrict, 'District');
      if (!distCheck.valid) {
        rejectedRows.push({ row: rowNum, state: stateCheck.value, district: rawDistrict, pincode: pincodeRaw, reason: distCheck.message });
        continue;
      }

      const coordCheck = validateCoordinates(latVal, lngVal);
      if (!coordCheck.valid) {
        rejectedRows.push({ row: rowNum, state: stateCheck.value, district: distCheck.value, pincode: pincodeRaw, reason: coordCheck.message });
        continue;
      }

      const pinCheck = validatePincode(pincodeRaw, countryIso2);
      if (!pinCheck.valid) {
        rejectedRows.push({ row: rowNum, state: stateCheck.value, district: distCheck.value, pincode: pincodeRaw, reason: pinCheck.message });
        continue;
      }

      const stateKey = stateCheck.key;
      const districtKey = distCheck.key;
      const lat = coordCheck.lat;
      const lng = coordCheck.lng;

      if (!groupedData.has(stateKey)) {
        groupedData.set(stateKey, {
          stateName: stateCheck.value,
          districts: new Map()
        });
      }

      const stateGroup = groupedData.get(stateKey);
      if (!stateGroup.districts.has(districtKey)) {
        stateGroup.districts.set(districtKey, {
          districtName: distCheck.value,
          lat: lat !== 0 ? lat : 0,
          lng: lng !== 0 ? lng : 0,
          pincodesMap: new Map()
        });
      }

      const distGroup = stateGroup.districts.get(districtKey);
      if (distGroup.lat === 0 && lat !== 0) distGroup.lat = lat;
      if (distGroup.lng === 0 && lng !== 0) distGroup.lng = lng;

      if (pinCheck.pincode) {
        distGroup.pincodesMap.set(pinCheck.pincode, {
          pincode: pinCheck.pincode,
          lat: lat !== 0 ? lat : (distGroup.lat || 0),
          lng: lng !== 0 ? lng : (distGroup.lng || 0),
          locality: locality ? normalizeGeoName(locality) : '',
          is_active: true
        });
      }
    }

    if (groupedData.size === 0) {
      return res.status(400).json({
        status: "error",
        message: "No valid State and District pairs found in uploaded data. Check rejected rows for details.",
        rejected_rows: rejectedRows.slice(0, 50),
        rejected_count: rejectedRows.length
      });
    }

    // 3. Load existing states for this country keyed by normalizeGeoKey (prevents any case/space/alias duplicates)
    const existingStates = await GeoLevel1.find({
      level_0: targetCountry._id,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    });
    const existingStateByKey = new Map();
    for (const s of existingStates) {
      const k = normalizeGeoKey(s.name);
      if (k && !existingStateByKey.has(k)) existingStateByKey.set(k, s);
    }

    let statesCreated = 0;
    let statesUpdated = 0;
    let districtsCreated = 0;
    let districtsUpdated = 0;
    let pincodesAdded = 0;

    // 4. Process database upserts
    for (const [stateKey, stateObj] of groupedData.entries()) {
      let stateDoc = lockedState || existingStateByKey.get(stateKey);

      if (!stateDoc) {
        stateDoc = await GeoLevel1.create({
          name: stateObj.stateName,
          level_0: targetCountry._id,
          is_active: true
        });
        existingStateByKey.set(stateKey, stateDoc);
        statesCreated++;
      } else {
        let changed = false;
        if (!stateDoc.is_active) {
          stateDoc.is_active = true;
          changed = true;
        }
        if (stateDoc.name !== stateObj.stateName && !lockedState) {
          stateDoc.name = stateObj.stateName;
          changed = true;
        }
        if (changed) await stateDoc.save();
        statesUpdated++;
      }

      // Load existing districts for this state keyed by normalizeGeoKey
      const existingDistricts = await GeoLevel2.find({
        level_1: stateDoc._id,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      });
      const existingDistByKey = new Map();
      for (const d of existingDistricts) {
        const k = normalizeGeoKey(d.name);
        if (k && !existingDistByKey.has(k)) existingDistByKey.set(k, d);
      }

      for (const [distKey, distObj] of stateObj.districts.entries()) {
        let distDoc = existingDistByKey.get(distKey);
        const newPincodes = Array.from(distObj.pincodesMap.values());

        if (!distDoc) {
          distDoc = await GeoLevel2.create({
            name: distObj.districtName,
            level_1: stateDoc._id,
            is_active: true,
            lat: distObj.lat || 0,
            lng: distObj.lng || 0,
            pincodes: newPincodes
          });
          existingDistByKey.set(distKey, distDoc);
          districtsCreated++;
          pincodesAdded += newPincodes.length;
        } else {
          const existingPins = distDoc.pincodes || [];
          const pinMap = new Map();
          for (const p of existingPins) {
            if (p && p.pincode) pinMap.set(p.pincode.toString().trim(), p);
          }
          for (const np of newPincodes) {
            const key = np.pincode.toString().trim();
            if (pinMap.has(key)) {
              const curr = pinMap.get(key);
              if (np.lat && (!curr.lat || curr.lat === 0)) curr.lat = np.lat;
              if (np.lng && (!curr.lng || curr.lng === 0)) curr.lng = np.lng;
              if (np.locality && !curr.locality) curr.locality = np.locality;
            } else {
              pinMap.set(key, np);
              pincodesAdded++;
            }
          }

          distDoc.pincodes = Array.from(pinMap.values());
          if ((!distDoc.lat || distDoc.lat === 0) && distObj.lat) distDoc.lat = distObj.lat;
          if ((!distDoc.lng || distDoc.lng === 0) && distObj.lng) distDoc.lng = distObj.lng;
          if (!distDoc.is_active) distDoc.is_active = true;

          await distDoc.save();
          districtsUpdated++;
        }
      }
    }

    clearGeoCache();

    return res.status(200).json({
      status: "success",
      message: `Imported ${locations.length - rejectedRows.length} valid rows. States: ${statesCreated} created, ${statesUpdated} matched. Districts: ${districtsCreated} created, ${districtsUpdated} updated. Pincodes added: ${pincodesAdded}.${rejectedRows.length ? ` (${rejectedRows.length} invalid rows skipped)` : ''}`,
      stats: {
        total_rows: locations.length,
        valid_rows: locations.length - rejectedRows.length,
        rejected_count: rejectedRows.length,
        states_created: statesCreated,
        states_updated: statesUpdated,
        states_count: statesCreated + statesUpdated,
        districts_created: districtsCreated,
        districts_updated: districtsUpdated,
        districts_count: districtsCreated + districtsUpdated,
        pincodes_count: pincodesAdded
      },
      rejected_rows: rejectedRows.slice(0, 50)
    });
  } catch (error) {
    console.error("bulk_upload_locations error:", error);
    return res.status(500).json({
      status: "error",
      message: "Failed to process location bulk upload.",
      error: error.message
    });
  }
};

/**
 * Helper: Find any active FranchiseeCluster or Geo Cluster assigned to a district.
 */
const findAssignedClustersForDistrict = async (districtDoc) => {
  const distId = districtDoc._id;
  const distKey = normalizeGeoKey(districtDoc.name);

  const [franchiseeClusters, geoClusters] = await Promise.all([
    FranchiseeCluster.find({
      deleted_at: null,
      $or: [
        { district_ids: distId },
        { state_id: districtDoc.level_1 }
      ]
    }).select('_id cluster_name cluster_code district_ids district_names').lean(),
    districtDoc.cluster
      ? Cluster.findOne({
          _id: districtDoc.cluster,
          $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
        }).select('_id name').lean()
      : Promise.resolve(null)
  ]);

  const matched = [];
  for (const fc of franchiseeClusters) {
    const idMatch = (fc.district_ids || []).some((id) => id && id.toString() === distId.toString());
    const nameMatch = (fc.district_names || []).some((n) => normalizeGeoKey(n) === distKey);
    if (idMatch || nameMatch) {
      matched.push({
        id: fc._id.toString(),
        name: fc.cluster_name,
        code: fc.cluster_code || '',
        type: 'franchisee_cluster'
      });
    }
  }
  if (geoClusters) {
    matched.push({
      id: geoClusters._id.toString(),
      name: geoClusters.name,
      code: '',
      type: 'geo_cluster'
    });
  }
  return matched;
};

/**
 * Country CRUD: Add, Update, Delete
 */
const add_country = async (req, res) => {
  try {
    const { name, iso2, phone_code, min_phone_length, max_phone_length, currency_name, currency_code, lat, lng } = req.body;
    const nameCheck = validateGeoName(name, 'Country');
    if (!nameCheck.valid) {
      return res.status(400).json({ status: "error", message: nameCheck.message });
    }
    if (!iso2 || !/^[a-zA-Z]{2}$/.test(String(iso2).trim())) {
      return res.status(400).json({ status: "error", message: "Valid 2-letter ISO2 code is required." });
    }
    if (!phone_code || !String(phone_code).trim()) {
      return res.status(400).json({ status: "error", message: "Phone code is required (e.g. +91)." });
    }

    const coordCheck = validateCoordinates(lat, lng);
    if (!coordCheck.valid) {
      return res.status(400).json({ status: "error", message: coordCheck.message });
    }

    const existing = await GeoLevel0.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
    const dup = existing.find((c) => normalizeGeoKey(c.name) === nameCheck.key || (c.iso2 || '').toUpperCase() === String(iso2).trim().toUpperCase());
    if (dup) {
      return res.status(409).json({ status: "error", message: `Country "${dup.name}" (${dup.iso2}) already exists.` });
    }

    const created = await GeoLevel0.create({
      name: nameCheck.value,
      iso2: String(iso2).trim().toUpperCase(),
      phone_code: String(phone_code).trim(),
      min_phone_length: Number(min_phone_length) || 0,
      max_phone_length: Number(max_phone_length) || 0,
      currency_name: (currency_name || '').toString().trim(),
      currency_code: (currency_code || '').toString().trim().toUpperCase(),
      is_active: true
    });

    if (coordCheck.lat !== 0 || coordCheck.lng !== 0) {
      await BoundaryLevel0.findOneAndUpdate(
        { iso2: created.iso2 },
        { $set: { iso2: created.iso2, lat: coordCheck.lat, lng: coordCheck.lng } },
        { upsert: true }
      );
    }

    clearGeoCache();
    return res.status(201).json({ status: "success", message: `Country "${created.name}" added successfully.`, country: created });
  } catch (err) {
    console.error("add_country error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to add country." });
  }
};

const update_country = async (req, res) => {
  try {
    const { country_id } = req.params;
    const { name, iso2, phone_code, min_phone_length, max_phone_length, currency_name, currency_code, lat, lng } = req.body;
    if (!country_id || !mongoose.Types.ObjectId.isValid(country_id)) {
      return res.status(400).json({ status: "error", message: "Valid country_id is required." });
    }

    const countryDoc = await GeoLevel0.findOne({ _id: country_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (!countryDoc) {
      return res.status(404).json({ status: "error", message: "Country not found." });
    }

    if (name !== undefined) {
      const nameCheck = validateGeoName(name, 'Country');
      if (!nameCheck.valid) return res.status(400).json({ status: "error", message: nameCheck.message });
      const others = await GeoLevel0.find({ _id: { $ne: country_id }, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
      if (others.some((c) => normalizeGeoKey(c.name) === nameCheck.key)) {
        return res.status(409).json({ status: "error", message: `Another country named "${nameCheck.value}" already exists.` });
      }
      countryDoc.name = nameCheck.value;
    }

    if (iso2 !== undefined) {
      const cleanIso = String(iso2).trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(cleanIso)) return res.status(400).json({ status: "error", message: "Valid 2-letter ISO2 code is required." });
      const isoDup = await GeoLevel0.findOne({ _id: { $ne: country_id }, iso2: cleanIso, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
      if (isoDup) return res.status(409).json({ status: "error", message: `ISO2 code "${cleanIso}" is already used by "${isoDup.name}".` });
      countryDoc.iso2 = cleanIso;
    }

    if (phone_code !== undefined) countryDoc.phone_code = String(phone_code).trim();
    if (min_phone_length !== undefined) countryDoc.min_phone_length = Number(min_phone_length) || 0;
    if (max_phone_length !== undefined) countryDoc.max_phone_length = Number(max_phone_length) || 0;
    if (currency_name !== undefined) countryDoc.currency_name = String(currency_name).trim();
    if (currency_code !== undefined) countryDoc.currency_code = String(currency_code).trim().toUpperCase();

    await countryDoc.save();

    if (lat !== undefined || lng !== undefined) {
      const coordCheck = validateCoordinates(lat, lng);
      if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });
      await BoundaryLevel0.findOneAndUpdate(
        { iso2: countryDoc.iso2 },
        { $set: { iso2: countryDoc.iso2, lat: coordCheck.lat, lng: coordCheck.lng } },
        { upsert: true }
      );
    }

    clearGeoCache();
    return res.status(200).json({ status: "success", message: `Country "${countryDoc.name}" updated successfully.`, country: countryDoc });
  } catch (err) {
    console.error("update_country error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to update country." });
  }
};

const delete_country = async (req, res) => {
  try {
    const { country_id } = req.params;
    if (!country_id || !mongoose.Types.ObjectId.isValid(country_id)) {
      return res.status(400).json({ status: "error", message: "Valid country_id is required." });
    }
    const countryDoc = await GeoLevel0.findOne({ _id: country_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (!countryDoc) return res.status(404).json({ status: "error", message: "Country not found." });

    const stateCount = await GeoLevel1.countDocuments({ level_0: country_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (stateCount > 0) {
      return res.status(409).json({
        status: "error",
        message: `Cannot delete "${countryDoc.name}" because it has ${stateCount} state(s). Please delete those states first.`
      });
    }

    await GeoLevel0.updateOne({ _id: country_id }, { $set: { deleted_at: new Date(), is_active: false } });
    clearGeoCache();
    return res.status(200).json({ status: "success", message: `Country "${countryDoc.name}" deleted successfully.` });
  } catch (err) {
    console.error("delete_country error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to delete country." });
  }
};

/**
 * State CRUD: Add, Update, Delete
 */
const add_state = async (req, res) => {
  try {
    const { country_id, name, lat, lng, expected_districts_count, expected_pincodes_count, pincodes } = req.body;
    if (!country_id || !mongoose.Types.ObjectId.isValid(country_id)) {
      return res.status(400).json({ status: "error", message: "Valid country_id is required." });
    }
    const countryDoc = await GeoLevel0.findOne({ _id: country_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
    if (!countryDoc) return res.status(404).json({ status: "error", message: "Country not found." });

    const nameCheck = validateGeoName(name, 'State');
    if (!nameCheck.valid) return res.status(400).json({ status: "error", message: nameCheck.message });

    const coordCheck = validateCoordinates(lat, lng);
    if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });

    const existingStates = await GeoLevel1.find({ level_0: country_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
    const dup = existingStates.find((s) => normalizeGeoKey(s.name) === nameCheck.key);
    if (dup) {
      return res.status(409).json({ status: "error", message: `State "${dup.name}" already exists in ${countryDoc.name}.` });
    }

    const iso2 = (countryDoc.iso2 || 'IN').toUpperCase();
    const pinMap = new Map();
    if (Array.isArray(pincodes)) {
      for (const p of pincodes) {
        const rawPin = typeof p === 'object' ? p.pincode : p;
        const pinCheck = validatePincode(rawPin, iso2);
        if (!pinCheck.valid) return res.status(400).json({ status: "error", message: pinCheck.message });
        if (pinCheck.pincode) {
          pinMap.set(pinCheck.pincode, {
            pincode: pinCheck.pincode,
            lat: coordCheck.lat,
            lng: coordCheck.lng,
            locality: typeof p === 'object' && p.locality ? normalizeGeoName(String(p.locality)) : '',
            is_active: true
          });
        }
      }
    }

    const created = await GeoLevel1.create({
      name: nameCheck.value,
      level_0: country_id,
      lat: coordCheck.lat,
      lng: coordCheck.lng,
      expected_districts_count: Math.max(0, Number(expected_districts_count) || 0),
      expected_pincodes_count: Math.max(0, Number(expected_pincodes_count) || 0),
      pincodes: Array.from(pinMap.values()),
      is_active: true
    });

    clearGeoCache();
    return res.status(201).json({ status: "success", message: `State "${created.name}" added successfully.`, state: created });
  } catch (err) {
    console.error("add_state error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to add state." });
  }
};

const update_state = async (req, res) => {
  try {
    const { state_id } = req.params;
    const { name, lat, lng, expected_districts_count, expected_pincodes_count, pincodes } = req.body;
    if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
      return res.status(400).json({ status: "error", message: "Valid state_id is required." });
    }

    const stateDoc = await GeoLevel1.findOne({ _id: state_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).populate('level_0');
    if (!stateDoc) return res.status(404).json({ status: "error", message: "State not found." });

    if (name !== undefined) {
      const nameCheck = validateGeoName(name, 'State');
      if (!nameCheck.valid) return res.status(400).json({ status: "error", message: nameCheck.message });

      const others = await GeoLevel1.find({
        _id: { $ne: state_id },
        level_0: stateDoc.level_0?._id || stateDoc.level_0,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).lean();
      const dup = others.find((s) => normalizeGeoKey(s.name) === nameCheck.key);
      if (dup) {
        return res.status(409).json({ status: "error", message: `Another state "${dup.name}" already exists in this country.` });
      }
      stateDoc.name = nameCheck.value;
    }

    if (lat !== undefined || lng !== undefined) {
      const coordCheck = validateCoordinates(lat ?? stateDoc.lat, lng ?? stateDoc.lng);
      if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });
      stateDoc.lat = coordCheck.lat;
      stateDoc.lng = coordCheck.lng;
    }

    if (expected_districts_count !== undefined) {
      stateDoc.expected_districts_count = Math.max(0, Number(expected_districts_count) || 0);
    }
    if (expected_pincodes_count !== undefined) {
      stateDoc.expected_pincodes_count = Math.max(0, Number(expected_pincodes_count) || 0);
    }

    if (Array.isArray(pincodes)) {
      const iso2 = (stateDoc.level_0?.iso2 || 'IN').toUpperCase();
      const pinMap = new Map((stateDoc.pincodes || []).map((p) => [p.pincode, p]));
      for (const p of pincodes) {
        const rawPin = typeof p === 'object' ? p.pincode : p;
        const pinCheck = validatePincode(rawPin, iso2);
        if (!pinCheck.valid) return res.status(400).json({ status: "error", message: pinCheck.message });
        if (pinCheck.pincode && !pinMap.has(pinCheck.pincode)) {
          pinMap.set(pinCheck.pincode, {
            pincode: pinCheck.pincode,
            lat: stateDoc.lat || 0,
            lng: stateDoc.lng || 0,
            locality: typeof p === 'object' && p.locality ? normalizeGeoName(String(p.locality)) : '',
            is_active: true
          });
        }
      }
      stateDoc.pincodes = Array.from(pinMap.values());
    }

    await stateDoc.save();
    await FranchiseeCluster.updateMany({ state_id: stateDoc._id, deleted_at: null }, { $set: { state_name: stateDoc.name } });

    clearGeoCache();
    return res.status(200).json({ status: "success", message: `State "${stateDoc.name}" updated successfully.`, state: stateDoc });
  } catch (err) {
    console.error("update_state error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to update state." });
  }
};

const delete_state = async (req, res) => {
  try {
    const { state_id } = req.params;
    if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
      return res.status(400).json({ status: "error", message: "Valid state_id is required." });
    }

    const stateDoc = await GeoLevel1.findOne({ _id: state_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (!stateDoc) return res.status(404).json({ status: "error", message: "State not found." });

    const [activeClusters, districtCount] = await Promise.all([
      FranchiseeCluster.find({ state_id, deleted_at: null }).select('_id cluster_name cluster_code').lean(),
      GeoLevel2.countDocuments({ level_1: state_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] })
    ]);

    if (activeClusters.length > 0) {
      return res.status(409).json({
        status: "error",
        code: "STATE_HAS_CLUSTERS",
        message: `State "${stateDoc.name}" has ${activeClusters.length} assigned cluster(s) (${activeClusters.map((c) => c.cluster_name).join(', ')}). Please delete those clusters first.`,
        assigned_clusters: activeClusters.map((c) => ({ id: c._id.toString(), name: c.cluster_name, code: c.cluster_code }))
      });
    }

    if (districtCount > 0) {
      return res.status(409).json({
        status: "error",
        code: "STATE_HAS_DISTRICTS",
        message: `State "${stateDoc.name}" still has ${districtCount} district(s). Please delete those districts first.`
      });
    }

    await GeoLevel1.updateOne({ _id: state_id }, { $set: { deleted_at: new Date(), is_active: false } });
    clearGeoCache();
    return res.status(200).json({ status: "success", message: `State "${stateDoc.name}" deleted successfully.` });
  } catch (err) {
    console.error("delete_state error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to delete state." });
  }
};

/**
 * District CRUD: Add, Update, Delete (with Cluster Guard)
 */
const add_district = async (req, res) => {
  try {
    const { state_id, name, lat, lng, expected_pincodes_count, pincodes } = req.body;
    if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
      return res.status(400).json({ status: "error", message: "Valid state_id is required." });
    }
    const stateDoc = await GeoLevel1.findOne({ _id: state_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).populate('level_0').lean();
    if (!stateDoc) return res.status(404).json({ status: "error", message: "State not found." });

    const nameCheck = validateGeoName(name, 'District');
    if (!nameCheck.valid) return res.status(400).json({ status: "error", message: nameCheck.message });

    const coordCheck = validateCoordinates(lat, lng);
    if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });

    const existing = await GeoLevel2.find({ level_1: state_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).lean();
    const dup = existing.find((d) => normalizeGeoKey(d.name) === nameCheck.key);
    if (dup) {
      return res.status(409).json({ status: "error", message: `District "${dup.name}" already exists in ${stateDoc.name}.` });
    }

    const iso2 = (stateDoc.level_0?.iso2 || 'IN').toUpperCase();
    const pinMap = new Map();
    if (Array.isArray(pincodes)) {
      for (const p of pincodes) {
        const rawPin = typeof p === 'object' ? p.pincode : p;
        const pinCheck = validatePincode(rawPin, iso2);
        if (!pinCheck.valid) return res.status(400).json({ status: "error", message: pinCheck.message });
        if (pinCheck.pincode) {
          const pCoords = typeof p === 'object' ? validateCoordinates(p.lat ?? coordCheck.lat, p.lng ?? coordCheck.lng) : { valid: true, lat: coordCheck.lat, lng: coordCheck.lng };
          if (!pCoords.valid) return res.status(400).json({ status: "error", message: pCoords.message });
          pinMap.set(pinCheck.pincode, {
            pincode: pinCheck.pincode,
            lat: pCoords.lat,
            lng: pCoords.lng,
            locality: typeof p === 'object' && p.locality ? normalizeGeoName(String(p.locality)) : '',
            is_active: true
          });
        }
      }
    }

    const created = await GeoLevel2.create({
      name: nameCheck.value,
      level_1: state_id,
      lat: coordCheck.lat,
      lng: coordCheck.lng,
      expected_pincodes_count: Math.max(0, Number(expected_pincodes_count) || 0),
      pincodes: Array.from(pinMap.values()),
      is_active: true
    });

    clearGeoCache();
    return res.status(201).json({ status: "success", message: `District "${created.name}" added successfully.`, district: created });
  } catch (err) {
    console.error("add_district error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to add district." });
  }
};

const update_district = async (req, res) => {
  try {
    const { district_id } = req.params;
    const { name, lat, lng, expected_pincodes_count, pincodes, area_type } = req.body;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }

    const districtDoc = await GeoLevel2.findOne({ _id: district_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] })
      .populate({ path: 'level_1', populate: { path: 'level_0' } });
    if (!districtDoc) return res.status(404).json({ status: "error", message: "District not found." });

    const oldName = districtDoc.name;
    if (name !== undefined) {
      const nameCheck = validateGeoName(name, 'District');
      if (!nameCheck.valid) return res.status(400).json({ status: "error", message: nameCheck.message });
      const others = await GeoLevel2.find({
        _id: { $ne: district_id },
        level_1: districtDoc.level_1?._id || districtDoc.level_1,
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
      }).lean();
      const dup = others.find((d) => normalizeGeoKey(d.name) === nameCheck.key);
      if (dup) {
        return res.status(409).json({ status: "error", message: `Another district "${dup.name}" already exists in this state.` });
      }
      districtDoc.name = nameCheck.value;
    }

    if (lat !== undefined || lng !== undefined) {
      const coordCheck = validateCoordinates(lat ?? districtDoc.lat, lng ?? districtDoc.lng);
      if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });
      districtDoc.lat = coordCheck.lat;
      districtDoc.lng = coordCheck.lng;
    }

    if (expected_pincodes_count !== undefined) {
      districtDoc.expected_pincodes_count = Math.max(0, Number(expected_pincodes_count) || 0);
    }

    if (area_type !== undefined && ['urban', 'rural', 'mixed', 'unassigned'].includes(String(area_type).toLowerCase())) {
      const nextType = String(area_type).toLowerCase();
      const prevType = districtDoc.area_type || 'unassigned';
      if (prevType !== nextType) {
        const adminName = req.user?.name || req.user?.email || 'Admin';
        districtDoc.area_type = nextType;
        districtDoc.classification_source = nextType === 'unassigned' ? 'unclassified' : 'admin_configured';
        districtDoc.effective_date = req.body.effective_date ? new Date(req.body.effective_date) : new Date();
        districtDoc.updated_by = adminName;
        districtDoc.last_updated = new Date();
        districtDoc.classification_history = districtDoc.classification_history || [];
        districtDoc.classification_history.push({
          previous_area_type: prevType,
          new_area_type: nextType,
          source: 'admin_configured',
          updated_by: adminName,
          updated_at: new Date(),
          note: req.body.note || ''
        });
      }
    }

    if (Array.isArray(pincodes) && pincodes.length > 0) {
      const iso2 = (districtDoc.level_1?.level_0?.iso2 || 'IN').toUpperCase();
      const pinMap = new Map((districtDoc.pincodes || []).map((p) => [(p.pincode || '').trim(), p]));
      for (const p of pincodes) {
        const rawPin = typeof p === 'object' ? p.pincode : p;
        const pinCheck = validatePincode(rawPin, iso2);
        if (!pinCheck.valid) return res.status(400).json({ status: "error", message: pinCheck.message });
        if (pinCheck.pincode && !pinMap.has(pinCheck.pincode)) {
          pinMap.set(pinCheck.pincode, {
            pincode: pinCheck.pincode,
            lat: districtDoc.lat || 0,
            lng: districtDoc.lng || 0,
            locality: typeof p === 'object' && p.locality ? normalizeGeoName(String(p.locality)) : '',
            is_active: true
          });
        }
      }
      districtDoc.pincodes = Array.from(pinMap.values());
    }

    await districtDoc.save();
    try {
      const { syncEpcsByDistrictIds } = require('../services/location.classification.service');
      await syncEpcsByDistrictIds([districtDoc._id]);
    } catch (syncErr) {
      console.warn('syncEpcsByDistrictIds (update_district) warn:', syncErr.message);
    }

    if (oldName !== districtDoc.name) {
      const linkedClusters = await FranchiseeCluster.find({ district_ids: districtDoc._id, deleted_at: null });
      for (const clu of linkedClusters) {
        const idx = (clu.district_ids || []).findIndex((id) => id && id.toString() === districtDoc._id.toString());
        if (idx >= 0 && Array.isArray(clu.district_names)) {
          clu.district_names[idx] = districtDoc.name;
          await clu.save();
        }
      }
    }

    clearGeoCache();
    try { require('../../../utils/syncVersion.util').bump(['clusters', 'cluster_pricing', 'epcs']); } catch {}
    return res.status(200).json({ status: "success", message: `District "${districtDoc.name}" updated successfully.`, district: districtDoc });
  } catch (err) {
    console.error("update_district error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to update district." });
  }
};

const delete_district = async (req, res) => {
  try {
    const { district_id } = req.params;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }

    const districtDoc = await GeoLevel2.findOne({ _id: district_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (!districtDoc) return res.status(404).json({ status: "error", message: "District not found." });

    const assignedClusters = await findAssignedClustersForDistrict(districtDoc);
    if (assignedClusters.length > 0) {
      const clusterNames = assignedClusters.map((c) => c.code ? `${c.name} (${c.code})` : c.name).join(', ');
      return res.status(409).json({
        status: "error",
        code: "DISTRICT_ASSIGNED_TO_CLUSTER",
        message: `District "${districtDoc.name}" is assigned to cluster(s): ${clusterNames}. Please delete or unassign the cluster first before deleting this district.`,
        assigned_clusters: assignedClusters
      });
    }

    await GeoLevel2.updateOne({ _id: district_id }, { $set: { deleted_at: new Date(), is_active: false } });
    clearGeoCache();
    return res.status(200).json({ status: "success", message: `District "${districtDoc.name}" deleted successfully.` });
  } catch (err) {
    console.error("delete_district error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to delete district." });
  }
};

/**
 * District Pincode CRUD: Add, Update, Delete
 */
const add_district_pincode = async (req, res) => {
  try {
    const { district_id } = req.params;
    const { pincode, locality, lat, lng, block_or_town, area_type } = req.body;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }

    const districtDoc = await GeoLevel2.findOne({ _id: district_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] })
      .populate({ path: 'level_1', populate: { path: 'level_0' } });
    if (!districtDoc) return res.status(404).json({ status: "error", message: "District not found." });

    const iso2 = (districtDoc.level_1?.level_0?.iso2 || 'IN').toUpperCase();
    const pinCheck = validatePincode(pincode, iso2);
    if (!pinCheck.valid || !pinCheck.pincode) {
      return res.status(400).json({ status: "error", message: pinCheck.message || "Valid pincode is required." });
    }

    const coordCheck = validateCoordinates(lat ?? districtDoc.lat, lng ?? districtDoc.lng);
    if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });

    const exists = (districtDoc.pincodes || []).some((p) => (p.pincode || '').trim() === pinCheck.pincode);
    if (exists) {
      return res.status(409).json({ status: "error", message: `Pincode ${pinCheck.pincode} already exists in ${districtDoc.name}.` });
    }

    const pinAreaType = ['urban', 'rural', 'unassigned'].includes(String(area_type || '').toLowerCase())
      ? String(area_type).toLowerCase()
      : 'unassigned';
    districtDoc.pincodes.push({
      pincode: pinCheck.pincode,
      locality: locality ? normalizeGeoName(String(locality)) : '',
      block_or_town: block_or_town ? String(block_or_town).trim() : '',
      area_type: pinAreaType,
      lat: coordCheck.lat,
      lng: coordCheck.lng,
      is_active: true
    });
    await districtDoc.save();
    try {
      const { syncEpcsByDistrictIds } = require('../services/location.classification.service');
      await syncEpcsByDistrictIds([districtDoc._id]);
    } catch (syncErr) {
      console.warn('syncEpcsByDistrictIds (update_district) warn:', syncErr.message);
    }
    clearGeoCache();

    return res.status(201).json({ status: "success", message: `Pincode ${pinCheck.pincode} added.`, pincodes: districtDoc.pincodes });
  } catch (err) {
    console.error("add_district_pincode error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to add pincode." });
  }
};

const update_district_pincode = async (req, res) => {
  try {
    const { district_id, pincode } = req.params;
    const { new_pincode, locality, lat, lng, is_active, block_or_town, area_type } = req.body;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }
    const cleanOldPin = String(pincode || '').trim();
    const districtDoc = await GeoLevel2.findOne({ _id: district_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] })
      .populate({ path: 'level_1', populate: { path: 'level_0' } });
    if (!districtDoc) return res.status(404).json({ status: "error", message: "District not found." });

    const idx = (districtDoc.pincodes || []).findIndex((p) => (p.pincode || '').trim() === cleanOldPin);
    if (idx === -1) return res.status(404).json({ status: "error", message: `Pincode ${cleanOldPin} not found.` });

    const iso2 = (districtDoc.level_1?.level_0?.iso2 || 'IN').toUpperCase();
    const targetPin = new_pincode !== undefined ? new_pincode : cleanOldPin;
    const pinCheck = validatePincode(targetPin, iso2);
    if (!pinCheck.valid || !pinCheck.pincode) {
      return res.status(400).json({ status: "error", message: pinCheck.message || "Valid pincode is required." });
    }

    if (pinCheck.pincode !== cleanOldPin) {
      const dup = districtDoc.pincodes.some((p, i) => i !== idx && (p.pincode || '').trim() === pinCheck.pincode);
      if (dup) return res.status(409).json({ status: "error", message: `Pincode ${pinCheck.pincode} already exists in ${districtDoc.name}.` });
    }

    const curr = districtDoc.pincodes[idx];
    const coordCheck = validateCoordinates(lat !== undefined ? lat : curr.lat, lng !== undefined ? lng : curr.lng);
    if (!coordCheck.valid) return res.status(400).json({ status: "error", message: coordCheck.message });

    curr.pincode = pinCheck.pincode;
    if (locality !== undefined) curr.locality = locality ? normalizeGeoName(String(locality)) : '';
    curr.lat = coordCheck.lat;
    curr.lng = coordCheck.lng;
    if (is_active !== undefined) curr.is_active = Boolean(is_active);
    if (block_or_town !== undefined) curr.block_or_town = String(block_or_town).trim();
    if (area_type !== undefined && ['urban', 'rural', 'unassigned'].includes(String(area_type).toLowerCase())) {
      curr.area_type = String(area_type).toLowerCase();
    }

    await districtDoc.save();
    try {
      const { syncEpcsByDistrictIds } = require('../services/location.classification.service');
      await syncEpcsByDistrictIds([districtDoc._id]);
    } catch (syncErr) {
      console.warn('syncEpcsByDistrictIds (update_district) warn:', syncErr.message);
    }
    clearGeoCache();
    return res.status(200).json({ status: "success", message: `Pincode ${curr.pincode} updated.`, pincodes: districtDoc.pincodes });
  } catch (err) {
    console.error("update_district_pincode error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to update pincode." });
  }
};

const delete_district_pincode = async (req, res) => {
  try {
    const { district_id, pincode } = req.params;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }
    const cleanPin = String(pincode || '').trim();
    const districtDoc = await GeoLevel2.findOne({ _id: district_id, $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] });
    if (!districtDoc) return res.status(404).json({ status: "error", message: "District not found." });

    const before = (districtDoc.pincodes || []).length;
    districtDoc.pincodes = (districtDoc.pincodes || []).filter((p) => (p.pincode || '').trim() !== cleanPin);
    if (districtDoc.pincodes.length === before) {
      return res.status(404).json({ status: "error", message: `Pincode ${cleanPin} not found.` });
    }

    await districtDoc.save();
    try {
      const { syncEpcsByDistrictIds } = require('../services/location.classification.service');
      await syncEpcsByDistrictIds([districtDoc._id]);
    } catch (syncErr) {
      console.warn('syncEpcsByDistrictIds (update_district) warn:', syncErr.message);
    }
    clearGeoCache();
    return res.status(200).json({ status: "success", message: `Pincode ${cleanPin} deleted.`, pincodes: districtDoc.pincodes });
  } catch (err) {
    console.error("delete_district_pincode error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to delete pincode." });
  }
};

/**
 * Get all pincodes for a specific district
 */
const get_district_pincodes = async (req, res) => {
  try {
    const { district_id } = req.params;
    if (!district_id || !mongoose.Types.ObjectId.isValid(district_id)) {
      return res.status(400).json({ status: "error", message: "Valid district_id is required." });
    }

    const district = await GeoLevel2.findById(district_id).lean();
    if (!district) {
      return res.status(404).json({ status: "error", message: "District not found." });
    }

    return res.status(200).json({
      status: "success",
      district: {
        id: district._id,
        name: district.name,
        lat: district.lat || 0,
        lng: district.lng || 0,
        pincodes_count: (district.pincodes || []).length,
        pincodes: district.pincodes || []
      }
    });
  } catch (error) {
    console.error("get_district_pincodes error:", error);
    return res.status(500).json({ status: "error", message: "Internal server error.", error: error.message });
  }
};


const bulk_update_district_area_type = async (req, res) => {
  try {
    const { district_ids, area_type, effective_date, note } = req.body;
    const normalizedType = String(area_type || '').toLowerCase();
    if (!Array.isArray(district_ids) || district_ids.length === 0) {
      return res.status(400).json({ status: "error", message: "district_ids array is required." });
    }
    if (!['urban', 'rural', 'mixed', 'unassigned'].includes(normalizedType)) {
      return res.status(400).json({ status: "error", message: "Valid area_type (urban | rural | mixed | unassigned) is required." });
    }
    const validIds = district_ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) {
      return res.status(400).json({ status: "error", message: "No valid district IDs provided." });
    }
    const adminName = req.user?.name || req.user?.email || 'Admin';
    const now = new Date();
    const effDate = effective_date ? new Date(effective_date) : now;
    const existingDocs = await GeoLevel2.find({
      _id: { $in: validIds },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }]
    }).select('_id area_type').lean();

    const bulkOps = existingDocs.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: {
          $set: {
            area_type: normalizedType,
            classification_source: normalizedType === 'unassigned' ? 'unclassified' : 'admin_configured',
            effective_date: effDate,
            updated_by: adminName,
            last_updated: now
          },
          $push: {
            classification_history: {
              previous_area_type: doc.area_type || 'unassigned',
              new_area_type: normalizedType,
              source: 'admin_configured',
              updated_by: adminName,
              updated_at: now,
              note: note || 'Bulk update'
            }
          }
        }
      }
    }));
    const result = bulkOps.length > 0 ? await GeoLevel2.bulkWrite(bulkOps) : { modifiedCount: 0 };
    clearGeoCache();
    try {
      const { syncEpcsByDistrictIds } = require('../services/location.classification.service');
      await syncEpcsByDistrictIds(validIds);
    } catch (syncErr) {
      console.warn('syncEpcsByDistrictIds (bulk) warn:', syncErr.message);
    }
    try { require('../../../utils/syncVersion.util').bump(['clusters', 'cluster_pricing', 'epcs']); } catch {}
    return res.status(200).json({
      status: "success",
      message: `Updated ${result.modifiedCount || validIds.length} district(s) as ${normalizedType.toUpperCase()}.`,
      modified_count: result.modifiedCount || 0
    });
  } catch (err) {
    console.error("bulk_update_district_area_type error:", err);
    return res.status(500).json({ status: "error", message: err.message || "Failed to update district area types." });
  }
};

module.exports = {
  bulk_upload_locations,
  get_district_pincodes,
  add_country,
  update_country,
  delete_country,
  add_state,
  update_state,
  delete_state,
  add_district,
  update_district,
  bulk_update_district_area_type,
  delete_district,
  add_district_pincode,
  update_district_pincode,
  delete_district_pincode,
  deactivation_otp,
  get_countries,
  get_active_countries,
  get_country,
  get_states,
  get_active_states,
  get_state,
  get_districts,
  get_active_districts,
  get_district,
  activate_country,
  activate_state,
  activate_district,
  deactivate_country,
  deactivate_state,
  deactivate_district,
  get_urban_cities,
  add_urban_cities,
  exclude_urban_city,
  get_excluded_urban_cities,
  delete_excluded_urban_city,
  get_rural_cities,
  add_rural_cities,
  exclude_rural_city,
  get_excluded_rural_cities,
  delete_excluded_rural_city,
  add_cluster,
  get_clusters,
  assign_district_to_cluster,
  reassign_district_to_another_cluster_otp,
  reassign_district_to_another_cluster,
  delete_cluster_otp,
  delete_cluster,
  edit_cluster_name,
  get_zones_by_cluster,
  add_zone,
  delete_zone
};
