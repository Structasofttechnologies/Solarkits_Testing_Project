const { SeoWebsite, SeoCountry, SeoPage } = require('../models');
const { ensureInitialSeoSetup } = require('../services/seoSeed.service');
const { importPagesFromSitemap } = require('../services/seoIntegrationSync.service');

exports.getWebsites = async (req, res) => {
  try {
    await ensureInitialSeoSetup();
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    const websites = await SeoWebsite.find(filter).sort({ isDefault: -1, createdAt: 1 }).lean();
    res.json({ status: 'success', data: websites });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.createWebsite = async (req, res) => {
  try {
    const payload = { ...req.body, createdBy: req.user?._id || null };
    const website = await SeoWebsite.create(payload);
    res.status(201).json({ status: 'success', data: website });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updateWebsite = async (req, res) => {
  try {
    const website = await SeoWebsite.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!website) return res.status(404).json({ status: 'error', message: 'Website not found' });
    res.json({ status: 'success', data: website });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.deleteWebsite = async (req, res) => {
  try {
    const website = await SeoWebsite.findByIdAndDelete(req.params.id);
    if (!website) return res.status(404).json({ status: 'error', message: 'Website not found' });
    res.json({ status: 'success', message: 'Website removed' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.importSitemap = async (req, res) => {
  try {
    const result = await importPagesFromSitemap(req.params.id, req.user?._id || null);
    res.json({ status: 'success', data: result });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

// ─── Countries ────────────────────────────────────────────────────────────────
exports.getCountries = async (req, res) => {
  try {
    await ensureInitialSeoSetup();
    const countries = await SeoCountry.find().sort({ name: 1 }).lean();
    res.json({ status: 'success', data: countries });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.createCountry = async (req, res) => {
  try {
    const country = await SeoCountry.create({ ...req.body, createdBy: req.user?._id || null });
    res.status(201).json({ status: 'success', data: country });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updateCountry = async (req, res) => {
  try {
    const country = await SeoCountry.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!country) return res.status(404).json({ status: 'error', message: 'Country not found' });
    res.json({ status: 'success', data: country });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

// ─── Pages ────────────────────────────────────────────────────────────────────
exports.getPages = async (req, res) => {
  try {
    const filter = {};
    if (req.query.websiteId && req.query.websiteId !== 'all') filter.websiteId = req.query.websiteId;
    if (req.query.countryCode && req.query.countryCode !== 'ALL') filter.countryCode = req.query.countryCode.toUpperCase();
    if (req.query.pageCategory && req.query.pageCategory !== 'all') filter.pageCategory = req.query.pageCategory;
    if (req.query.search) {
      const regex = new RegExp(req.query.search.trim(), 'i');
      filter.$or = [{ url: regex }, { path: regex }, { title: regex }, { primaryKeyword: regex }];
    }

    const pages = await SeoPage.find(filter)
      .populate('websiteId', 'name domain')
      .sort({ updatedAt: -1 })
      .limit(Number(req.query.limit) || 200)
      .lean();
    res.json({ status: 'success', data: pages });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.createPage = async (req, res) => {
  try {
    const payload = { ...req.body, createdBy: req.user?._id || null };
    if (!payload.path && payload.url) {
      try {
        payload.path = new URL(payload.url).pathname || '/';
      } catch {
        payload.path = payload.url.startsWith('/') ? payload.url : `/${payload.url}`;
      }
    }
    const page = await SeoPage.create(payload);
    res.status(201).json({ status: 'success', data: page });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updatePage = async (req, res) => {
  try {
    const page = await SeoPage.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!page) return res.status(404).json({ status: 'error', message: 'Page not found' });
    res.json({ status: 'success', data: page });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.deletePage = async (req, res) => {
  try {
    const page = await SeoPage.findByIdAndDelete(req.params.id);
    if (!page) return res.status(404).json({ status: 'error', message: 'Page not found' });
    res.json({ status: 'success', message: 'Page deleted' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};
