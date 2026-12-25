const ProductSkuPrice = require('../models/core_db/product_sku_prices.schema');

/**
 * Pure benchmark comparison helper (zero static values).
 */
const computeBenchmarkVariance = (supplierRate, benchmarkRate) => {
    const sRate = Number(supplierRate);
    const bRate = Number(benchmarkRate);

    if (!Number.isFinite(sRate) || !Number.isFinite(bRate) || bRate <= 0) {
        return {
            benchmark_rate: Number.isFinite(bRate) && bRate > 0 ? bRate : null,
            variance_amount: 0,
            variance_percent: 0,
            is_above_benchmark: false
        };
    }

    const varianceAmount = Math.round((sRate - bRate) * 100) / 100;
    const variancePercent = Math.round(((sRate - bRate) / bRate) * 10000) / 100;

    return {
        benchmark_rate: bRate,
        variance_amount: varianceAmount,
        variance_percent: variancePercent,
        is_above_benchmark: sRate > bRate
    };
};

/**
 * Resolves live benchmark rate for a SKU from product_sku_prices if not provided.
 */
const resolveLiveBenchmarkRate = async ({ skuId, explicitBenchmarkRate = null }) => {
    if (explicitBenchmarkRate !== null && explicitBenchmarkRate !== undefined && Number(explicitBenchmarkRate) > 0) {
        return Number(explicitBenchmarkRate);
    }
    if (!skuId) return null;
    try {
        const doc = await ProductSkuPrice.findOne({ sku_id: skuId, is_active: true })
            .sort({ updated_at: -1 })
            .lean();
        if (!doc) return null;
        return Number(doc.benchmark_price || doc.base_price || doc.price || 0) || null;
    } catch (_) {
        return null;
    }
};

module.exports = {
    computeBenchmarkVariance,
    resolveLiveBenchmarkRate
};
