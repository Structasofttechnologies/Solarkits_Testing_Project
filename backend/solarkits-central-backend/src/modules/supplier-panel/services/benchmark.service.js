const mongoose = require('mongoose');
const ProductSkuPrice = require('../models/core_db/product_sku_prices.schema');
const ProductSku = require('../models/core_db/product_skus.schema');
const Product = require('../models/core_db/products.schema');
const ProductTemplate = require('../models/core_db/product_templates.schema');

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

const extractPrice = (doc) => Number(doc?.benchmark_price || doc?.base_price || doc?.price || 0) || null;

/**
 * Smart 3-tier live benchmark lookup from core_db.product_sku_prices:
 *  1) Explicit benchmark override (if passed)
 *  2) Exact sku_id match
 *  3) Active SKU under product_id
 *  4) Active SKU under template_id / product_type
 */
const resolveLiveBenchmarkRate = async ({ skuId = null, productId = null, templateId = null, explicitBenchmarkRate = null } = {}) => {
    if (explicitBenchmarkRate !== null && explicitBenchmarkRate !== undefined && Number(explicitBenchmarkRate) > 0) {
        return Number(explicitBenchmarkRate);
    }
    try {
        // Tier 1: Exact SKU
        if (skuId && mongoose.Types.ObjectId.isValid(skuId)) {
            const doc = await ProductSkuPrice.findOne({ sku_id: skuId, is_active: true }).sort({ updated_at: -1 }).lean();
            const val = extractPrice(doc);
            if (val) return val;
        }
        // Tier 2: Product -> SKUs
        if (productId && mongoose.Types.ObjectId.isValid(productId)) {
            const skus = await ProductSku.find({ product_id: productId, deleted_at: null }).select('_id').lean();
            const skuIds = skus.map(s => s._id);
            if (skuIds.length) {
                const doc = await ProductSkuPrice.findOne({ sku_id: { $in: skuIds }, is_active: true }).sort({ updated_at: -1 }).lean();
                const val = extractPrice(doc);
                if (val) return val;
            }
        }
        // Tier 3: Template -> Products -> SKUs
        if (templateId && mongoose.Types.ObjectId.isValid(templateId)) {
            const products = await Product.find({ template_id: templateId, deleted_at: null }).select('_id').lean();
            const prIds = products.map(p => p._id);
            if (prIds.length) {
                const skus = await ProductSku.find({ product_id: { $in: prIds }, deleted_at: null }).select('_id').lean();
                const skuIds = skus.map(s => s._id);
                if (skuIds.length) {
                    const doc = await ProductSkuPrice.findOne({ sku_id: { $in: skuIds }, is_active: true }).sort({ updated_at: -1 }).lean();
                    const val = extractPrice(doc);
                    if (val) return val;
                }
            }
        }
        return null;
    } catch (_) {
        return null;
    }
};

/**
 * Lists all active master benchmark prices from core_db.product_sku_prices
 * enriched with SKU code, Product name, and Product Template name.
 */
const listMasterBenchmarks = async () => {
    const prices = await ProductSkuPrice.find({ is_active: true }).sort({ updated_at: -1 }).limit(300).lean();
    if (!prices.length) return [];

    const skuIds = [...new Set(prices.map(p => p.sku_id?.toString()).filter(Boolean))];
    const skus = skuIds.length ? await ProductSku.find({ _id: { $in: skuIds } }).select('sku_code product_id').lean() : [];
    const skuMap = new Map(skus.map(s => [s._id.toString(), s]));

    const prIds = [...new Set(skus.map(s => s.product_id?.toString()).filter(Boolean))];
    const products = prIds.length ? await Product.find({ _id: { $in: prIds } }).select('name template_id').lean() : [];
    const prMap = new Map(products.map(p => [p._id.toString(), p]));

    const tplIds = [...new Set(products.map(p => p.template_id?.toString()).filter(Boolean))];
    const tpls = tplIds.length ? await ProductTemplate.find({ _id: { $in: tplIds } }).select('name').lean() : [];
    const tplMap = new Map(tpls.map(t => [t._id.toString(), t.name]));

    return prices.map(p => {
        const sku = skuMap.get(p.sku_id?.toString());
        const pr = sku ? prMap.get(sku.product_id?.toString()) : null;
        const tplName = pr ? (tplMap.get(pr.template_id?.toString()) || null) : null;
        return {
            _id: p._id,
            sku_id: p.sku_id,
            sku_code: sku?.sku_code || '—',
            product_name: pr?.name || '—',
            template_name: tplName || '—',
            benchmark_price: extractPrice(p),
            base_price: p.base_price ?? null,
            price: p.price ?? null,
            updated_at: p.updated_at || p.created_at || null
        };
    }).filter(r => r.benchmark_price && r.benchmark_price > 0);
};

module.exports = {
    computeBenchmarkVariance,
    resolveLiveBenchmarkRate,
    listMasterBenchmarks
};
