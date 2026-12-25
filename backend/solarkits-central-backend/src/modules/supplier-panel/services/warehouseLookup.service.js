const mongoose = require('mongoose');
const CompanyWarehouse = require('../models/CompanyWarehouse.schema');
const GeoLevel1 = require('../models/geolocation_db/geolocation_level_1.schema');

/**
 * Shared live warehouse lookup helper (reads raw company_warehouses collection
 * so warehouse_name, state_name, city are never stripped by narrow schemas).
 */
const buildWarehouseMap = async (warehouseIds = null) => {
    const query = { deleted_at: null };
    if (Array.isArray(warehouseIds)) {
        const validIds = [...new Set(warehouseIds.filter(Boolean).map(id => id.toString()))]
            .filter(id => mongoose.Types.ObjectId.isValid(id))
            .map(id => new mongoose.Types.ObjectId(id));
        if (validIds.length === 0) return new Map();
        query._id = { $in: validIds };
    }

    const rows = await CompanyWarehouse.collection.find(query).toArray();
    const stateIds = [...new Set(rows.map(r => r.level_1).filter(Boolean).map(id => id.toString()))];
    let stateMap = {};
    if (stateIds.length > 0) {
        const states = await GeoLevel1.find({ _id: { $in: stateIds } }).select('name').lean().catch(() => []);
        stateMap = Object.fromEntries(states.map(s => [s._id.toString(), s.name]));
    }

    const map = new Map();
    for (const w of rows) {
        const idStr = w._id.toString();
        map.set(idStr, {
            _id: w._id,
            name: w.warehouse_name || w.name || w.warehouse_code || w.code || 'Warehouse',
            code: w.warehouse_code || w.code || '',
            state_name: w.state_name || (w.level_1 ? stateMap[w.level_1.toString()] : '') || '',
            city_name: w.city || w.city_name || '',
            is_active: w.is_active !== false
        });
    }
    return map;
};

module.exports = { buildWarehouseMap };
