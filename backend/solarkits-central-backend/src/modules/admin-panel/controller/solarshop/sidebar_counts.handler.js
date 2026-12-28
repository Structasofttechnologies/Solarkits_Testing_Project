'use strict';

const mongoose = require('mongoose');
const {
  EpcSignupRequest,
  ComboKit: IndiaComboKit,
  CompanyMargin: IndiaCompanyMargin,
  FpoOrder,
  PoRefundRequest,
  EpcOrder,
  DeliveryOrder,
  Reseller,
  ResellerPayoutRequest,
  EpcQuote,
  EpcPoQuoteRequest,
  ProjectBomItem,
  BulkKitSetting,
  ComboKitVariant,
  PincodeDeliveryCost,
  BestSellerKit,
  OfferMaster,
  DeliveryVehicleFleet,
  DeliveryVehicleMaster,
  DeliveryServiceProvider,
  ComboKitWeightMaster,
  KitDeliveryCostRule,
  DeliveryRouteSetting,
  FranchiseLead,
  WebsiteEpcLead,
  SignupLead,
  GovtTenderKit,
  EpcAccount,
  BDEProfile,
  BDELead,
  EPCLead,
  EpcType,
  ArchiveRequest,
} = require('../../models/india_solarshop_db');
const { CompanyMargin: CoreCompanyMargin, Brand: CoreBrand } = require('../../models/core_db');
const { CmsUser } = require('../../models/user_db');
const LeadMaster = require('../../lead-marketing/models/LeadMaster.schema');
const WarehouseKitActivation = require('../../../solarshop-india/models/india_core_db/warehouse_kit_activations.schema');
const EpcCompanyGst = require('../../../solarshop-india/models/india_core_db/epc_company_gst.schema');
const EpcWarehouse = require('../../../solarshop-india/models/india_solarshop_db/epc_warehouses.schema');
const { PurchaseIndent } = require('../../../account-panel/models/company_warehouse_db');

/**
 * GET /admin-api/solarshop/sidebar-counts
 * Returns real-time pending work / movement counts for all 16 Solar Shop connected sidebar modules
 * and granular breakdown counts for all submenu pages.
 */
