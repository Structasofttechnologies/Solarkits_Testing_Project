const NodeCache = require('node-cache');
const { CmsUser, CmsPanel, DepartmentPanel, RolePanel } = require('../models/user_db');
const jwt = require('../utils/jsonwebtoken');

// Short-lived in-memory cache for static panel/RBAC link metadata (30s TTL)
const _authMetaCache = new Map();
const AUTH_META_TTL_MS = 30 * 1000;
const getCachedMeta = async (key, loader) => {
  const hit = _authMetaCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const value = await loader();
  _authMetaCache.set(key, { value, expiresAt: Date.now() + AUTH_META_TTL_MS });
  return value;
};

const check_auth = async (req, res, next) => {
  try {
    let authHeader = req.headers["authorization"];
    if (!authHeader && req.query.token) {
      authHeader = `Bearer ${req.query.token}`;
    }
    if (!authHeader) {
      return res.status(401).json({ status: "error", message: "Authorization header missing", auth: false });
    }
// Short-lived auth context cache + in-flight deduplication so burst dashboard
// requests do not repeat 4-6 identical DB queries per request.
const authContextCache = new NodeCache({ stdTTL: 20, checkperiod: 30, useClones: false });
const panelMetaCache = new NodeCache({ stdTTL: 120, checkperiod: 60, useClones: false });
const inFlightAuth = new Map();

const getActiveAdminPanel = async () => {
  const cacheKey = 'panel:/admin-panel';
  let panel = panelMetaCache.get(cacheKey);
  if (panel === undefined) {
    panel = await CmsPanel.findOne({ url_prefix: '/admin-panel', is_deleted: false, is_active: true }).lean();
    if (panel) panelMetaCache.set(cacheKey, panel);
  }
  return panel;
};

const resolveAuthContext = async (userId, tokenVersion) => {
  const cacheKey = `${userId}:${tokenVersion}`;
  const cached = authContextCache.get(cacheKey);
  if (cached) return cached;

  if (inFlightAuth.has(cacheKey)) {
    return inFlightAuth.get(cacheKey);
  }

  const promise = (async () => {
    const [user, panel] = await Promise.all([
      CmsUser.findById(userId)
        .populate({
          path: 'role_id',
          populate: { path: 'department_id' },
        })
        .lean(),
      getActiveAdminPanel(),
    ]);

    if (!user) {
      return { errorStatus: 401, body: { status: "error", message: "User not found", auth: false } };
    }

    // 1. Validate token_version
    if (user.token_version !== tokenVersion) {
      return { errorStatus: 401, body: { status: "error", message: "Session expired or password changed. Please log in again.", auth: false } };
    }

    // 2. Validate user active, not archived, and not deleted
    if (!user.is_active || user.is_deleted || user.is_archived) {
      return {
        errorStatus: 403,
        body: { status: "error", message: user.is_archived ? "User account has been archived." : "User account is inactive or deleted.", auth: false },
      };
    }

    const role = user.role_id;
    if (!role) {
      return { errorStatus: 403, body: { status: "error", message: "User role not assigned. Access forbidden.", auth: false } };
    }

    // 3. Validate role active and not deleted
    if (!role.is_active || role.is_deleted) {
      return { errorStatus: 403, body: { status: "error", message: "User role is inactive or deleted.", auth: false } };
    }

    const department = role.department_id;
    if (!department) {
      return { errorStatus: 403, body: { status: "error", message: "User department not assigned. Access forbidden.", auth: false } };
    }

    // 4. Validate department active and not deleted
    if (!department.is_active || department.is_deleted) {
      return { errorStatus: 403, body: { status: "error", message: "User department is inactive or deleted.", auth: false } };
    }

    const isSuperAdmin = role.name === 'Super Admin' || department.level === 'global';

    // 5. Validate requested panel exists (cached 30s)
    const requestedPanelPrefix = '/admin-panel';
    const panel = await getCachedMeta(`panel:${requestedPanelPrefix}`, () =>
      CmsPanel.findOne({ url_prefix: requestedPanelPrefix, is_deleted: false, is_active: true }).lean()
    );
    // 5. Validate requested panel exist
    if (!panel) {
      return { errorStatus: 404, body: { status: "error", message: "Requested panel not found or inactive.", auth: false } };
    }

    if (!isSuperAdmin) {

      // 6 & 7. Validate panel assigned to department & role in parallel (cached 30s)
      const [deptPanelLink, rolePanelLink] = await Promise.all([
        getCachedMeta(`dp:${department._id}:${panel._id}`, () =>
          DepartmentPanel.findOne({ department_id: department._id, panel_id: panel._id }).lean()
        ),
        getCachedMeta(`rp:${role._id}:${panel._id}`, () =>
          RolePanel.findOne({ role_id: role._id, panel_id: panel._id }).lean()
        )

      // 6 & 7. Validate panel assigned to department and role in parallel
      const [deptPanelLink, rolePanelLink] = await Promise.all([
        DepartmentPanel.findOne({ department_id: department._id, panel_id: panel._id }).lean(),
        RolePanel.findOne({ role_id: role._id, panel_id: panel._id }).lean(),

      ]);
      if (!deptPanelLink) {
        return { errorStatus: 403, body: { status: "error", message: "Department does not have access to this panel.", auth: false } };
      }
      if (!rolePanelLink) {
        return { errorStatus: 403, body: { status: "error", message: "Role does not have access to this panel.", auth: false } };
      }
    }

    const result = {
      userContext: {
        id: user._id,
        role_id: role._id,
        department_id: department._id,
        is_super_admin: isSuperAdmin,
        country: user.country,
        panel_id: panel._id,
      },
    };
    authContextCache.set(cacheKey, result);
    return result;
  })();

  inFlightAuth.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightAuth.delete(cacheKey);
  }
};

const check_auth = async (req, res, next) => {
  try {
    let authHeader = req.headers["authorization"];
    if (!authHeader && req.query.token) {
      authHeader = `Bearer ${req.query.token}`;
    }
    if (!authHeader) {
      return res.status(401).json({ status: "error", message: "Authorization header missing", auth: false });
    }

    const token = authHeader.split(' ')[1] || authHeader;
    const decoded = jwt.decode_token(token);
    if (!decoded || !decoded.user || !decoded.user.id || decoded.user.token_version === undefined || decoded.user.token_type !== 'access') {
      return res.status(401).json({ status: "error", message: "Invalid, expired, or malformed token", auth: false });
    }

    const resolved = await resolveAuthContext(decoded.user.id, decoded.user.token_version);
    if (resolved.errorStatus) {
      return res.status(resolved.errorStatus).json(resolved.body);
    }

    req.user = resolved.userContext;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ status: "error", message: "Session has expired. Please log in again.", auth: false, error: "token_expired" });
    }

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ status: "error", message: "Invalid token. Please log in again.", auth: false, error: "invalid_token" });
    }

    res.status(401).json({ status: "error", message: "Unauthorized", auth: false, error: error.message });
  }
};

module.exports = check_auth;
