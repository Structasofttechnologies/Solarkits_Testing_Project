const blogService = require('../services/seoBlog.service');
const { computeBlogSeoAudit, slugifyTitle } = require('../utils/blogSanitizer.util');
const {
  renderBlogIndexHtml,
  renderBlogDetailHtml,
  renderBlogNotFoundHtml,
} = require('../utils/seoBlogRenderer.util');

exports.getAdminCategories = async (req, res) => {
  try {
    const categories = await blogService.listBlogCategories();
    res.json({ status: 'success', data: { categories } });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.createCategory = async (req, res) => {
  try {
    const result = await blogService.createBlogCategory(req.body, req.user?._id || null);
    res.status(result.alreadyExists ? 200 : 201).json({
      status: 'success',
      message: result.alreadyExists
        ? `Category "${result.category.name}" already exists.`
        : `Category "${result.category.name}" added successfully.`,
      data: result,
    });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updateCategory = async (req, res) => {
  try {
    const category = await blogService.updateBlogCategory(req.params.id, req.body);
    res.json({ status: 'success', message: `Category "${category.name}" updated.`, data: { category } });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.reorderCategories = async (req, res) => {
  try {
    const categories = await blogService.reorderBlogCategories(req.body?.orderedIds || []);
    res.json({ status: 'success', message: 'Category order updated.', data: { categories } });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.deleteCategory = async (req, res) => {
  try {
    const data = await blogService.deleteBlogCategory(req.params.id);
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.getAdminBlogs = async (req, res) => {
  try {
    const data = await blogService.listAdminBlogs(req.query);
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getAdminBlog = async (req, res) => {
  try {
    const data = await blogService.getAdminBlogById(req.params.id);
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(404).json({ status: 'error', message: err.message });
  }
};

exports.createBlog = async (req, res) => {
  try {
    const data = await blogService.createOrUpdateBlog(null, req.body, req.user?._id || null);
    res.status(201).json({ status: 'success', data });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.updateBlog = async (req, res) => {
  try {
    const data = await blogService.createOrUpdateBlog(req.params.id, req.body, req.user?._id || null);
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.deleteBlog = async (req, res) => {
  try {
    const data = await blogService.deleteBlog(req.params.id);
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(404).json({ status: 'error', message: err.message });
  }
};

exports.auditBlogDraft = async (req, res) => {
  try {
    const slug = slugifyTitle(req.body?.slug || req.body?.title || '');
    const audit = computeBlogSeoAudit({ ...req.body, slug });
    res.json({ status: 'success', data: { slug, audit } });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
};

exports.uploadBlogImage = async (req, res) => {
  try {
    const file = Array.isArray(req.files) ? req.files[0] : null;
    if (!file || !file.path) {
      return res.status(400).json({ status: 'error', message: 'Please attach an image file.' });
    }
    const baseUrl = (process.env.IPV4 || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const url = /^https?:\/\//i.test(file.path) ? file.path : `${baseUrl}${file.path}`;
    res.json({
      status: 'success',
      data: {
        url,
        filename: file.filename || file.originalname,
      },
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getPublicBlogs = async (req, res) => {
  try {
    const data = await blogService.listPublicBlogs(req.query);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getPublicBlogBySlug = async (req, res) => {
  try {
    const data = await blogService.getPublicBlogBySlug(req.params.slug);
    if (!data) return res.status(404).json({ status: 'error', message: 'Blog article not found' });
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ status: 'success', data });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.serveBlogIndexHtml = async (req, res) => {
  try {
    const category = req.query.category ? String(req.query.category) : '';
    const search = req.query.search ? String(req.query.search) : '';
    const page = Number(req.query.page || 1);
    const data = await blogService.listPublicBlogs({ category, search, page, limit: 12 });
    const html = renderBlogIndexHtml({
      ...data,
      activeCategory: category,
      search,
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.status(200).send(html);
  } catch (err) {
    res.status(500).send('Unable to render blog index.');
  }
};

exports.serveBlogDetailHtml = async (req, res) => {
  try {
    const data = await blogService.getPublicBlogBySlug(req.params.slug);
    if (!data) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(404).send(renderBlogNotFoundHtml());
    }
    const html = renderBlogDetailHtml(data);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.status(200).send(html);
  } catch (err) {
    res.status(500).send('Unable to render blog article.');
  }
};

exports.serveBlogSitemapXml = async (req, res) => {
  try {
    const xml = await blogService.generateBlogSitemapXml();
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.status(200).send(xml);
  } catch (err) {
    res.status(500).send('');
  }
};