const get_sidebar_counts = async (req, res) => {
  try {
    const isIndia = (req.query.country || 'india').toLowerCase() === 'india';
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    // 1. Approve New EPC / GST Verifications / Website EPC Leads (separate counts + today's new counts)
    const [
      pendingEpcSignupsCount,
      newEpcSignupsCount,
      pendingWebsiteEpcLeadsCount,
      newWebsiteEpcLeadsCount,
      pendingSignupLeadsCount,
      newSignupLeadsCount,
      pendingGstAccounts,
      pendingCompanyGsts,
      pendingWarehouseGsts,
    ] = await Promise.all([
      EpcSignupRequest.countDocuments({ deleted_at: null, status: 'pending' }).catch(() => 0),
      EpcSignupRequest.countDocuments({ deleted_at: null, status: 'pending', created_at: { $gte: todayStart } }).catch(() => 0),
      WebsiteEpcLead.countDocuments({
        deleted_at: null,
        source_panel: { $ne: 'epc_marketing' },
        lead_source: { $ne: 'audience_dynamic_import' },
        lead_id: { $not: /^IMP-/i },
        status: { $nin: ['onboarded', 'converted'] },
        lead_status: { $nin: ['Onboarded', 'Converted', 'Assigned to Franchisee'] },
      }).catch(() => 0),
      WebsiteEpcLead.countDocuments({
        deleted_at: null,
        source_panel: { $ne: 'epc_marketing' },
        lead_source: { $ne: 'audience_dynamic_import' },
        lead_id: { $not: /^IMP-/i },
        status: { $nin: ['onboarded', 'converted'] },
        lead_status: { $nin: ['Onboarded', 'Converted', 'Assigned to Franchisee'] },
        created_at: { $gte: todayStart },
      }).catch(() => 0),
      SignupLead.countDocuments({
        deleted_at: null,
        is_converted: false,
        signup_status: { $in: ['otp_sent', 'otp_verified'] },
      }).catch(() => 0),
      SignupLead.countDocuments({
        deleted_at: null,
        is_converted: false,
        signup_status: { $in: ['otp_sent', 'otp_verified'] },
        $or: [{ otp_sent_at: { $gte: todayStart } }, { created_at: { $gte: todayStart } }],
      }).catch(() => 0),
      EpcAccount.find({
        deleted_at: null,
        gst_verification_status: 'pending_admin',
        gstin: { $nin: [null, ''] },
      }).select('_id company_id gstin updated_at created_at').lean().catch(() => []),
      EpcCompanyGst.find({
        deleted_at: null,
        verification_status: 'pending_admin',
      }).select('_id company_id gst_number requested_by_account_id created_at').lean().catch(() => []),
      EpcWarehouse.find({
        deleted_at: null,
        gst_verification_status: 'pending',
        gstin: { $nin: [null, ''] },
      }).select('_id gstin account_id created_at').lean().catch(() => []),
    ]);

    // Deduplicate pending GST verifications (same logic as get_pending_gst_verifications)
    const seenCompanyGstKeys = new Set();
    const seenAccountGstKeys = new Set();
    const seenGstNumbers = new Set();
    let pendingGstCount = 0;
    let newGstCount = 0;
    for (const g of pendingCompanyGsts) {
      const cleanGst = String(g.gst_number || '').trim().toUpperCase();
      if (!cleanGst) continue;
      const compKey = `${g.company_id || ''}:${cleanGst}`;
      if (seenCompanyGstKeys.has(compKey)) continue;
      seenCompanyGstKeys.add(compKey);
      if (g.requested_by_account_id) seenAccountGstKeys.add(`${g.requested_by_account_id}:${cleanGst}`);
      seenGstNumbers.add(cleanGst);
      pendingGstCount += 1;
      if (g.created_at && new Date(g.created_at) >= todayStart) newGstCount += 1;
    }
    for (const acc of pendingGstAccounts) {
      const cleanGst = String(acc.gstin || '').trim().toUpperCase();
      if (!cleanGst) continue;
      const compKey = acc.company_id ? `${acc.company_id}:${cleanGst}` : '';
      const accKey = `${acc._id}:${cleanGst}`;
      if ((compKey && seenCompanyGstKeys.has(compKey)) || seenAccountGstKeys.has(accKey) || seenGstNumbers.has(cleanGst)) continue;
      seenAccountGstKeys.add(accKey);
      if (compKey) seenCompanyGstKeys.add(compKey);
      seenGstNumbers.add(cleanGst);
      pendingGstCount += 1;
      const dt = acc.updated_at || acc.created_at;
      if (dt && new Date(dt) >= todayStart) newGstCount += 1;
    }
    for (const wh of pendingWarehouseGsts) {
      const cleanGst = String(wh.gstin || '').trim().toUpperCase();
      const key = `wh:${wh._id}:${cleanGst}`;
      if (!seenAccountGstKeys.has(key)) {
        seenAccountGstKeys.add(key);
        pendingGstCount += 1;
        if (wh.created_at && new Date(wh.created_at) >= todayStart) newGstCount += 1;
      }
    }

    const epcApprovalPromise = Promise.resolve(pendingEpcSignupsCount + pendingGstCount + pendingWebsiteEpcLeadsCount);

    // 2. Solar Kit Configurations (total active configured combo kits)
    const kitConfigsPromise = IndiaComboKit.countDocuments({
      is_active: true,
      deleted_at: null,
      is_custom: false,
    }).catch(() => 0);

    // 3. Franchisee PO Orders (active/pending only — excludes COMPLETED, DELIVERED, CANCELLED, REJECTED, REFUNDED) + pending refund requests
    const poOrdersPromise = Promise.all([
      FpoOrder.find({
        status: { $nin: ['COMPLETED', 'DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED'] },
        is_loose: { $ne: true },
      }).select('created_at').lean().catch(() => []),
      PoRefundRequest.find({ status: 'pending' }).select('created_at').lean().catch(() => []),
    ]).then(([orders, refunds]) => {
      const timestamps = [
        ...orders.map(o => o.created_at).filter(Boolean),
        ...refunds.map(r => r.created_at).filter(Boolean),
      ];
      return {
        count: orders.length + refunds.length,
        timestamps,
        ordersCount: orders.length,
        refundsCount: refunds.length,
      };
    }).catch(() => ({ count: 0, timestamps: [], ordersCount: 0, refundsCount: 0 }));

    // 4. Loose Orders (active/pending FpoOrder is_loose=true + active/pending Direct EpcOrder — excludes completed/delivered/cancelled/rejected)
    const looseOrdersPromise = Promise.all([
      FpoOrder.find({
        is_loose: true,
        status: { $nin: ['COMPLETED', 'DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED'] },
      }).select('created_at').lean().catch(() => []),
      EpcOrder.find({
        order_status: { $nin: ['delivered', 'completed', 'cancelled', 'rejected'] },
      }).select('created_at').lean().catch(() => []),
    ]).then(([fpoLoose, epcLoose]) => {
      const timestamps = [
        ...fpoLoose.map(o => o.created_at).filter(Boolean),
        ...epcLoose.map(o => o.created_at).filter(Boolean),
      ];
      return {
        count: fpoLoose.length + epcLoose.length,
        timestamps,
        fpoCount: fpoLoose.length,
        epcCount: epcLoose.length,
      };
    }).catch(() => ({ count: 0, timestamps: [], fpoCount: 0, epcCount: 0 }));

    // 5. EPC Orders pending payment verification or approval
    const epcOrdersPromise = EpcOrder.countDocuments({
      $or: [
        { order_status: 'pending' },
        { payment_status: { $in: ['pending_verification', 'pending', 'partial'] } },
      ],
    }).catch(() => 0);

    // 6. Order & Stage Approvals (8-stage gatekeeper queue)
    const stageApprovalsPromise = Promise.all([
      // Pending orders awaiting order stage approval
      EpcOrder.countDocuments({
        $or: [
          { order_status: 'pending' },
          { payment_status: 'pending_verification' },
        ],
      }).catch(() => 0),
      FpoOrder.countDocuments({ status: { $in: ['PENDING_APPROVAL', 'SUBMITTED'] } }).catch(() => 0),
      // Pending POs awaiting approval
      PurchaseIndent.countDocuments({ 'po_approval.status': 'pending' }).catch(() => 0),
      // Pending 1st Payment
      PurchaseIndent.countDocuments({
        $or: [
          { 'payment.advance_approval.status': 'pending' },
          { 'payment.payment_status': 'Advance Requested' },
        ],
      }).catch(() => 0),
      // Pending 2nd Payment
      PurchaseIndent.countDocuments({
        $or: [
          { 'payment.balance_approval.status': 'pending' },
          { 'payment.payment_status': 'Balance Requested' },
        ],
      }).catch(() => 0),
      // Pending delivery variance approvals
      DeliveryOrder.countDocuments({ approval_status: 'pending' }).catch(() => 0),
    ]).then(([epcOrders, fpoOrders, pos, adv, bal, deliv]) => epcOrders + fpoOrders + pos + adv + bal + deliv).catch(() => 0);

    // 7. Delivery Management (Approval queue + Active dispatches)
    const deliveryMgmtPromise = DeliveryOrder.countDocuments({
      $or: [
        { approval_status: 'pending' },
        { current_stage: { $in: ['vehicle_assigned', 'ready_for_dispatch'] } },
      ],
    }).catch(() => 0);

    // 8 & 9. Pipeline Margin & Warehouse Activation checks
    const pipelinePromise = (async () => {
      try {
        const kitQuery = { is_active: true, deleted_at: null, is_custom: false };
        const kits = await IndiaComboKit.find(kitQuery).select('_id').lean();
        if (!kits || kits.length === 0) {
          return { marginCount: 0, activationCount: 0 };
        }
        const kitIds = kits.map(k => k._id);

        const MarginModel = isIndia ? IndiaCompanyMargin : CoreCompanyMargin;
        const [margins, activations] = await Promise.all([
          MarginModel.find({
            combo_kit_id: { $in: kitIds },
            deleted_at: null,
            $or: [
              { standard_margin: { $gt: 0 } },
              { showcase_margin: { $gt: 0 } },
              { is_active: true },
            ],
          }).select('combo_kit_id').lean(),
          WarehouseKitActivation.find({
            combo_kit_id: { $in: kitIds },
            is_combokit_active: true,
            deleted_at: null,
          }).select('combo_kit_id').lean(),
        ]);

        const marginSet = new Set(margins.map(m => m.combo_kit_id?.toString()).filter(Boolean));
        const activationSet = new Set(activations.map(a => a.combo_kit_id?.toString()).filter(Boolean));

        const marginCount = kits.filter(k => !marginSet.has(k._id.toString())).length;
        const activationCount = kits.filter(k => !activationSet.has(k._id.toString())).length;

        return { marginCount, activationCount };
      } catch (err) {
        console.warn('Pipeline calculation failed in sidebar counts:', err.message);
        return { marginCount: 0, activationCount: 0 };
      }
    })();

    // 10. Service Tickets (Open / In-Progress Tickets)
    const serviceTicketsPromise = (async () => {
      try {
        const ServiceTicket = mongoose.models.solarkits_service_tickets;
        if (!ServiceTicket) return 0;
        return await ServiceTicket.countDocuments({
          status: { $in: ['open', 'in_progress', 'pending_customer', 'escalated'] },
        });
      } catch {
        return 0;
      }
    })();

    // 11. Franchisee Management (Pending store onboardings + pending wallet payout requests)
    const franchiseeMgmtPromise = Promise.all([
      Reseller.countDocuments({
        status: { $in: ['pending', 'under_review', 'kyc_submitted'] },
        is_archived: { $ne: true },
        deleted_at: null,
      }).catch(() => 0),
      ResellerPayoutRequest.countDocuments({ status: 'pending' }).catch(() => 0),
    ]).then(([resellers, payouts]) => resellers + payouts).catch(() => 0);

    // 12. EPC Quote Management (Pending custom quote requests + active/pending Bulk PO Quote Requests)
    const quoteMgmtPromise = Promise.all([
      EpcQuote.countDocuments({
        status: { $in: ['submitted', 'pending', 'under_review'] },
      }).catch(() => 0),
      EpcPoQuoteRequest.find({
        deleted_at: null,
        status: { $nin: ['PO_INITIATED', 'REJECTED', 'EXPIRED', 'CANCELLED'] },
      }).select('created_at source_channel').lean().catch(() => []),
    ]).then(([customQuotesCount, activePoQuotes]) => ({
      customQuotesCount,
      poQuotesCount: activePoQuotes.length,
      poQuoteTimestamps: activePoQuotes.map(q => q.created_at).filter(Boolean),
      totalCount: customQuotesCount + activePoQuotes.length,
    })).catch(() => ({ customQuotesCount: 0, poQuotesCount: 0, poQuoteTimestamps: [], totalCount: 0 }));

    // 13. Know My Margin (Project BOM Items active)
    const knowMyMarginPromise = ProjectBomItem.countDocuments({
      is_active: true,
    }).catch(() => 0);

    // 14. Payment Configuration (Offline approvals queue)
    const paymentConfigPromise = EpcOrder.countDocuments({
      $or: [
        { 'offline_payment.status': 'pending' },
        { payment_mode: 'offline', payment_status: 'pending_verification' },
      ],
    }).catch(() => 0);

    // ── Sub-menu Specific Breakdown Promises ──────────────────────────
    // Solar Kit Configurations sub-pages
    const customKitsPromise = IndiaComboKit.countDocuments({ is_active: true, deleted_at: null, is_custom: true }).catch(() => 0);
    const bulkKitsPromise = BulkKitSetting.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const kitVariantsPromise = ComboKitVariant.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const pincodeCostsPromise = PincodeDeliveryCost.countDocuments({ is_active: true }).catch(() => 0);
    const bestSellersPromise = BestSellerKit.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const govtTenderKitsPromise = GovtTenderKit.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const missingDatasheetsPromise = IndiaComboKit.countDocuments({
      is_active: true,
      deleted_at: null,
      is_custom: false,
      $or: [{ datasheet_url: { $in: [null, ''] } }, { datasheet_url: { $exists: false } }],
    }).catch(() => 0);

    // Delivery Management sub-pages
    const deliveryApprovalQueuePromise = DeliveryOrder.countDocuments({ approval_status: 'pending' }).catch(() => 0);
    const liveFleetPromise = DeliveryVehicleFleet.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const transportVendorsPromise = DeliveryServiceProvider.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const vehicleMasterPromise = DeliveryVehicleMaster.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);
    const kitWeightsPromise = ComboKitWeightMaster.countDocuments({ is_active: true }).catch(() => 0);
    const deliveryCostRulesPromise = KitDeliveryCostRule.countDocuments({ is_active: true }).catch(() => 0);
    const deliveryRoutesPromise = DeliveryRouteSetting.countDocuments({ is_active: true }).catch(() => 0);
    const deliveryDispatchesPromise = DeliveryOrder.countDocuments({ current_stage: { $in: ['vehicle_assigned', 'ready_for_dispatch'] } }).catch(() => 0);

    // Margin & Commission sub-pages
    const offersPromise = OfferMaster.countDocuments({ is_active: true, deleted_at: null }).catch(() => 0);

    // Franchisee Management sub-pages
    const storeOnboardingPromise = Reseller.countDocuments({ status: { $in: ['pending', 'under_review', 'kyc_submitted'] }, deleted_at: null, is_archived: { $ne: true } }).catch(() => 0);
    const franchiseLeadsPromise = FranchiseLead.countDocuments({ status: { $in: ['NEW', 'GST_VERIFIED', 'CONTACTED', 'IN_REVIEW'] }, deleted_at: null }).catch(() => 0);
    const franchiseeOrdersPromise = FpoOrder.countDocuments({ status: { $in: ['PENDING_APPROVAL', 'SUBMITTED', 'CONFIRMED'] } }).catch(() => 0);
    const newFranchiseeOrdersPromise = FpoOrder.countDocuments({ status: { $in: ['PENDING_APPROVAL', 'SUBMITTED', 'CONFIRMED'] }, created_at: { $gte: todayStart } }).catch(() => 0);
    const franchiseePayoutsPromise = ResellerPayoutRequest.countDocuments({ status: { $in: ['pending', 'processing'] } }).catch(() => 0);
    const activeStoresPromise = Reseller.countDocuments({ status: 'active', deleted_at: null, is_archived: { $ne: true } }).catch(() => 0);

    // Order Management Settings sub-pages
    const overdueOrdersPromise = FpoOrder.countDocuments({
      is_overdue: true,
      status: { $nin: ['DELIVERED', 'CANCELLED'] },
    }).catch(() => 0);

    // Execute all queries in parallel with ultra-low latency
    const [
      epcApprovals,
      kitConfigs,
      poOrders,
      looseOrders,
      epcOrders,
      stageApprovals,
      deliveryMgmt,
      pipeline,
      serviceTickets,
      franchiseeMgmt,
      quoteMgmt,
      knowMyMargin,
      paymentConfig,
      // Sub-menu results
      customKitsCount,
      bulkKitsCount,
      kitVariantsCount,
      pincodeCostsCount,
      bestSellersCount,
      govtTenderKitsCount,
      missingDatasheetsCount,
      deliveryApprovalQueueCount,
      liveFleetCount,
      transportVendorsCount,
      vehicleMasterCount,
      kitWeightsCount,
      deliveryCostRulesCount,
      deliveryRoutesCount,
      deliveryDispatchesCount,
      offersCount,
      storeOnboardingCount,
      franchiseLeadsCount,
      franchiseeOrdersCount,
      newFranchiseeOrdersCount,
      franchiseePayoutsCount,
      activeStoresCount,
      overdueOrdersCount,
    ] = await Promise.all([
      epcApprovalPromise,
      kitConfigsPromise,
      poOrdersPromise,
      looseOrdersPromise,
      epcOrdersPromise,
      stageApprovalsPromise,
      deliveryMgmtPromise,
      pipelinePromise,
      serviceTicketsPromise,
      franchiseeMgmtPromise,
      quoteMgmtPromise,
      knowMyMarginPromise,
      paymentConfigPromise,
      // Sub-menu promises
      customKitsPromise,
      bulkKitsPromise,
      kitVariantsPromise,
      pincodeCostsPromise,
      bestSellersPromise,
      govtTenderKitsPromise,
      missingDatasheetsPromise,
      deliveryApprovalQueuePromise,
      liveFleetPromise,
      transportVendorsPromise,
      vehicleMasterPromise,
      kitWeightsPromise,
      deliveryCostRulesPromise,
      deliveryRoutesPromise,
      deliveryDispatchesPromise,
      offersPromise,
      storeOnboardingPromise,
      franchiseLeadsPromise,
      franchiseeOrdersPromise,
      newFranchiseeOrdersPromise,
      franchiseePayoutsPromise,
      activeStoresPromise,
      overdueOrdersPromise,
    ]);

    // Sub-menu breakdown counts mapped by last segment, unique_id, and badgeKey
    const sub_counts = {
      // ── Approve New EPC (Self-Registered vs GST Verifications vs Website Leads) ───
      "approve-new-epc": { count: pendingEpcSignupsCount, new_count: newEpcSignupsCount, is_urgent: newEpcSignupsCount > 0, tooltip: `${pendingEpcSignupsCount} Self-Registered EPC(s) pending approval${newEpcSignupsCount > 0 ? ` (${newEpcSignupsCount} new today)` : ''}` },
      "self-registered-epcs": { count: pendingEpcSignupsCount, new_count: newEpcSignupsCount, is_urgent: newEpcSignupsCount > 0, tooltip: `${pendingEpcSignupsCount} Self-Registered EPC(s) pending approval${newEpcSignupsCount > 0 ? ` (${newEpcSignupsCount} new today)` : ''}` },
      "gst-verifications": { count: pendingGstCount, new_count: newGstCount, is_urgent: pendingGstCount > 0, tooltip: `${pendingGstCount} GST verification(s) pending admin review${newGstCount > 0 ? ` (${newGstCount} new today)` : ''}` },
      "website-epc-leads": { count: pendingWebsiteEpcLeadsCount, new_count: newWebsiteEpcLeadsCount, is_urgent: newWebsiteEpcLeadsCount > 0, tooltip: `${pendingWebsiteEpcLeadsCount} Website EPC Lead(s) pending onboarding${newWebsiteEpcLeadsCount > 0 ? ` (${newWebsiteEpcLeadsCount} new today)` : ''}` },
      "signup-leads": { count: pendingSignupLeadsCount, new_count: newSignupLeadsCount, is_urgent: newSignupLeadsCount > 0, tooltip: `${pendingSignupLeadsCount} incomplete Sign Up Lead(s)${newSignupLeadsCount > 0 ? ` (${newSignupLeadsCount} new today)` : ''}` },
      // ── Solar Kit Configurations ─────────────────────────────
      "combo-kits": { count: kitConfigs, is_urgent: false, tooltip: `${kitConfigs} standard combo kit(s) configured` },
      "ADM_COMBO_KITS": { count: kitConfigs, is_urgent: false, tooltip: `${kitConfigs} standard combo kit(s) configured` },
      "customize-kits": { count: customKitsCount, is_urgent: false, tooltip: `${customKitsCount} custom kit(s) configured` },
      "ADM_CUSTOMIZE_KITS": { count: customKitsCount, is_urgent: false, tooltip: `${customKitsCount} custom kit(s) configured` },
      "bulk-combo-kits": { count: bulkKitsCount, is_urgent: false, tooltip: `${bulkKitsCount} bulk combo kit rule(s)` },
      "ADM_BULK_COMBO": { count: bulkKitsCount, is_urgent: false, tooltip: `${bulkKitsCount} bulk combo kit rule(s)` },
      "combo-kit-variants": { count: kitVariantsCount, is_urgent: false, tooltip: `${kitVariantsCount} combo kit variant(s)` },
      "ADM_COMBO_KIT_VARIANTS": { count: kitVariantsCount, is_urgent: false, tooltip: `${kitVariantsCount} combo kit variant(s)` },
      "pincode-delivery-costs": { count: pincodeCostsCount, is_urgent: false, tooltip: `${pincodeCostsCount} pincode delivery rate(s)` },
      "ADM_PINCODE_COSTS": { count: pincodeCostsCount, is_urgent: false, tooltip: `${pincodeCostsCount} pincode delivery rate(s)` },
      "best-seller": { count: bestSellersCount, is_urgent: false, tooltip: `${bestSellersCount} best seller kit(s)` },
      "ADM_BEST_SELLER": { count: bestSellersCount, is_urgent: false, tooltip: `${bestSellersCount} best seller kit(s)` },
      "govt-tender-kits": { count: govtTenderKitsCount, is_urgent: false, tooltip: `${govtTenderKitsCount} active govt tender kit(s)` },
      "ADM_GOVT_TENDER_KITS": { count: govtTenderKitsCount, is_urgent: false, tooltip: `${govtTenderKitsCount} active govt tender kit(s)` },
      "product-datasheets": { count: missingDatasheetsCount, is_urgent: missingDatasheetsCount > 0, tooltip: `${missingDatasheetsCount} kit(s) missing datasheet` },
      "ADM_PRODUCT_DATASHEETS": { count: missingDatasheetsCount, is_urgent: missingDatasheetsCount > 0, tooltip: `${missingDatasheetsCount} kit(s) missing datasheet` },

      // ── Delivery Management ──────────────────────────────────
      "approval-queue": { count: deliveryApprovalQueueCount, is_urgent: deliveryApprovalQueueCount > 0, tooltip: `${deliveryApprovalQueueCount} order(s) awaiting delivery approval` },
      "fleet": { count: liveFleetCount, is_urgent: false, tooltip: `${liveFleetCount} vehicle(s) in active fleet` },
      "providers": { count: transportVendorsCount, is_urgent: false, tooltip: `${transportVendorsCount} transport vendor(s)` },
      "vehicle-master": { count: vehicleMasterCount, is_urgent: false, tooltip: `${vehicleMasterCount} vehicle model(s) in catalog` },
      "kit-weights": { count: kitWeightsCount, is_urgent: false, tooltip: `${kitWeightsCount} kit weight rule(s)` },
      "cost-settings": { count: deliveryCostRulesCount, is_urgent: false, tooltip: `${deliveryCostRulesCount} delivery cost benchmark(s)` },
      "routes": { count: deliveryRoutesCount, is_urgent: false, tooltip: `${deliveryRoutesCount} active delivery route(s)` },
      "delivery-dashboard": { count: deliveryDispatchesCount, is_urgent: false, tooltip: `${deliveryDispatchesCount} active dispatch movement(s)` },

      // ── Margin & Commission ──────────────────────────────────
      "company-margin": { count: pipeline.marginCount, is_urgent: pipeline.marginCount > 0, tooltip: `${pipeline.marginCount} kit(s) pending company margin` },
      "offers": { count: offersCount, is_urgent: false, tooltip: `${offersCount} active promotional offer(s)` },
      "offers-management": { count: offersCount, is_urgent: false, tooltip: `${offersCount} active promotional offer(s)` },

      // ── Order Management Settings ────────────────────────────
      "overdue-settings": { count: overdueOrdersCount, is_urgent: overdueOrdersCount > 0, tooltip: `${overdueOrdersCount} overdue order(s) requiring action` },

      // ── Franchisee Management ────────────────────────────────
      "onboarding": { count: storeOnboardingCount, is_urgent: storeOnboardingCount > 0, tooltip: `${storeOnboardingCount} store onboarding request(s) awaiting review` },
      "leads": { count: franchiseLeadsCount, is_urgent: false, tooltip: `${franchiseLeadsCount} franchise lead(s) in review` },
      "orders": { count: franchiseeOrdersCount, new_count: newFranchiseeOrdersCount, is_urgent: newFranchiseeOrdersCount > 0, tooltip: `${franchiseeOrdersCount} franchise order(s) in pipeline` },
      "wallet": { count: franchiseePayoutsCount, is_urgent: franchiseePayoutsCount > 0, tooltip: `${franchiseePayoutsCount} payout request(s) awaiting review` },
      "resellers": { count: activeStoresCount, is_urgent: false, tooltip: `${activeStoresCount} active franchise store(s)` },

      // ── PO Orders & Loose Orders (Active/Pending + Unseen Timestamps) ──
      "04": {
        count: poOrders.count,
        recent_timestamps: poOrders.timestamps,
        use_grey: true,
        tooltip: `${poOrders.count} active/pending PO Order(s)`,
      },
      "po-orders": {
        count: poOrders.count,
        recent_timestamps: poOrders.timestamps,
        use_grey: true,
        tooltip: `${poOrders.count} active/pending PO Order(s)`,
      },
      "05": {
        count: looseOrders.count,
        recent_timestamps: looseOrders.timestamps,
        use_grey: true,
        tooltip: `${looseOrders.count} active/pending Loose Order(s)`,
      },
      "loose-orders": {
        count: looseOrders.count,
        recent_timestamps: looseOrders.timestamps,
        use_grey: true,
        tooltip: `${looseOrders.count} active/pending Loose Order(s)`,
      },

      // ── EPC Quote Management ─────────────────────────────────
      "quote-settings": { count: quoteMgmt.customQuotesCount, is_urgent: false, tooltip: `${quoteMgmt.customQuotesCount} active custom quote request(s)` },
      "po-quotes": {
        count: quoteMgmt.poQuotesCount,
        recent_timestamps: quoteMgmt.poQuoteTimestamps,
        use_grey: true,
        tooltip: `${quoteMgmt.poQuotesCount} active/pending Bulk PO Quote Request(s)`,
      },

      // ── Know My Margin ───────────────────────────────────────
      "project-bom-settings": { count: knowMyMargin, is_urgent: false, tooltip: `${knowMyMargin} active project BOM item(s)` },

      // ── Payment Configuration ────────────────────────────────
      "offline-approvals": { count: paymentConfig, is_urgent: paymentConfig > 0, tooltip: `${paymentConfig} offline payment(s) awaiting verification` },
    };

    const counts = {
      // Step indices (01 to 16)
      "01": 0, // Dashboard overview
      "02": epcApprovals,
      "03": kitConfigs,
      "04": poOrders.count,
      "05": looseOrders.count,
      "06": epcOrders,
      "07": stageApprovals,
      "08": deliveryMgmt,
      "09": pipeline.marginCount,
      "10": pipeline.activationCount,
      "11": overdueOrdersCount, // Order Management Settings (overdue orders)
      "12": serviceTickets,
      "13": franchiseeMgmt,
      "14": quoteMgmt.totalCount,
      "15": knowMyMargin,
      "16": paymentConfig,

      // Unique ID & module key mapping
      ADM_DASHBOARD: 0,
      ADM_APPROVE_EPC: epcApprovals,
      ADM_COMBO_CFG: kitConfigs,
      ADM_PO_ORDERS: poOrders,
      ADM_LOOSE_ORDERS: looseOrders,
      ADM_EPC_ORDERS: epcOrders,
      ADM_ORDER_APPROVALS: stageApprovals,
      ADM_DELIVERY_MGMT: deliveryMgmt,
      ADM_CO_MARGIN: pipeline.marginCount,
      ADM_WH_KIT_ACT: pipeline.activationCount,
      ADM_ORDER_SETTINGS: overdueOrdersCount,
      ADM_SKT_MGMT: serviceTickets,
      RSL_MGMT: franchiseeMgmt,
      ADM_QUOTE_MGMT: quoteMgmt,
      ADM_KMM: knowMyMargin,
      ADM_PAYMENT_CONFIG: paymentConfig,

      // Direct pending alert flags
      company_margin: {
        has_pending: pipeline.marginCount > 0,
        count: pipeline.marginCount,
      },
      kit_activations: {
        has_pending: pipeline.activationCount > 0,
        count: pipeline.activationCount,
      },
      total_active_movements:
        epcApprovals +
        poOrders.count +
        looseOrders.count +
        epcOrders +
        stageApprovals +
        deliveryMgmt +
        pipeline.marginCount +
        pipeline.activationCount +
        serviceTickets +
        franchiseeMgmt +
        quoteMgmt.totalCount +
        paymentConfig,

      // Sub-menu granular breakdown counts
      sub_counts,
    };

    // Extended per-tab { total, pending, label } for all Admin Panel sidebar tabs
    const last7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [
      totalFpoOrders,
      totalEpcOrders,
      totalDeliveries,
      totalResellers,
      totalEpcAccounts,
      pendingEpcAccounts,
      newEpcAccounts7d,
      totalBdes,
      pendingBdes,
      totalBdeLeads,
      pendingBdeLeads,
      totalEpcLeads,
      pendingEpcLeads,
      bdeAttributedResellers,
      totalBrands,
      totalEpcTypes,
      totalPurchaseIndents,
      pendingPurchaseIndents,
      archivedCount,
      pendingArchiveRequests,
    ] = await Promise.all([
      FpoOrder.countDocuments({ deleted_at: null }).catch(() => 0),
      EpcOrder.countDocuments({ deleted_at: null }).catch(() => 0),
      DeliveryOrder.countDocuments({ deleted_at: null }).catch(() => 0),
      Reseller.countDocuments({ deleted_at: null, is_archived: { $ne: true } }).catch(() => 0),
      EpcAccount.countDocuments({ deleted_at: null, is_archived: { $ne: true } }).catch(() => 0),
      EpcAccount.countDocuments({ deleted_at: null, is_archived: { $ne: true }, status: 'pending' }).catch(() => 0),
      EpcAccount.countDocuments({ deleted_at: null, is_archived: { $ne: true }, created_at: { $gte: last7Days } }).catch(() => 0),
      BDEProfile.countDocuments({ deleted_at: null }).catch(() => 0),
      BDEProfile.countDocuments({ deleted_at: null, status: { $in: ['pending', 'inactive'] } }).catch(() => 0),
      BDELead.countDocuments({ deleted_at: null, is_archived: { $ne: true } }).catch(() => 0),
      BDELead.countDocuments({ deleted_at: null, is_archived: { $ne: true }, lead_status: { $nin: ['completed', 'converted', 'onboarded', 'rejected', 'lost'] } }).catch(() => 0),
      EPCLead.countDocuments({ deleted_at: null, is_archived: { $ne: true } }).catch(() => 0),
      EPCLead.countDocuments({ deleted_at: null, is_archived: { $ne: true }, lead_status: { $nin: ['Onboarded', 'Assigned to Franchisee', 'Closed', 'Not Interested'] } }).catch(() => 0),
      Reseller.countDocuments({ deleted_at: null, is_archived: { $ne: true }, bde_id: { $ne: null } }).catch(() => 0),
      CoreBrand.countDocuments({ deleted_at: null }).catch(() => 0),
      EpcType.countDocuments({ deleted_at: null }).catch(() => 0),
      PurchaseIndent.countDocuments({}).catch(() => 0),
      PurchaseIndent.countDocuments({ 'po_approval.status': 'pending' }).catch(() => 0),
      Promise.all([
        EpcAccount.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
        BDELead.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
        EPCLead.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
        Reseller.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
        LeadMaster.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
        CmsUser.countDocuments({ is_archived: true, deleted_at: null }).catch(() => 0),
      ]).then((arr) => arr.reduce((a, b) => a + b, 0)).catch(() => 0),
      ArchiveRequest.countDocuments({ status: 'pending' }).catch(() => 0),
    ]);

    counts.tabs = {
      '/admin-panel/executive-finance': { total: totalFpoOrders + totalEpcOrders, pending: poOrders.count + epcOrders, label: 'All orders & pending approvals' },
      '/admin-panel/delivery-management/dashboard': { total: totalDeliveries, pending: deliveryMgmt, label: 'Deliveries & pending dispatch' },
      '/admin-panel/configuration-dashboard': { total: kitConfigs, pending: pipeline.marginCount, label: 'Active kits & margin pending' },
      '/admin-panel/franchisee-performance': { total: totalResellers, pending: franchiseeMgmt, label: 'Franchisees & pending actions' },
      '/admin-panel/operations-dashboard': { total: totalPurchaseIndents + totalDeliveries, pending: pendingPurchaseIndents, label: 'Operations & pending indents' },
      '/admin-panel/store-dashboard': { total: totalEpcOrders, pending: epcOrders, label: 'EPC store orders' },
      '/admin-panel/epc-analytics': { total: totalEpcAccounts, pending: newEpcAccounts7d, label: `${newEpcAccounts7d} new EPCs (7d)` },
      '/admin-panel/bde-management/dashboard': { total: totalBdes, pending: pendingBdes, label: 'BDE officers' },
      '/admin-panel/order-journey-dashboard': { total: totalFpoOrders + totalEpcOrders, pending: stageApprovals, label: 'Order journey & stage approvals' },
      '/admin-panel/bde-management/all': { total: totalBdes, pending: pendingBdes, label: 'All BDEs' },
      '/admin-panel/bde-management/leads': { total: totalBdeLeads + totalEpcLeads, pending: pendingBdeLeads + pendingEpcLeads, label: 'BDE & EPC leads' },
      '/admin-panel/bde-management/franchisees': { total: bdeAttributedResellers, pending: 0, label: 'BDE attributed franchisees' },
      '/admin-panel/operations/manufacturing-brands': { total: totalBrands, pending: 0, label: 'Manufacturing brands' },
      '/admin-panel/settings/epc-types': { total: totalEpcTypes, pending: 0, label: 'EPC types' },
      '/admin-panel/manage-users/epcs': { total: totalEpcAccounts, pending: pendingEpcAccounts, label: 'EPC accounts' },
      '/admin-panel/manage-users/archived': { total: archivedCount, pending: pendingArchiveRequests, label: pendingArchiveRequests > 0 ? `${pendingArchiveRequests} archive approval(s) pending` : 'Archived entities in recovery vault' },
    };

    return res.status(200).json({
      status: 'success',
      data: counts,
    });
  } catch (error) {
    console.error('[get_sidebar_counts error]:', error);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to calculate sidebar counts',
      error: error.message,
    });
  }
};

module.exports = {
  get_sidebar_counts,
};
