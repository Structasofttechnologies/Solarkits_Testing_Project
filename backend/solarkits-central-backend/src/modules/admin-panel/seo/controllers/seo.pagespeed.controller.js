const { getLatestPageSpeed } = require('../services/seoPageSpeed.service');

exports.getPageSpeed = async (req, res) => {
    try {
        const { websiteId, strategy } = req.query;
        const data = await getLatestPageSpeed({ websiteId, strategy });
        res.json({ status: 'success', data });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
};