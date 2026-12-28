const express = require("express");
const router = express.Router();
const { getSnapshot, subscribe } = require("../../../utils/syncVersion.util");

router.get("/sync-version", (req, res) => {
  return res.status(200).json({ success: true, versions: getSnapshot() });
});

router.get("/sync-stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  res.write(`event: init\ndata: ${JSON.stringify({ versions: getSnapshot() })}\n\n`);

  const unsubscribe = subscribe((payload) => {
    try {
      res.write(`event: sync\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      // client disconnected
    }
  });

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      // client disconnected
    }
  }, 25000);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
  };

  req.on("close", cleanup);
  res.on("close", cleanup);
});

router.use("/auth", require("./v1.routes/auth.route"));
router.use("/geo", require("./v1.routes/geo.route"));
router.use("/shop", require("./v1.routes/shop.route"));
router.use("/reseller", require("./v1.routes/reseller.portal.route"));
router.use("/bde", require("./v1.routes/bde.portal.route"));
router.use("/estimator", require("./v1.routes/estimator.route"));
router.use("/estimates", require("./v1.routes/estimates.route"));
router.use("/website-leads", require("../../admin-panel/routes/website.epc.lead.route"));
router.use("/knowledge-center", require("./v1.routes/knowledge_center.route"));
router.use("/franchise-clusters", require("../../admin-panel/routes/franchisee.cluster.route"));
router.use("/epc/preferences", require("./v1.routes/epc_preferences.route"));
router.use("/epc-preferences", require("./v1.routes/epc_preferences.route"));
router.use("/telemetry", require("../../admin-panel/marketing/routes/webTelemetry.route"));

module.exports = router;
