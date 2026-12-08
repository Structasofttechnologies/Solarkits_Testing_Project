const { decode_token } = require("../utils/jsonwebtoken");
const EpcAccount = require("../models/india_solarshop_db/epc_accounts.schema");

const verify_auth = async (req, res, next) => {
    try {
        let token = req.cookies?.epc_access_token || req.cookies?.access_token || req.cookies?.token || req.cookies?.epc_token;
        if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
            token = req.headers.authorization.split(' ')[1];
        }
        if (!token && req.headers['x-access-token']) {
            token = req.headers['x-access-token'];
        }

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        const decoded = decode_token(token);

        const accountId = decoded?.account_id || decoded?.id;
        if (accountId) {
            const acc = await EpcAccount.findById(accountId).select('is_archived deleted_at is_active').lean();
            if (!acc || acc.deleted_at || acc.is_archived || acc.is_active === false) {
                return res.status(403).json({
                    success: false,
                    message: acc?.is_archived ? "Account has been archived" : "Account is inactive or removed"
                });
            }
        }

        req.user = decoded;

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid token"
        });
    }
};

const optional_auth = (req, res, next) => {
    try {
        let token = req.cookies?.epc_access_token || req.cookies?.access_token || req.cookies?.token || req.cookies?.epc_token;
        if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
            token = req.headers.authorization.split(' ')[1];
        }
        if (!token && req.headers['x-access-token']) {
            token = req.headers['x-access-token'];
        }
        if (token) {
            req.user = decode_token(token);
        }
        next();
    } catch (error) {
        next();
    }
};

module.exports = { verify_auth, optional_auth };