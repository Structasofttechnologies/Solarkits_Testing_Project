/**
 * Portal Role-Based Permission Guard
 * Enforces ROLE_PERMISSIONS matrix on Supplier / OEM Portal routes.
 * Supplier Admin (owner account or staff_role === 'supplier_admin') has full access.
 */
const ROLE_PERMISSIONS = {
    supplier_admin:   { dashboard: true, orders: 'manage', rates: 'manage', billing: 'manage', payments: 'manage', dispatch: 'manage', service: 'manage', staff: 'manage', approvals: true,  profit: false },
    accounts_manager: { dashboard: true, orders: 'view',   rates: 'view',   billing: 'manage', payments: 'manage', dispatch: 'view',   service: 'view',   staff: false,    approvals: false, profit: false },
    dispatch_manager: { dashboard: true, orders: 'manage', rates: 'none',   billing: 'view',   payments: 'none',   dispatch: 'manage', service: 'view',   staff: false,    approvals: false, profit: false },
    service_manager:  { dashboard: true, orders: 'view',   rates: 'none',   billing: 'none',   payments: 'none',   dispatch: 'view',   service: 'manage', staff: false,    approvals: false, profit: false },
    director:         { dashboard: true, orders: 'view',   rates: 'approve',billing: 'view',   payments: 'view',   dispatch: 'view',   service: 'view',   staff: 'view',   approvals: true,  profit: false }
};

const LEVEL_RANK = { none: 0, false: 0, view: 1, manage: 2, approve: 3, true: 3 };

const hasPortalPermission = (role, moduleKey, requiredLevel = 'view') => {
    const perms = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.supplier_admin;
    const actual = perms[moduleKey];
    const actualRank = LEVEL_RANK[String(actual)] ?? 0;
    const reqRank = LEVEL_RANK[String(requiredLevel)] ?? 1;
    // 'approve' also satisfies 'view' and 'manage' only where explicitly desired; keep director read-only for orders/billing
    if (requiredLevel === 'approve') return actual === 'approve' || actual === true || role === 'supplier_admin';
    return actualRank >= reqRank;
};

const requirePortalPermission = (moduleKey, requiredLevel = 'view') => (req, res, next) => {
    const role = req.supplier?.staff_role || 'supplier_admin';
    if (!hasPortalPermission(role, moduleKey, requiredLevel)) {
        return res.status(403).json({
            success: false,
            message: `Access denied for role "${role.replace(/_/g, ' ')}" on ${moduleKey} (${requiredLevel}).`
        });
    }
    return next();
};

module.exports = {
    ROLE_PERMISSIONS,
    hasPortalPermission,
    requirePortalPermission
};
