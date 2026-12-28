const mongoose = require('mongoose');
const CompanyWarehouse = require('../models/CompanyWarehouse.schema');
const GeoLevel1 = require('../models/geolocation_db/geolocation_level_1.schema');

// Short in-memory TTL cache (60s) eliminates repeated full-collection scans on MongoDB Atlas
const CACHE_TTL_MS = 60000;
let _allCache = { map: null, expiresAt: 0 };

/**
 * Shared live warehouse lookup helper (reads raw company_warehouses collection
 * so warehouse_name, state_name, city are never stripped by narrow schemas).
 */
const buildWarehouseMap = async (warehouseIds = null) => {
    const now = Date.now();
    // Fast path: serve from 60s cache if warm
    if (_allCache.map && now < _allCache.expiresAt) {
        if (!Array.isArray(warehouseIds)) return new Map(_allCache.map);
        const filtered = new Map();
        for (const id of warehouseIds) {
            if (!id) continue;
            const k = id.toString();
            if (_allCache.map.has(k)) filtered.set(k, _allCache.map.get(k));
        }
        if (filtered.size > 0 || warehouseIds.length === 0) return filtered;
    }

    const query = { deleted_at: null };
    const rows = await CompanyWarehouse.collection.find(query).toArray();
    const stateIds = [...new Set(rows.map(r => r.level_1).filter(Boolean).map(id => id.toString()))];
    let stateMap = {};
    if (stateIds.length > 0) {
        const states = await GeoLevel1.find({ _id: { $in: stateIds } }).select('name').lean().catch(() => []);
        stateMap = Object.fromEntries(states.map(s => [s._id.toString(), s.name]));
    }

    const fullMap = new Map();
    for (const w of rows) {
        const idStr = w._id.toString();
        fullMap.set(idStr, {
            _id: w._id,
            name: w.warehouse_name || w.name || w.warehouse_code || w.code || 'Warehouse',
            code: w.warehouse_code || w.code || '',
            state_name: w.state_name || (w.level_1 ? stateMap[w.level_1.toString()] : '') || '',
            city_name: w.city || w.city_name || '',
            is_active: w.is_active !== false
        });
    }
    _allCache = { map: fullMap, expiresAt: now + CACHE_TTL_MS };

    if (!Array.isArray(warehouseIds)) return new Map(fullMap);
    const filtered = new Map();
    for (const id of warehouseIds) {
        if (!id) continue;
        const k = id.toString();
        if (fullMap.has(k)) filtered.set(k, fullMap.get(k));
    }
    return filtered;
};

module.exports = { buildWarehouseMap };
