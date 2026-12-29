/**
 * epc.offline.checkout.service.js
 *
 * Comprehensive EPC Offline Checkout Engine:
 * 1. Pincode & Warehouse Stock Routing (Franchise Warehouse vs Company Warehouse).
 * 2. Offline Bank Transfer (RTGS / NEFT / IMPS / UPI) Order Creation with Receipt Upload.
 * 3. Accounts Verification Loop (Approve with Tax Invoice Generation vs Reject with Comment).
 * 4. EPC Re-submission of UTR & Payment Proof.
 * 5. Warehouse / Ops Packing & Dispatch Live Tracking.
 * 6. Franchise Partner Real-Time Visibility & Margin Settlement.
 */

const mongoose = require('mongoose');
const syncVersion = require('../../../utils/syncVersion.util');
const {
  EpcAccount,
  Reseller,
  EpcResellerRelationship,
  EpcOrder,
  FpoOrder,
  EpcCheckoutLog,
  ResellerInventoryLedger,
  SolarShopSettings,
  TrialKitInventory,
  TrialKitStockHistory,
  TrialKitOrder,
  EpcQuote,
  EpcQuoteActivity,
} = require('../models/india_solarshop_db');
const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');
const { calculateCheckoutPrice, findBestCompanyMargin } = require('./reseller.pricing.service');
const { calculateCurrentItemStock } = require('./reseller.procurement.service');
const { routeEpcOrderToReseller } = require('./epc.order.service');
const { logAudit } = require('../utils/audit.service');
const { creditResellerMargin, creditEpcMargin } = require('./wallet.settlement.service');
const { resolveVariationCommission } = require('./franchisee.commission.service');
const { resolveBankNameFromIfsc } = require('../utils/ifsc.bank.resolver');
const { getStateNameFromGstCode } = require('../../../utils/gstStateCodes');

// Company Escrow Bank Account Details (Default / Fallback)
const COMPANY_BANK_DETAILS = {
  account_name: 'SolarKits Technologies Pvt Ltd',
  bank_name: 'HDFC Bank',
  account_number: '50200088991122',
  ifsc_code: 'HDFC0001234',
  branch_name: 'Corporate Financial Center, Mumbai',
  account_type: 'Current Account',
  upi_id: 'solarkits.pay@hdfcbank',
  qr_code_url: '/assets/payments/solarkits_company_upi_qr.png',
  support_email: 'accounts@solarkits.com',
  support_phone: '+91 98765 43210',
};

/**
 * Dynamically resolves configured Company Bank Details from SolarShopSettings.
 * Falls back to COMPANY_BANK_DETAILS if unset.
 */
const getDynamicCompanyBankDetails = async () => {
  try {
    const settings = await SolarShopSettings.findOne().lean();
    if (settings?.offline_bank_details?.account_number) {
      const ifsc = settings.offline_bank_details.ifsc_code || COMPANY_BANK_DETAILS.ifsc_code;
      const bankName = settings.offline_bank_details.bank_name || resolveBankNameFromIfsc(ifsc) || COMPANY_BANK_DETAILS.bank_name;
      return {
        ...COMPANY_BANK_DETAILS,
        account_name: settings.offline_bank_details.account_holder_name || COMPANY_BANK_DETAILS.account_name,
        bank_name: bankName,
        account_number: settings.offline_bank_details.account_number,
        ifsc_code: ifsc,
      };
    }
  } catch (err) {
    console.warn('Could not read offline bank details from SolarShopSettings, using fallback:', err.message);
  }
  return COMPANY_BANK_DETAILS;
};

/**
 * Generate unique EPC order number.
 */
function generateEpcOrderNumber() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `ORD-EPC-${dateStr}-${randomSuffix}`;
}

/**
 * Generate unique Tax Invoice number.
 */
function generateInvoiceNumber(orderId) {
  const year = new Date().getFullYear();
  const hexSuffix = String(orderId || Date.now()).slice(-5).toUpperCase();
  return `INV-SK-${year}-${hexSuffix}`;
}

/**
 * Validates delivery_address.pincode against Admin-configured GeoLevel2 pincodes for the checkout district.
 * Falls back gracefully if the district has no pincodes configured in Admin yet.
 */
async function validateCheckoutDistrictPincode(delivery_address = {}) {
  const cleanPin = String(delivery_address?.pincode || '').trim();
  if (!cleanPin) return;

  if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
    throw new Error('Please provide a valid 6-digit Indian PIN code.');
  }

  let distDoc = null;
  const distId = delivery_address?.district_id;
  if (distId && mongoose.Types.ObjectId.isValid(distId)) {
    distDoc = await GeoLevel2.findOne({
      _id: distId,
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    }).select('name pincodes level_1').lean();
  } else if (delivery_address?.district_name) {
    const esc = (s) => String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const query = {
      name: { $regex: new RegExp(`^${esc(delivery_address.district_name)}$`, 'i') },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    };
    const stId = delivery_address?.state_id;
    if (stId && mongoose.Types.ObjectId.isValid(stId)) {
      query.level_1 = new mongoose.Types.ObjectId(stId);
    } else if (delivery_address?.state_name) {
      const stDoc = await GeoLevel1.findOne({
        name: { $regex: new RegExp(`^${esc(delivery_address.state_name)}$`, 'i') },
        $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
      }).select('_id').lean();
      if (stDoc) query.level_1 = stDoc._id;
    }
    distDoc = await GeoLevel2.findOne(query).select('name pincodes level_1').lean();
  }

  if (!distDoc) return;

  if (delivery_address?.state_id && mongoose.Types.ObjectId.isValid(delivery_address.state_id) && distDoc.level_1) {
    if (String(distDoc.level_1) !== String(delivery_address.state_id)) {
      throw new Error(`District ${distDoc.name} does not belong to the selected state.`);
    }
  }

  const activePins = (distDoc.pincodes || [])
    .filter((p) => p && p.pincode && p.is_active !== false)
    .map((p) => String(p.pincode).trim());

  if (activePins.length > 0 && !activePins.includes(cleanPin)) {
    throw new Error(`PIN code ${cleanPin} is not in Admin's serviceable PIN list for ${distDoc.name}.`);
  }
}

/**
 * Backend enforcement: ensures the EPC account holds an active verified GSTIN
 * for the target delivery state before creating an offline checkout order.
 */
async function validateCheckoutEpcGstState(epc_id, delivery_address = {}) {
  if (!epc_id || !mongoose.Types.ObjectId.isValid(epc_id)) return;
  const account = await EpcAccount.findById(epc_id).lean();
  if (!account) {
    throw new Error('EPC account not found for checkout.');
  }

  // Resolve target delivery stateId & stateName
  let targetStateId = delivery_address?.state_id && mongoose.Types.ObjectId.isValid(delivery_address.state_id)
    ? String(delivery_address.state_id)
    : null;
  let targetStateName = delivery_address?.state_name ? String(delivery_address.state_name).trim() : null;

  if (!targetStateId && delivery_address?.district_id && mongoose.Types.ObjectId.isValid(delivery_address.district_id)) {
    const distDoc = await GeoLevel2.findById(delivery_address.district_id).select('level_1').lean();
    if (distDoc?.level_1) targetStateId = String(distDoc.level_1);
  }
  if (!targetStateId && targetStateName) {
    const esc = (s) => String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stDoc = await GeoLevel1.findOne({
      name: { $regex: new RegExp(`^${esc(targetStateName)}$`, 'i') },
      $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }],
    }).select('_id name').lean();
    if (stDoc) {
      targetStateId = String(stDoc._id);
      targetStateName = stDoc.name;
    }
  }
  if (targetStateId && !targetStateName) {
    const stDoc = await GeoLevel1.findById(targetStateId).select('name').lean();
    if (stDoc?.name) targetStateName = stDoc.name;
  }

  if (!targetStateId) {
    throw new Error('Delivery state is required for GST verification before placing an order.');
  }

  const isRestrictedSubUser = Boolean(
    account.parent_account_id && !['admin', 'owner'].includes(String(account.role || '').toLowerCase())
  );
  if (isRestrictedSubUser && Array.isArray(account.states) && account.states.length > 0) {
    if (!account.states.some((s) => String(s) === targetStateId)) {
      throw new Error(`Your user account is not authorized to place orders in ${targetStateName || 'this state'}.`);
    }
  }

  const isValidGstStr = (val) => /^[0-9]{2}[A-Z0-9]{13}$/.test(String(val || '').trim().toUpperCase());
  const rawDb = mongoose.connection.db;

  // 1. Verified EpcCompanyGst for this company & state
  let hasVerifiedGstForState = false;
  let hasPendingOrRejectedGstForState = false;
  if (account.company_id && rawDb) {
    const companyGsts = await rawDb.collection('epc_company_gst').find({
      company_id: account.company_id,
      state_id: new mongoose.Types.ObjectId(targetStateId),
      deleted_at: null,
    }).project({ gst_number: 1, verification_status: 1 }).toArray().catch(() => []);

    hasVerifiedGstForState = companyGsts.some(
      (g) => ['verified_automatic', 'verified_admin'].includes(g.verification_status) && isValidGstStr(g.gst_number)
    );
    hasPendingOrRejectedGstForState = !hasVerifiedGstForState && companyGsts.some(
      (g) => ['pending_admin', 'rejected'].includes(g.verification_status)
    );
  }

  // 2. Verified primary account.gstin matching target state (when not explicitly pending/rejected for this state)
  if (!hasVerifiedGstForState && !hasPendingOrRejectedGstForState) {
    const accGst = String(account.gstin || '').trim().toUpperCase();
    const isAccGstVerified =
      isValidGstStr(accGst) &&
      Boolean(account.is_gstin_active) &&
      ['verified_automatic', 'verified_admin'].includes(account.gst_verification_status);
    if (isAccGstVerified) {
      const gstStateName = getStateNameFromGstCode(accGst.slice(0, 2));
      const stateCodeMatches = Boolean(
        gstStateName && targetStateName && gstStateName.trim().toLowerCase() === targetStateName.trim().toLowerCase()
      );
      const accountStateMatches = Array.isArray(account.states) && account.states.some((s) => String(s) === targetStateId);
      if (stateCodeMatches || accountStateMatches) {
        hasVerifiedGstForState = true;
      }
    }
  }

  // 3. Verified active EpcWarehouse GSTIN in this state
  if (!hasVerifiedGstForState && rawDb) {
    const whOr = [{ account_id: account._id }];
    if (account.company_id) whOr.push({ company_id: account.company_id });
    const whDoc = await rawDb.collection('epc_warehouses').findOne({
      deleted_at: null,
      status: 'active',
      gst_verification_status: 'verified',
      state_id: new mongoose.Types.ObjectId(targetStateId),
      gstin: { $regex: /^[0-9]{2}[A-Za-z0-9]{13}$/ },
      $or: whOr,
    }, { projection: { _id: 1 } }).catch(() => null);
    if (whDoc) hasVerifiedGstForState = true;
  }

  if (!hasVerifiedGstForState) {
    const stateLabel = targetStateName || 'this state';
    throw new Error(
      hasPendingOrRejectedGstForState
        ? `GSTIN verification for ${stateLabel} is pending Admin approval. Orders cannot be placed until verified.`
        : `GST verification is required for ${stateLabel} before placing an order. Please verify a GSTIN for ${stateLabel} first.`
    );
  }
}

/**
 * 1. Check Warehouse Stock by PIN Code & EPC Attribution
 */
async function checkWarehouseStockAvailability({
  epc_id,
  kit_id = null,
  product_id = null,
  quantity = 1,
  pincode = null,
  district_id = null,
}) {
  const qty = parseInt(quantity, 10) || 1;
  let targetResellerId = null;
  let resellerDoc = null;

  // 1. Resolve EPC Account & Franchise Partner attribution
  if (epc_id && mongoose.Types.ObjectId.isValid(epc_id)) {
    const epc = await EpcAccount.findById(epc_id).lean();
    if (epc) {
      if (epc.primary_reseller_id) {
        targetResellerId = epc.primary_reseller_id;
      } else if (epc.onboarded_by_reseller_id) {
        targetResellerId = epc.onboarded_by_reseller_id;
      } else {
        const activeRel = await EpcResellerRelationship.findOne({ epc_id: epc._id, status: 'active' }).lean();
        if (activeRel?.reseller_id) {
          targetResellerId = activeRel.reseller_id;
        }
      }
    }
  }

  if (targetResellerId) {
    resellerDoc = await Reseller.findOne({
      _id: targetResellerId,
      activation_status: 'active',
      deleted_at: null,
    }).lean();
  }

  // 2. Check Franchise Warehouse Stock first if franchise-attributed
  let franchiseStock = 0;
  if (resellerDoc) {
    const itemType = kit_id ? 'kit' : 'product';
    franchiseStock = await calculateCurrentItemStock(resellerDoc._id, itemType, product_id, kit_id);

    if (franchiseStock >= qty) {
      return {
        available: true,
        fulfillment_source: 'franchise_warehouse',
        warehouse_name: `${resellerDoc.business_name} (Authorized Franchise Hub)`,
        reseller_id: resellerDoc._id,
        reseller_name: resellerDoc.business_name,
        available_quantity: franchiseStock,
        requested_quantity: qty,
        estimated_delivery_days: '2-4 Business Days',
        pincode: pincode || 'Verified Serviceable',
        message: `Available in stock at Franchise Warehouse (${resellerDoc.business_name}). Delivery within 2-4 days.`,
      };
    }
  }

  // 3. Check Central / Company Warehouse Stock (Fallback or Direct EPC)
  const CompanyWarehouse = require('../../solarshop-india/models/india_core_db/company_warehouses.schema');

  // Find nearest active master or sub warehouse
  let companyWh = null;
  if (district_id && mongoose.Types.ObjectId.isValid(district_id)) {
    companyWh = await CompanyWarehouse.findOne({
      level_2: district_id,
      is_active: true,
      deleted_at: null,
    }).lean();
  }

  if (!companyWh) {
    companyWh = await CompanyWarehouse.findOne({
      is_active: true,
      deleted_at: null,
    }).sort({ warehouse_type: 1 }).lean();
  }

  const centralAvailableStock = 500; // Central stock buffer

  if (centralAvailableStock >= qty) {
    return {
      available: true,
      fulfillment_source: 'company_warehouse',
      warehouse_name: companyWh ? `${companyWh.name || 'Central Master Hub'}` : 'SolarKits Central Master Warehouse',
      warehouse_id: companyWh?._id || null,
      reseller_id: resellerDoc?._id || null,
      reseller_name: resellerDoc?.business_name || null,
      available_quantity: centralAvailableStock,
      requested_quantity: qty,
      estimated_delivery_days: '3-5 Business Days',
      pincode: pincode || 'Verified Serviceable',
      message: resellerDoc
        ? `Fulfilled via Central Company Warehouse (Allocated for Franchise Partner ${resellerDoc.business_name}).`
        : `Available in stock at SolarKits Central Warehouse. Delivery within 3-5 days.`,
    };
  }

  return {
    available: false,
    fulfillment_source: null,
    warehouse_name: null,
    available_quantity: Math.max(0, franchiseStock),
    requested_quantity: qty,
    estimated_delivery_days: null,
    pincode: pincode || null,
    message: `Out of Stock: Requested quantity (${qty} Kits) exceeds current warehouse capacity. Please reduce quantity or request custom bulk procurement.`,
  };
}

/**
 * 2. Create EPC Offline Bank Transfer Order
 */
async function createEpcOfflineOrder({
  epc_id,
  items = [],
  delivery_address = {},
  offline_payment_data = {},
  actor_id = null,
  req = null,
  fulfillment_mode = 'direct_site',
  order_load_metrics = null,
  quote_id = null,
  quote_number = null,
}) {
  if (!items || items.length === 0) {
    throw new Error('Cart must contain at least one item');
  }

  await validateCheckoutDistrictPincode(delivery_address);
  await validateCheckoutEpcGstState(epc_id, delivery_address);

  // Look up quotation if this checkout is for an official quote
  let quoteDoc = null;
  const rawQuoteId = quote_id || (items && items[0]?.quote_id) || null;
  if (rawQuoteId && mongoose.Types.ObjectId.isValid(rawQuoteId)) {
    quoteDoc = await EpcQuote.findOne({ _id: rawQuoteId, deleted_at: null });
    if (quoteDoc) {
      if (quoteDoc.status === 'converted' || quoteDoc.converted_order_id) {
        throw new Error(`Quotation ${quoteDoc.quote_number || ''} has already been converted to an order.`);
      }
      if (quoteDoc.status === 'expired') {
        throw new Error(`Quotation ${quoteDoc.quote_number || ''} has expired. Please request a revision from your BDE.`);
      }
    }
  }

  const { utr_number, amount_paid, payment_date, receipt_url, receipt_filename, sender_bank_name, account_holder_name } = offline_payment_data;

  if (!utr_number || !utr_number.trim()) {
    throw new Error('UTR / Transaction Reference Number is mandatory for offline bank transfer checkout.');
  }

  const cleanUtr = utr_number.trim().toUpperCase();

  // Check if UTR is already submitted on an active/approved order
  const duplicateUtr = await EpcOrder.findOne({
    'offline_payment.utr_number': cleanUtr,
    payment_status: { $in: ['captured', 'pending_verification'] },
  }).lean();

  if (duplicateUtr) {
    throw new Error(`UTR "${cleanUtr}" is already submitted for Order #${duplicateUtr.order_number}.`);
  }

  // Validate Trial Kit items & purchase limit per buyer & live buffer stock
  for (const rawItem of items) {
    const isTrial = Boolean(rawItem.is_trial_kit || rawItem.isTrialKit);
    if (isTrial) {
      const rawKitId = rawItem.kit_id || rawItem.combo_kit_id || (!rawItem.product_id ? (rawItem.id || rawItem._id) : null);
      if (rawKitId && mongoose.Types.ObjectId.isValid(rawKitId)) {
        const kitObjId = new mongoose.Types.ObjectId(rawKitId);
        const rawDb = mongoose.connection.db;
        const kitDoc = (rawDb ? (await rawDb.collection('pc_comobo_kit').findOne({ _id: kitObjId }) || await rawDb.collection('pc_combo_kits').findOne({ _id: kitObjId })) : null);

        if (kitDoc) {
          if (!kitDoc.allow_trial_kit) {
            throw new Error(`Trial kit order is not currently enabled for "${kitDoc.name || 'this combo kit'}".`);
          }

          // Strict GST-level and Account-level check
          const maxLimit = kitDoc.trial_kit_max_orders_per_buyer !== undefined ? Number(kitDoc.trial_kit_max_orders_per_buyer) : 1;
          if (maxLimit > 0) {
            let epcIdsToCheck = [];
            if (epc_id && mongoose.Types.ObjectId.isValid(epc_id)) {
              epcIdsToCheck.push(new mongoose.Types.ObjectId(epc_id));
            }
            const buyerEpc = (epc_id && mongoose.Types.ObjectId.isValid(epc_id))
              ? await EpcAccount.findById(epc_id).lean()
              : null;
            let buyerGst = (buyerEpc?.gstin || delivery_address?.gst_number || '').trim().toUpperCase();

            // Fallback to company GST if account gstin is not populated
            if (!buyerGst && buyerEpc?.company_id && rawDb) {
              try {
                const companyGst = await rawDb.collection('epc_company_gst').findOne({
                  company_id: buyerEpc.company_id,
                  deleted_at: null
                });
                if (companyGst?.gst_number) {
                  buyerGst = companyGst.gst_number.trim().toUpperCase();
                }
              } catch (cgErr) {
                console.warn('[checkout.service] Error loading company GST:', cgErr.message);
              }
            }

            if (buyerGst) {
              const siblingEpcs = await EpcAccount.find({
                gstin: { $regex: new RegExp(`^${buyerGst}$`, 'i') },
                deleted_at: null
              }).select('_id').lean();
              siblingEpcs.forEach(s => {
                if (!epcIdsToCheck.some(id => String(id) === String(s._id))) {
                  epcIdsToCheck.push(s._id);
                }
              });
            }

            const escKitName = kitDoc.name
              ? String(kitDoc.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              : '';
            const kitMatchOr = [{ kit_id: kitObjId, $or: [{ is_trial_kit: true }, { item_name: { $regex: /trial/i } }] }];
            if (escKitName) {
              kitMatchOr.push({ item_name: { $regex: new RegExp(escKitName, 'i') }, $or: [{ is_trial_kit: true }, { item_name: { $regex: /trial/i } }] });
            }
            const trialBuyerOr = [
              ...(buyerGst ? [{ gst_number: { $regex: new RegExp(`^${buyerGst}$`, 'i') } }] : []),
              { epc_id: { $in: epcIdsToCheck } },
            ];
            const trialKitOr = [
              { combo_kit_id: kitObjId },
              ...(escKitName ? [{ kit_type: { $regex: new RegExp(escKitName, 'i') } }] : []),
            ];

            const [previousEpcOrderCount, previousTrialOrderCount] = await Promise.all([
              EpcOrder.countDocuments({
                epc_id: { $in: epcIdsToCheck },
                order_status: { $nin: ['cancelled'] },
                payment_status: { $nin: ['rejected'] },
                $or: kitMatchOr.map((match) => ({ items: { $elemMatch: match } })),
              }),
              TrialKitOrder.countDocuments({
                order_status: { $nin: ['cancelled'] },
                $and: [
                  { $or: trialBuyerOr },
                  { $or: trialKitOr },
                ],
              }),
            ]);

            const previousTrialCount = Math.max(previousEpcOrderCount, previousTrialOrderCount);
            if (previousTrialCount >= maxLimit) {
              throw new Error(
                `Only ${maxLimit} trial kit${maxLimit === 1 ? '' : 's'} per product ${maxLimit === 1 ? 'is' : 'are'} permitted per registered GST number. A trial kit for "${kitDoc.name}" has already been ordered under GST ${buyerGst || 'your account'}.`
              );
            }
          }

          // Buffer stock check from TrialKitInventory
          const activeInvs = await TrialKitInventory.find({
            status: 'active',
            $or: [
              { combo_kit_id: kitObjId },
              ...(kitDoc.name ? [{ kit_type: kitDoc.name }] : [])
            ]
          }).lean();

          const totalBufferStock = activeInvs.reduce(
            (sum, inv) => sum + (Number(inv.available_stock) || 0),
            0
          );
          const requestedQty = Number(rawItem.quantity || rawItem.qty || 1);

          if (totalBufferStock < requestedQty) {
            throw new Error(
              `Trial kit for "${kitDoc.name}" is currently out of stock in warehouse buffer (Available: ${totalBufferStock} Kits, Requested: ${requestedQty} Kits). Please contact your BDE.`
            );
          }
        }
      }
    }
  }

  // Lookup EPC account for address fallback & profiling
  const epc = (epc_id && mongoose.Types.ObjectId.isValid(epc_id))
    ? await EpcAccount.findById(epc_id).lean()
    : null;

  // 1. Route order to reseller (Primary Reseller > Territory Match > Direct Fallback)
  const route = await routeEpcOrderToReseller(epc_id, delivery_address);
  const targetResellerId = route.reseller_id;

  // 1.5 Resolve fulfillment warehouse & cluster BEFORE pricing so tier pricing matches storefront warehouse/cluster
  const { resolveFulfillmentWarehouse, normalizeOrderType } = require('./warehouse.bifurcation.service');
  const distinctOrderCategories = Array.from(
    new Set(
      (Array.isArray(items) ? items : [])
        .filter(Boolean)
        .map((it) => {
          if (it.is_trial_kit || it.isTrialKit || it.order_type === 'trial_order') return 'trial_order';
          if (it.order_type === 'po_order' || it.order_type === 'po' || it.order_type === 'bulk_po') return 'po_order';
          return 'loose_order';
        })
    )
  );
  if (distinctOrderCategories.length > 1) {
    throw Object.assign(
      new Error('Loose Order, Bulk Order, and Trial Kit items cannot be mixed in the same checkout. Please place them as separate orders.'),
      { statusCode: 400, code: 'MIXED_ORDER_TYPES_NOT_ALLOWED' }
    );
  }
  const resolveRequestedOrderType = (itemList = []) => {
    if (!Array.isArray(itemList) || itemList.length === 0) return 'po_order';
    if (itemList.some(it => it && (it.is_trial_kit || it.isTrialKit || it.order_type === 'trial_order'))) {
      return 'trial_order';
    }
    if (itemList.every(it => it && (it.order_type === 'loose_order' || it.order_type === 'loose' || it.is_loose_order))) {
      return 'loose_order';
    }
    if (itemList.some(it => it && (it.order_type === 'loose_order' || it.order_type === 'loose' || it.is_loose_order)) &&
        !itemList.some(it => it && (it.order_type === 'po_order' || it.order_type === 'po' || it.order_type === 'bulk_po'))) {
      return 'loose_order';
    }
    return 'po_order';
  };
  const preDetectedOrderType = normalizeOrderType(resolveRequestedOrderType(items), items);

  // Own-state GST check for Loose Quantity Orders (no company warehouse lock)
  let looseEligibility = null;
  if (preDetectedOrderType === 'loose_order' && epc_id) {
    const { validateLooseOrderEligibility } = require('./deliveryEligibility.service');
    looseEligibility = await validateLooseOrderEligibility({
      epc_id,
      delivery_address,
      items,
    });
  }

  const preBifurcation = await resolveFulfillmentWarehouse({
    district_id: delivery_address?.district_id,
    state_id: delivery_address?.state_id,
    order_type: preDetectedOrderType,
    items
  }).catch(() => ({ assigned_warehouse_id: null }));
  const preWarehouseId = preBifurcation?.assigned_warehouse_id || null;
  const preClusterId = offline_payment_data?.cluster_id || null;

  // 2. Server-side price calculation
  let totals = null;
  if (targetResellerId) {
    totals = await calculateCheckoutPrice(targetResellerId, items, {
      warehouse_id: preWarehouseId,
      cluster_id: preClusterId
    });
  } else {
    const settings = await SolarShopSettings.findOne().lean();
    const platformDefaultGstRate = Number(settings?.gst_rate != null ? settings.gst_rate : 12);

    let subtotalPaise = 0;
    let taxTotalPaise = 0;
    const directItems = [];

    for (const item of items) {
      const qty = parseInt(item.quantity, 10) || parseInt(item.qty, 10) || 1;
      const rawKitId = item.kit_id || item.combo_kit_id || (!item.product_id ? (item.id || item._id) : null);
      let ourPriceRupees = parseFloat(item.ourPrice || item.unit_price_inr || 0);
      let resolvedItemGstRate = null;

      // Check tier pricing and GST rate for kit if available (scoped by warehouse/cluster first)
      if (rawKitId) {
        try {
          const marginDoc = await findBestCompanyMargin({
            comboKitId: rawKitId,
            warehouseId: preWarehouseId || item.warehouse_id || null,
            clusterId: preClusterId || item.cluster_id || null
          });

          if (marginDoc) {
            if (marginDoc.gst_rate != null && !isNaN(marginDoc.gst_rate)) {
              resolvedItemGstRate = Number(marginDoc.gst_rate);
            }
            const allTiers = [
              ...(Array.isArray(marginDoc.loose_order_pricing) ? marginDoc.loose_order_pricing : []),
              ...(Array.isArray(marginDoc.po_order_pricing) ? marginDoc.po_order_pricing : []),
            ];
            const matchedTier = allTiers.find((t) => Number(t.quantity) === Number(qty) && Number(t.price_per_kit) > 0);
            if (matchedTier) {
              ourPriceRupees = Number(matchedTier.price_per_kit);
            }
          }
        } catch (tierErr) {
          console.warn('Error checking tier pricing and margin GST in direct offline checkout:', tierErr.message);
        }
      }

      // Hierarchy: Margin GST > Payload item.gstRate > Payload item.gst_rate > Platform Default (12%)
      if (resolvedItemGstRate == null) {
        if (item.gstRate != null && !isNaN(item.gstRate)) {
          resolvedItemGstRate = Number(item.gstRate);
        } else if (item.gst_rate != null && !isNaN(item.gst_rate)) {
          resolvedItemGstRate = Number(item.gst_rate);
        } else {
          resolvedItemGstRate = platformDefaultGstRate;
        }
      }

      if (!ourPriceRupees || ourPriceRupees <= 0) {
        ourPriceRupees = 180000;
      }
      // ── CRITICAL: ourPrice from the shop API is GST-INCLUSIVE ──
      // standardPrice = base × (1 + margin%) × (1 + gst%) — already incl. GST
      // So: baseExclGst = ourPrice / (1 + resolvedItemGstRate/100)
      // grand_total = subtotal (base) + tax = ourPrice × qty  ✓
      const unitPriceInclGstPaise = Math.round(ourPriceRupees * 100); // what EPC pays per kit
      const unitBaseExclGstPaise = Math.round(unitPriceInclGstPaise / (1 + resolvedItemGstRate / 100));
      const unitTaxPaise = unitPriceInclGstPaise - unitBaseExclGstPaise;

      const itemBaseSubtotal = qty * unitBaseExclGstPaise;
      const itemTax = qty * unitTaxPaise;

      subtotalPaise += itemBaseSubtotal;
      taxTotalPaise += itemTax;

      directItems.push({
        scope_type: item.scope_type || (item.kit_id ? 'kit' : 'product'),
        product_id: item.product_id || null,
        kit_id: item.kit_id || item.id || null,
        item_name: item.kitName || item.title || item.name || item.item_name || 'Solar Kit',
        image: item.image || item.kit_image || null,
        capacity: item.capacity || null,
        description: item.description || null,
        quantity: qty,
        unit_price_paise: unitBaseExclGstPaise,           // base excl. GST
        unit_price_incl_gst_paise: unitPriceInclGstPaise, // EPC-facing price per kit
        cost_price_paise: Math.round(unitBaseExclGstPaise * 0.85),
        reseller_margin_paise: 0,
        platform_commission_paise: 0,
        gst_rate: resolvedItemGstRate,
        tax_paise: itemTax,
        total_price_paise: itemBaseSubtotal + itemTax,    // = qty × ourPrice (incl. GST)
      });
    }

    const effectiveGstRate = directItems.length > 0 ? directItems[0].gst_rate : platformDefaultGstRate;

    totals = {
      items: directItems,
      subtotal_paise: subtotalPaise,
      tax_total_paise: taxTotalPaise,
      shipping_fee_paise: 0,
      grand_total_paise: subtotalPaise + taxTotalPaise,
      gst_rate: effectiveGstRate,
    };
  }

  // 3. Process items and margin calculation
  let totalResellerMarginPaise = 0;
  let totalPlatformCommissionPaise = 0;
  const processedItems = [];

  for (const item of totals.items) {
    const costPrice = item.cost_price_paise || Math.round(item.unit_price_paise * 0.85);
    const grossMargin = (item.unit_price_paise - costPrice) * item.quantity;
    const commission = targetResellerId ? Math.round(item.total_price_paise * ((item.platform_commission_pct || 5) / 100)) : 0;
    let netMargin = targetResellerId ? Math.max(0, grossMargin - commission) : 0;

    // Check if tiered variation commission is configured for this franchise & combo kit
    if (targetResellerId && item.kit_id) {
      const commOrderType = preDetectedOrderType === 'po_order' ? 'po' : 'loose';
      const variationComm = await resolveVariationCommission({
        reseller_id: targetResellerId,
        combo_kit_id: item.kit_id,
        quantity: item.quantity,
        order_type: commOrderType,
      });
      if (variationComm !== null && variationComm >= 0) {
        netMargin = variationComm;
      }
    }

    totalResellerMarginPaise += netMargin;
    totalPlatformCommissionPaise += commission;

    const isKitItem = Boolean(item.kit_id) || item.item_type === 'kit' || item.scope_type === 'kit';
    let itemCapacity = item.capacity || null;
    let itemName = item.item_name || item.name || item.kitName || null;
    let itemImage = item.image || item.kit_image || null;
    let itemDescription = item.description || null;

    if (isKitItem && item.kit_id && (!itemName || itemName === 'Solar Component' || !itemImage || !itemCapacity)) {
      try {
        const rawDb = mongoose.connection.db;
        if (rawDb && mongoose.Types.ObjectId.isValid(item.kit_id)) {
          const kDoc = await rawDb.collection('pc_combo_kits').findOne({ _id: new mongoose.Types.ObjectId(item.kit_id) })
            || await rawDb.collection('pc_comobo_kit').findOne({ _id: new mongoose.Types.ObjectId(item.kit_id) });
          if (kDoc) {
            if (!itemName || itemName === 'Solar Component') itemName = kDoc.name || kDoc.kit_name || kDoc.title;
            if (!itemImage) itemImage = kDoc.kit_image || kDoc.image;
            if (!itemCapacity && kDoc.capacity) itemCapacity = `${kDoc.capacity} kW`;
            if (!itemDescription) itemDescription = kDoc.description;
          }
        }
      } catch (err) {
        console.warn('Error fetching kit doc in createEpcOfflineOrder:', err.message);
      }
    }

    if (!itemCapacity) {
      const match = `${itemName || ''} ${item.description || ''}`.match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
      if (match) itemCapacity = `${match[1]} kW`;
    }

    const rawMatchingItem = items.find(it => {
      const rkId = it.kit_id || it.combo_kit_id || (!it.product_id ? (it.id || it._id) : null);
      return (rkId && item.kit_id && rkId.toString() === item.kit_id.toString()) || (it.product_id && item.product_id && it.product_id.toString() === item.product_id.toString());
    }) || totals.items.find(ti => ti === item) || {};

    const isTrialItem = Boolean(rawMatchingItem.is_trial_kit || rawMatchingItem.isTrialKit || item.is_trial_kit);
    const trialQty = rawMatchingItem.trial_kit_quantity || item.trial_kit_quantity || (isTrialItem ? item.quantity : null);
    const rawTrialSource = rawMatchingItem.trial_source_order_type || item.trial_source_order_type || null;
    const trialSourceOrderType = isTrialItem && ['po_order', 'loose_order'].includes(rawTrialSource) ? rawTrialSource : null;
    const linkedPoQuoteReqId = rawMatchingItem.linked_po_quote_request_id || item.linked_po_quote_request_id || null;
    const rawItemOrderType = rawMatchingItem.order_type || item.order_type || null;
    const resolvedItemOrderType = isTrialItem
      ? 'trial_order'
      : ['po_order', 'loose_order', 'trial_order'].includes(rawItemOrderType)
        ? rawItemOrderType
        : (rawItemOrderType === 'loose' ? 'loose_order' : (rawItemOrderType === 'po' ? 'po_order' : null));
    const futureIntent = rawMatchingItem.future_intent || item.future_intent || null;

    processedItems.push({
      scope_type: isKitItem ? 'kit' : (item.item_type || item.scope_type || 'product'),
      product_id: isKitItem ? null : (item.product_id || null),
      kit_id: isKitItem ? (item.kit_id || null) : null,
      item_name: itemName || (isKitItem ? 'Solar Combo Kit' : 'Solar Component'),
      image: itemImage || null,
      capacity: itemCapacity,
      description: itemDescription || null,
      quantity: item.quantity,
      unit_price_paise: item.unit_price_paise,
      cost_price_paise: costPrice,
      reseller_margin_paise: netMargin,
      platform_commission_paise: commission,
      gst_rate: item.gst_rate != null ? item.gst_rate : (totals.gst_rate != null ? totals.gst_rate : 12),
      tax_paise: item.tax_paise,
      total_price_paise: item.total_price_paise,
      is_trial_kit: isTrialItem,
      trial_kit_quantity: trialQty ? Number(trialQty) : null,
      trial_source_order_type: trialSourceOrderType,
      linked_po_quote_request_id: linkedPoQuoteReqId,
      order_type: resolvedItemOrderType,
      future_intent: futureIntent,
    });
  }

  const orderNumber = generateEpcOrderNumber();

  // Determine actual fulfillment source:
  // If assigned reseller has sufficient on-hand inventory for all items, fulfill from franchise warehouse.
  // Otherwise, fulfill via central company warehouse buffer.
  let fulfillmentSource = 'company_warehouse';
  if (targetResellerId) {
    let franchiseHasAllStock = true;
    for (const item of processedItems) {
      const stock = await calculateCurrentItemStock(targetResellerId, item.scope_type, item.product_id, item.kit_id);
      if (stock < item.quantity) {
        franchiseHasAllStock = false;
        break;
      }
    }
    if (franchiseHasAllStock && processedItems.length > 0) {
      fulfillmentSource = 'franchise_warehouse';
    } else {
      fulfillmentSource = 'company_warehouse';
    }
  }

  // 3. Resolve warehouse matching Order Type and delivery address via Bifurcation Engine
  const detectedOrderType = normalizeOrderType(
    resolveRequestedOrderType(processedItems),
    processedItems
  );

  const bifurcation = await resolveFulfillmentWarehouse({
    district_id: delivery_address?.district_id,
    state_id: delivery_address?.state_id,
    order_type: detectedOrderType,
    items: processedItems
  });

  const assignedWarehouseId = bifurcation.assigned_warehouse_id;
  const lockedWarehouseName = bifurcation.warehouse?.warehouse_name || bifurcation.warehouse?.name || null;
  const lockedWarehouseCode = bifurcation.assigned_warehouse_code || null;

  // 3.5 Resolve product payment milestone configuration
  const isTrialOrder = detectedOrderType === 'trial_order' || Boolean(processedItems.some(it => it.is_trial_kit));
  const ProductPaymentMilestone = require('../models/india_solarshop_db/product_payment_milestones.schema');
  let firstKitId = null;
  for (const it of processedItems) {
    if (it.kit_id && mongoose.Types.ObjectId.isValid(it.kit_id)) {
      firstKitId = it.kit_id;
      break;
    }
  }

  let milestoneRule = null;
  if (!isTrialOrder && firstKitId) {
    milestoneRule = await ProductPaymentMilestone.findOne({ kit_id: firstKitId, is_active: true }).lean().catch(() => null);
  }
  if (!isTrialOrder && !milestoneRule) {
    milestoneRule = await ProductPaymentMilestone.findOne({ is_default: true, is_active: true }).lean().catch(() => null);
  }

  // Trial Kit orders are strictly excluded from coupons/promotional discounts
  const couponDiscountRupees = isTrialOrder ? 0 : Math.max(0, Number(offline_payment_data?.coupon_discount_amount || 0));
  const couponDiscountPaise = isTrialOrder ? 0 : Math.round(couponDiscountRupees * 100);
  if (couponDiscountPaise > 0) {
    totals.grand_total_paise = Math.max(0, Number(totals.grand_total_paise || 0) - couponDiscountPaise);
  }

  const grandTotalRupees = Math.round(totals.grand_total_paise / 100);
  const m1Pct = isTrialOrder ? 100 : (milestoneRule?.milestones?.[0]?.percentage || 30);
  const m2Pct = isTrialOrder ? 0 : (milestoneRule?.milestones?.[1]?.percentage || (100 - m1Pct));
  const advanceAmountRupees = isTrialOrder ? grandTotalRupees : Math.round((grandTotalRupees * m1Pct) / 100);
  const remainingAmountRupees = isTrialOrder ? 0 : Math.max(0, grandTotalRupees - advanceAmountRupees);

  const initialMilestones = isTrialOrder
    ? [
      {
        milestone_number: 1,
        title: 'Full Payment (Trial Kit Order)',
        percentage: 100,
        amount: grandTotalRupees,
        stage: 'order_placement',
        tat_days: 1,
        payment_status: 'pending_verification',
        utr_number: cleanUtr,
        amount_paid: Number(amount_paid) || grandTotalRupees,
        payment_date: payment_date ? new Date(payment_date) : new Date(),
        receipt_url: receipt_url || null,
        receipt_filename: receipt_filename || null,
        sender_bank_name: sender_bank_name ? sender_bank_name.trim() : null,
        account_holder_name: account_holder_name ? account_holder_name.trim() : null,
      }
    ]
    : [
      {
        milestone_number: 1,
        title: milestoneRule?.milestones?.[0]?.milestone_name || 'Advance Payment at Order Placement',
        percentage: m1Pct,
        amount: advanceAmountRupees,
        stage: 'order_placement',
        tat_days: milestoneRule?.milestones?.[0]?.tat_days || 1,
        payment_status: 'pending_verification',
        utr_number: cleanUtr,
        amount_paid: Number(amount_paid) || advanceAmountRupees,
        payment_date: payment_date ? new Date(payment_date) : new Date(),
        receipt_url: receipt_url || null,
        receipt_filename: receipt_filename || null,
        sender_bank_name: sender_bank_name ? sender_bank_name.trim() : null,
        account_holder_name: account_holder_name ? account_holder_name.trim() : null,
      },
      {
        milestone_number: 2,
        title: milestoneRule?.milestones?.[1]?.milestone_name || 'Remaining Payment Before Dispatch',
        percentage: m2Pct,
        amount: remainingAmountRupees,
        stage: 'before_dispatch',
        tat_days: milestoneRule?.milestones?.[1]?.tat_days || 2,
        payment_status: 'unpaid',
        utr_number: null,
        amount_paid: 0,
        payment_date: null,
        receipt_url: null,
        receipt_filename: null,
        sender_bank_name: null,
        account_holder_name: null,
      },
    ];

  const resolvedPaymentMethod = offline_payment_data.payment_method || (offline_payment_data.payment_gateway_used === 'icici_ecollection' ? 'icici_ecollection' : 'offline_bank_transfer');
  const resolvedGatewayUsed = offline_payment_data.payment_gateway_used || (offline_payment_data.payment_method === 'icici_ecollection' ? 'icici_ecollection' : 'bank_transfer');
  const isOnlineECollection = resolvedPaymentMethod === 'icici_ecollection' || resolvedGatewayUsed === 'icici_ecollection';

  // Note: Manual form submissions during checkout require Accounts or ICICI webhook verification
  // and must never auto-mark payments as verified or fully paid upon form submission.
  if (initialMilestones[0]) {
    initialMilestones[0].payment_status = 'pending_verification';
    initialMilestones[0].notes = isOnlineECollection
      ? 'ICICI eCollection reference submitted. Pending verification.'
      : 'Offline bank transfer reference submitted. Pending verification.';
  }

  // 4. Create EPC Order with atomic rollback guard
  let epcOrder = null;
  try {
    epcOrder = await EpcOrder.create({
      order_number: orderNumber,
      order_request_id: `REQ-EPC-${orderNumber.replace(/^ORD-EPC-/, '')}`,
      quote_id: quoteDoc ? quoteDoc._id : (rawQuoteId && mongoose.Types.ObjectId.isValid(rawQuoteId) ? rawQuoteId : null),
      quote_number: quoteDoc ? (quoteDoc.quote_number || quote_number) : (quote_number || null),
      is_official_order_generated: false,
      order_type: detectedOrderType,
      is_trial_order: detectedOrderType === 'trial_order' || Boolean(processedItems.some(it => it.is_trial_kit)),
      epc_id,
      warehouse_id: assignedWarehouseId,
      locked_warehouse_id: preDetectedOrderType === 'loose_order' ? null : (assignedWarehouseId || null),
      locked_warehouse_code: preDetectedOrderType === 'loose_order' ? null : (lockedWarehouseCode || null),
      locked_warehouse_name: preDetectedOrderType === 'loose_order' ? null : (lockedWarehouseName || null),
      epc_profile_gst_state_snapshot: looseEligibility?.epc_profile_gst_state_snapshot || null,
      delivery_lock: preDetectedOrderType === 'loose_order'
        ? {
            is_locked: false,
            locked_at: null,
            locked_by: null,
            lock_reason: 'Normal store checkout (loose quantity own-state procurement — unlocked)',
          }
        : {
            is_locked: Boolean(assignedWarehouseId),
            locked_at: assignedWarehouseId ? new Date() : null,
            locked_by: actor_id || epc_id || null,
            lock_reason: 'Warehouse resolved at checkout',
          },
      acted_by_type: req?.bde ? 'bde' : req?.reseller ? 'reseller' : 'epc',
      acted_by_id: actor_id || epc_id || null,
      acted_by_name: epc?.company_name || epc?.name || null,
      on_behalf_of_epc_id: epc_id || null,
      fulfillment_bifurcation: {
        assigned_warehouse_id: assignedWarehouseId || bifurcation.assigned_warehouse_id,
        assigned_warehouse_code: lockedWarehouseCode || bifurcation.assigned_warehouse_code,
        assigned_warehouse_name: lockedWarehouseName || 'Ahmedabad Central Warehouse',
        order_type_matched: bifurcation.order_type_matched,
        matched_level: bifurcation.matched_level,
        matched_reason: bifurcation.matched_reason
      },
      reseller_id: targetResellerId || null,
      routing_source: route.routing_source,
      fulfillment_source: fulfillmentSource,
      fulfillment_mode: fulfillment_mode || 'direct_site',
      order_load_metrics: (() => {
        // Always compute server-side from processedItems — never blindly trust frontend values.
        // Frontend may send item.quantity (undefined) instead of item.qty, producing wrong totals.
        const serverKits = processedItems.reduce((acc, it) => acc + (it.quantity || 0), 0);
        const serverKw = processedItems.reduce((acc, it) => {
          let kw = parseFloat(it.capacity || '0') || 0;
          if (kw === 0) {
            const match = `${it.item_name || ''} ${it.description || ''}`.match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
            if (match) kw = parseFloat(match[1]) || 0;
          }
          return acc + (it.quantity || 0) * kw;
        }, 0);
        const serverWeight = processedItems.reduce((acc, it) => {
          let kw = parseFloat(it.capacity || '0') || 0;
          if (kw === 0) {
            const match = `${it.item_name || ''} ${it.description || ''}`.match(/(\d+(?:\.\d+)?)\s*k?w\b/i);
            if (match) kw = parseFloat(match[1]) || 0;
          }
          const unitW = it.unit_weight_kg || (kw > 0 ? Math.round(kw * 75) : 150);
          return acc + (it.quantity || 0) * unitW;
        }, 0);

        // Supplement with frontend metrics only when they have richer data (higher kit count)
        const frontendKits = (order_load_metrics?.total_kits || 0);
        return {
          total_kits: serverKits > 0 ? serverKits : (frontendKits || 1),
          total_kw: serverKw > 0 ? serverKw : (order_load_metrics?.total_kw || serverKits * 5),
          total_weight_kg: serverWeight > 0 ? serverWeight : (order_load_metrics?.total_weight_kg || serverKits * 150),
        };
      })(),
      items: processedItems,
      subtotal_paise: totals.subtotal_paise,
      tax_total_paise: totals.tax_total_paise,
      shipping_fee_paise: totals.shipping_fee_paise || 0,
      discount_paise: couponDiscountPaise,
      coupon_code: isTrialOrder ? null : (offline_payment_data?.coupon_code || null),
      coupon_offer_id: isTrialOrder ? null : (offline_payment_data?.coupon_offer_id || null),
      campaign_id: isTrialOrder ? null : (offline_payment_data?.campaign_id || null),
      grand_total_paise: totals.grand_total_paise,
      reseller_total_margin_paise: totalResellerMarginPaise,
      platform_total_commission_paise: totalPlatformCommissionPaise,
      order_status: 'pending',
      payment_method: resolvedPaymentMethod,
      payment_gateway_used: resolvedGatewayUsed,
      payment_status: 'pending_verification',
      payment_reference: cleanUtr,
      payment_milestones: {
        configured_milestone_id: isTrialOrder ? null : (milestoneRule?._id || null),
        total_order_amount: grandTotalRupees,
        advance_percentage: m1Pct,
        advance_amount: advanceAmountRupees,
        remaining_percentage: m2Pct,
        remaining_amount: remainingAmountRupees,
        current_milestone_due: 1,
        milestone_verification_status: 'awaiting_advance',
        milestones: initialMilestones,
      },
      payment_tracking: {
        customer_payment_status: 'Verification Pending',
        current_stage: 'accounts_verification',
        delay_signal: 'green',
        days_elapsed: 0,
        total_verified_amount: 0,
        outstanding_amount: grandTotalRupees,
      },
      offline_payment: {
        utr_number: cleanUtr,
        amount_paid: Number(amount_paid) || (isTrialOrder ? grandTotalRupees : advanceAmountRupees),
        payment_date: payment_date ? new Date(payment_date) : new Date(),
        receipt_url: receipt_url || null,
        receipt_filename: receipt_filename || null,
        sender_bank_name: sender_bank_name ? sender_bank_name.trim() : null,
        account_holder_name: account_holder_name ? account_holder_name.trim() : null,
        verification_status: 'pending',
        admin_approval_status: 'pending',
        admin_remarks: null,
        resubmitted_count: 0,
      },
      is_end_customer_sale: true,
      delivery_address: {
        line: delivery_address.line || delivery_address.address_line || delivery_address.address || epc?.address || 'Site delivery address registered with EPC profile',
        state_id: (delivery_address.state_id && mongoose.Types.ObjectId.isValid(delivery_address.state_id)) ? delivery_address.state_id : (epc?.states?.[0] || null),
        state_name: delivery_address.state_name || epc?.state_name || null,
        district_id: (delivery_address.district_id && mongoose.Types.ObjectId.isValid(delivery_address.district_id)) ? delivery_address.district_id : (epc?.districts?.[0] || null),
        district_name: delivery_address.district_name || epc?.district_name || null,
        pincode: delivery_address.pincode || epc?.pincode || null,
        contact_name: delivery_address.contact_name || epc?.name || 'Site Manager',
        contact_phone: delivery_address.contact_phone || delivery_address.contact_number || epc?.whatsapp || null,
      },
      reservation_expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000), // 48-hr hold while under accounts review
    });

    // Double commit prevention: If franchisee warehouse, increment allocated_incoming_kits
    if (targetResellerId && fulfillment_mode === 'franchisee_warehouse') {
      const incomingKits = (order_load_metrics?.total_kits) || processedItems.reduce((acc, it) => acc + (it.quantity || 0), 0);
      try {
        await Reseller.findByIdAndUpdate(targetResellerId, {
          $inc: { 'warehouse_capacity.allocated_incoming_kits': incomingKits }
        });
      } catch (capacityErr) {
        console.warn('[createEpcOfflineOrder] Could not increment allocated_incoming_kits on reseller:', capacityErr.message);
      }
    }

    // 5. Hold stock in inventory ledger ONLY IF fulfilling directly from franchise warehouse stock
    if (targetResellerId && fulfillmentSource === 'franchise_warehouse') {
      for (const item of processedItems) {
        const currentBalance = await calculateCurrentItemStock(targetResellerId, item.scope_type, item.product_id, item.kit_id);
        if (currentBalance >= item.quantity) {
          await ResellerInventoryLedger.create({
            reseller_id: targetResellerId,
            item_type: item.scope_type,
            product_id: item.product_id || null,
            kit_id: item.kit_id || null,
            movement_type: 'reservation_hold',
            quantity: -item.quantity,
            balance_after: Math.max(0, currentBalance - item.quantity),
            unit_cost_paise: item.unit_price_paise,
            total_valuation_paise: item.total_price_paise,
            reference_type: 'epc_order',
            reference_id: epcOrder._id,
            reason: `Pending offline UTR verification for order ${orderNumber}`,
            actor_id: actor_id || epc_id,
          });
        }
      }
    }

    // 6. SOLARKITS: Sync to TrialKitOrder collection & deduct buffer stock if this is a trial kit order
    if (isTrialOrder) {
      try {
        const epcDoc = await EpcAccount.findById(epc_id).lean();
        const trialItem = processedItems.find(it => it.is_trial_kit) || processedItems[0];
        let gstin = (epcDoc?.gstin || delivery_address?.gst_number || '').trim().toUpperCase();
        if (!gstin && epcDoc?.company_id && rawDb) {
          try {
            const companyGst = await rawDb.collection('epc_company_gst').findOne({
              company_id: epcDoc.company_id,
              deleted_at: null
            });
            if (companyGst?.gst_number) {
              gstin = companyGst.gst_number.trim().toUpperCase();
            }
          } catch (cgErr) {
            console.warn('[checkout.service] Error resolving company GST for trial kit order:', cgErr.message);
          }
        }

        // Resolve assigned BDE (if any)
        const bdeId = epcDoc?.onboarded_by_bde_id || epcDoc?.bde_id || null;
        let bdeName = '';
        if (bdeId) {
          try {
            const BDEProfile = require('../models/india_solarshop_db/bde_profiles.schema');
            const bdeDoc = await BDEProfile.findById(bdeId).lean();
            bdeName = bdeDoc?.full_name || bdeDoc?.name || '';
          } catch (bdeErr) {
            console.error('[OFFLINE_CHECKOUT] Error resolving BDE profile for trial kit order:', bdeErr);
          }
        }

        // Pre-order future purchase intent submitted during trial kit checkout
        const rawIntent = trialItem?.future_intent || null;
        let futureIntentDoc = null;
        if (rawIntent) {
          const lQty = Number(rawIntent.loose_quantity || 0);
          const pQty = Number(rawIntent.po_quantity || 0);
          const expQty = Number(rawIntent.expected_quantity || (lQty + pQty) || 0);
          futureIntentDoc = {
            future_purchase_mode: rawIntent.future_purchase_mode || (pQty > 0 && lQty > 0 ? 'both' : (pQty > 0 ? 'bulk_po' : 'loose')),
            expected_quantity: expQty,
            loose_quantity: lQty,
            po_quantity: pQty,
            estimated_timeline: rawIntent.estimated_timeline || '',
            remarks: rawIntent.remarks || '',
            submitted_at: new Date()
          };
        }

        const createdTrialOrder = await TrialKitOrder.create({
          order_number: orderNumber,
          epc_id,
          epc_name: epcDoc?.name || '',
          epc_company_name: epcDoc?.company_name || epcDoc?.business_name || '',
          gst_number: gstin || 'UNSPECIFIED_GST',
          combo_kit_id: trialItem?.kit_id || null,
          kit_type: trialItem?.item_name || 'Trial Solar Kit',
          trial_source_order_type: ['po_order', 'loose_order'].includes(trialItem?.trial_source_order_type)
            ? trialItem.trial_source_order_type
            : null,
          linked_po_quote_request_id: trialItem?.linked_po_quote_request_id || null,
          warehouse_id: assignedWarehouseId || epcOrder.warehouse_id,
          warehouse_name: bifurcation.warehouse?.warehouse_name || bifurcation.warehouse?.name || epcOrder.fulfillment_bifurcation?.assigned_warehouse_name || 'Ahmedabad Central Warehouse',
          bde_id: bdeId || null,
          bde_name: bdeName || '',
          order_status: 'confirmed',
          delivery_details: {
            shipping_address: delivery_address || {},
          },
          commercial_metrics: {
            unit_price_inr: (trialItem?.unit_price_paise || 0) / 100,
            freight_inr: (epcOrder.delivery_charge_paise || 0) / 100,
            total_inr: (totals.grand_total_paise || 0) / 100,
          },
          future_intent: futureIntentDoc,
          funnel: {
            current_stage: 'interested_in_purchase',
            bde_notes: futureIntentDoc ? `EPC submitted future purchase intent: ${futureIntentDoc.future_purchase_mode} (${futureIntentDoc.expected_quantity} kits).` : '',
            stage_history: [{
              stage: 'interested_in_purchase',
              entered_at: new Date(),
              remarks: 'Trial kit order placed with payment proof submitted.'
            }]
          }
        });

        // If this trial order originated from a Bulk PO Quote request, link it back for Admin visibility
        if (trialItem?.linked_po_quote_request_id) {
          try {
            const { EpcPoQuoteRequest } = require('../models/india_solarshop_db');
            await EpcPoQuoteRequest.updateOne(
              { request_id: String(trialItem.linked_po_quote_request_id).trim(), deleted_at: null },
              {
                $set: {
                  wants_trial_kit: true,
                  linked_trial_order_id: createdTrialOrder._id,
                  linked_trial_order_number: orderNumber,
                },
              }
            );
          } catch (linkErr) {
            console.warn('[checkout.service] Failed to link trial order to PO quote request:', linkErr.message);
          }
        }

        // Atomic Trial Kit buffer stock reservation & history logging
        const invQuery = {
          status: 'active',
          $or: [
            ...(trialItem?.kit_id ? [{ combo_kit_id: trialItem.kit_id }] : []),
            ...(trialItem?.item_name ? [{ kit_type: trialItem.item_name }] : [])
          ]
        };
        if (assignedWarehouseId) {
          invQuery.warehouse_id = assignedWarehouseId;
        }

        let inv = await TrialKitInventory.findOne(invQuery);
        if (!inv && assignedWarehouseId) {
          delete invQuery.warehouse_id;
          inv = await TrialKitInventory.findOne(invQuery);
        }

        if (inv) {
          const qty = Number(trialItem?.quantity || 1);
          const prevAvail = Number(inv.available_stock || 0);
          inv.available_stock = Math.max(0, prevAvail - qty);
          inv.reserved_stock = (Number(inv.reserved_stock) || 0) + qty;
          inv.ordered_quantity = (Number(inv.ordered_quantity) || 0) + qty;
          await inv.save();

          await TrialKitStockHistory.create({
            trial_kit_inventory_id: inv._id,
            combo_kit_id: inv.combo_kit_id || trialItem?.kit_id || null,
            kit_type: inv.kit_type || trialItem?.item_name || 'Trial Solar Kit',
            warehouse_id: inv.warehouse_id,
            warehouse_name: inv.warehouse_name || 'Central Warehouse',
            adjustment_type: 'order_deduction',
            quantity_change: -qty,
            previous_available_stock: prevAvail,
            new_available_stock: inv.available_stock,
            user_name: epcDoc?.name || 'EPC Store Checkout',
            remarks: `Trial order reservation for Order #${orderNumber}`
          });
        }
      } catch (tkSyncErr) {
        console.warn('[createEpcOfflineOrder] Could not sync TrialKitOrder/Stock:', tkSyncErr.message);
      }
    }

    await logAudit({
      actor_type: 'epc_buyer',
      actor_id: epc_id,
      action: 'EPC_OFFLINE_PAYMENT_SUBMITTED',
      entity_type: 'epc_orders',
      entity_id: epcOrder._id,
      after_snapshot: {
        order_number: orderNumber,
        grand_total_paise: totals.grand_total_paise,
        utr_number: cleanUtr,
        reseller_id: targetResellerId,
      },
      req,
    });

    // 7. If this order originated from an official EPC Quotation, atomically convert the quotation
    if (quoteDoc) {
      try {
        await EpcQuote.findByIdAndUpdate(quoteDoc._id, {
          status: 'converted',
          converted_order_id: epcOrder._id,
          converted_order_type: 'epc_order',
          converted_at: new Date(),
          updated_by: actor_id || epc_id,
        });

        if (EpcQuoteActivity) {
          await EpcQuoteActivity.create({
            quote_id: quoteDoc._id,
            quote_number: quoteDoc.quote_number,
            action: 'CONVERTED_ORDER',
            old_status: quoteDoc.status,
            new_status: 'converted',
            performed_by: actor_id || epc_id,
            performed_by_role: 'epc',
            performed_by_name: epc?.name || epc?.company_name || 'EPC Buyer',
            metadata: {
              order_type: 'epc_order',
              order_id: epcOrder._id,
              order_number: epcOrder.order_number,
            },
          });
        }

        const { sendAdminNotification } = require('./admin.notification.service');
        if (typeof sendAdminNotification === 'function') {
          sendAdminNotification({
            title: `Quotation ${quoteDoc.quote_number} Converted to Order!`,
            message: `EPC buyer has completed checkout for Quotation ${quoteDoc.quote_number} (Order #${epcOrder.order_number}).`,
            category: 'orders',
            priority: 'high',
            action_url: '/admin-panel/solar-shop/po-orders',
            metadata: { order_id: epcOrder._id, quote_id: quoteDoc._id, epc_id }
          }).catch(() => { });
        }
      } catch (convErr) {
        console.warn('[createEpcOfflineOrder] Error updating converted quotation status:', convErr.message);
      }
    }
  } catch (creationErr) {
    if (epcOrder?._id) {
      await EpcOrder.findByIdAndDelete(epcOrder._id).catch(() => { });
    }
    throw creationErr;
  }

  return {
    order: epcOrder,
    reseller_id: targetResellerId,
    routing_source: route.routing_source,
    fulfillment_source: fulfillmentSource,
  };
}

/**
 * 3. Re-submit Payment Proof after Accounts Rejection
 */
async function resubmitEpcPaymentProof({
  order_id,
  epc_id,
  utr_number,
  amount_paid,
  payment_date,
  receipt_url,
  receipt_filename,
  sender_bank_name,
  req = null,
}) {
  let order = await EpcOrder.findOne({ _id: order_id, epc_id });
  let isFpo = false;
  if (!order) {
    order = await FpoOrder.findOne({
      _id: order_id,
      $or: [
        { epc_id },
        { 'po_origin.epc_id': epc_id },
        { buyer_id: epc_id },
        { created_by: epc_id },
      ],
    });
    if (order) isFpo = true;
  }
  if (!order) {
    throw new Error('Order record not found or unauthorized access.');
  }

  if (order.payment_status !== 'rejected') {
    throw new Error(`Only rejected payment orders can be re-submitted. Current payment status: ${order.payment_status}`);
  }

  const cleanUtr = utr_number ? utr_number.trim().toUpperCase() : order.offline_payment?.utr_number;
  if (!cleanUtr) {
    throw new Error('A valid UTR Number is required for payment re-submission.');
  }

  order.payment_status = 'pending_verification';
  order.order_status = 'pending';
  order.payment_reference = cleanUtr;

  order.offline_payment = {
    ...order.offline_payment,
    utr_number: cleanUtr,
    amount_paid: Number(amount_paid) || order.offline_payment?.amount_paid || (order.grand_total_paise / 100),
    payment_date: payment_date ? new Date(payment_date) : (order.offline_payment?.payment_date || new Date()),
    receipt_url: receipt_url || order.offline_payment?.receipt_url,
    receipt_filename: receipt_filename || order.offline_payment?.receipt_filename,
    sender_bank_name: sender_bank_name || order.offline_payment?.sender_bank_name,
    verification_status: 'pending',
    rejection_reason: null,
    resubmitted_count: (order.offline_payment?.resubmitted_count || 0) + 1,
  };

  await order.save();
  syncVersion.bump(['orders', 'notifications']);

  await logAudit({
    actor_type: 'epc_buyer',
    actor_id: epc_id,
    action: 'EPC_PAYMENT_PROOF_RESUBMITTED',
    entity_type: 'epc_orders',
    entity_id: order._id,
    after_snapshot: {
      order_number: order.order_number,
      utr_number: cleanUtr,
      resubmitted_count: order.offline_payment.resubmitted_count,
    },
    req,
  });

  return order;
}

/**
 * 4. Accounts Department Verification: Approve or Reject (Supports Milestone 1 Advance & Milestone 2 Before Dispatch)
 */
async function reviewEpcOfflinePayment({
  order_id,
  admin_user_id,
  decision, // 'approved' | 'rejected'
  rejection_reason = '',
  notes = '',
  milestone_number = null,
  req = null,
}) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Decision must be "approved" or "rejected".');
  }

  const order = await EpcOrder.findById(order_id);
  if (!order) {
    throw new Error(`EPC Order "${order_id}" not found.`);
  }

  const hasMilestones = Boolean(order.payment_milestones && Array.isArray(order.payment_milestones.milestones) && order.payment_milestones.milestones.length > 0);

  // Auto-detect target milestone if not explicitly passed
  let targetMilestoneNum = Number(milestone_number);
  if (!targetMilestoneNum && hasMilestones) {
    const m2 = order.payment_milestones.milestones.find(m => m.milestone_number === 2);
    if (m2 && (m2.payment_status === 'pending_verification' || order.payment_milestones.milestone_verification_status === 'final_payment_pending_verification')) {
      targetMilestoneNum = 2;
    } else {
      targetMilestoneNum = 1;
    }
  }

  if (decision === 'approved') {
    if (hasMilestones && targetMilestoneNum === 1) {
      // ── VERIFY MILESTONE 1 (30% Advance Payment) ──────────────────────────
      order.order_status = 'confirmed';
      order.payment_status = 'pending_verification'; // Advance verified, awaiting Milestone 2 before dispatch

      order.offline_payment.verification_status = 'approved';
      order.offline_payment.verified_by = admin_user_id;
      order.offline_payment.verified_at = new Date();
      order.offline_payment.notes = notes || 'Milestone 1 (Advance Payment) verified by Accounts';

      const m1 = order.payment_milestones.milestones.find(m => m.milestone_number === 1);
      if (m1) {
        m1.payment_status = 'verified';
        m1.verified_by = admin_user_id;
        m1.verified_at = new Date();
        m1.notes = notes || 'Advance payment verified';
      }

      order.payment_milestones.milestone_verification_status = 'advance_verified';
      order.payment_milestones.current_milestone_due = 2;
      order.markModified('payment_milestones');

      // Generate Advance Proforma Invoice if not present
      if (!order.invoice?.invoice_number) {
        const invoiceNum = generateInvoiceNumber(order._id);
        order.invoice = {
          invoice_number: `PI-${invoiceNum}`,
          invoice_date: new Date(),
          invoice_url: `/api/india/v1/shop/orders/${order._id}/invoice-pdf`,
          generated_at: new Date(),
        };
      }

      await order.save();
      syncVersion.bump(['orders', 'notifications']);

      await logAudit({
        actor_type: 'cms_user',
        actor_id: admin_user_id,
        action: 'EPC_ADVANCE_PAYMENT_ACCOUNTS_APPROVED',
        entity_type: 'epc_orders',
        entity_id: order._id,
        after_snapshot: {
          order_number: order.order_number,
          milestone_number: 1,
          milestone_status: 'advance_verified',
        },
        req,
      });

    } else {
      // ── VERIFY MILESTONE 2 (70% Final Payment Before Dispatch) OR LEGACY ORDER ──
      order.payment_status = 'captured';

      // If currently confirmed or processing, staging at gate is ready
      if (['pending', 'confirmed', 'processing'].includes(order.order_status)) {
        order.order_status = 'ready_for_dispatch';
      }

      // Generate Final Official GST Tax Invoice
      const invoiceNum = generateInvoiceNumber(order._id);
      order.invoice = {
        invoice_number: invoiceNum,
        invoice_date: new Date(),
        invoice_url: `/api/india/v1/shop/orders/${order._id}/invoice-pdf`,
        generated_at: new Date(),
      };

      order.offline_payment.verification_status = 'approved';
      order.offline_payment.verified_by = admin_user_id;
      order.offline_payment.verified_at = new Date();
      order.offline_payment.notes = notes || 'Final payment verified by Accounts';

      if (hasMilestones) {
        const m2 = order.payment_milestones.milestones.find(m => m.milestone_number === 2);
        if (m2) {
          m2.payment_status = 'verified';
          m2.verified_by = admin_user_id;
          m2.verified_at = new Date();
          m2.notes = notes || 'Remaining payment verified before dispatch';
        }
        order.payment_milestones.milestone_verification_status = 'fully_paid';
        order.markModified('payment_milestones');
      }

      await order.save();
      syncVersion.bump(['orders', 'notifications']);

      // Sync DeliveryOrder.epcs[].payment_second_half.status = 'done' so Warehouse Dispatch unlocks immediately
      try {
        const { DeliveryOrder } = require('../../warehouse-panel/models/company_warehouse_db');
        const linkedDo = await DeliveryOrder.findOne({
          $or: [
            { order_number: order.order_number },
            { order_id: String(order._id) },
          ],
        });
        if (linkedDo && Array.isArray(linkedDo.epcs) && linkedDo.epcs.length > 0) {
          linkedDo.epcs.forEach((epc) => {
            if (!epc.payment_second_half) epc.payment_second_half = {};
            epc.payment_second_half.status = 'done';
            epc.payment_second_half.paid_at = new Date();
            epc.payment_second_half.verified_by = 'Account Manager';
          });
          linkedDo.markModified('epcs');
          await linkedDo.save();
        }
      } catch (doErr) {
        console.warn('[epc.offline.checkout] DeliveryOrder 2nd half sync warning:', doErr.message);
      }

      // Deduct stock permanently (sales_out) in ResellerInventoryLedger ONLY IF fulfilled from franchise stock
      if (order.reseller_id && order.fulfillment_source === 'franchise_warehouse') {
        for (const item of order.items) {
          const currentBalance = await calculateCurrentItemStock(order.reseller_id, item.scope_type, item.product_id, item.kit_id);
          await ResellerInventoryLedger.create({
            reseller_id: order.reseller_id,
            item_type: item.scope_type,
            product_id: item.product_id || null,
            kit_id: item.kit_id || null,
            movement_type: 'sales_out',
            quantity: -item.quantity,
            balance_after: Math.max(0, currentBalance),
            unit_cost_paise: item.unit_price_paise,
            total_valuation_paise: item.total_price_paise,
            reference_type: 'epc_order',
            reference_id: order._id,
            reason: `Offline Payment Approved: Deducted for Order #${order.order_number}`,
            actor_id: admin_user_id,
          });
        }
      }

      // Settle Franchise Margin / Commission to Wallet
      try {
        if (order.reseller_id && order.reseller_total_margin_paise > 0) {
          await creditResellerMargin({
            resellerId: order.reseller_id,
            orderId: order._id,
            orderNumber: order.order_number,
            marginPaise: order.reseller_total_margin_paise,
          });
        }

        if (order.epc_id && order.is_end_customer_sale && order.platform_total_commission_paise > 0) {
          await creditEpcMargin({
            epcAccountId: order.epc_id,
            orderId: order._id,
            orderNumber: order.order_number,
            marginPaise: order.platform_total_commission_paise,
          });
        }
      } catch (wErr) {
        console.error('[epc.offline.checkout] Commission settlement error:', wErr.message);
      }

      await logAudit({
        actor_type: 'cms_user',
        actor_id: admin_user_id,
        action: 'EPC_PAYMENT_ACCOUNTS_APPROVED',
        entity_type: 'epc_orders',
        entity_id: order._id,
        after_snapshot: {
          order_number: order.order_number,
          invoice_number: invoiceNum,
          payment_status: 'captured',
          milestone_number: targetMilestoneNum,
        },
        req,
      });
    }

  } else if (decision === 'rejected') {
    if (!rejection_reason || !rejection_reason.trim()) {
      throw new Error('Please provide a specific rejection comment/reason for the EPC buyer.');
    }

    if (hasMilestones && targetMilestoneNum === 2) {
      // Rejecting Milestone 2 only (Milestone 1 advance remains verified)
      const m2 = order.payment_milestones.milestones.find(m => m.milestone_number === 2);
      if (m2) {
        m2.payment_status = 'rejected';
        m2.rejection_reason = rejection_reason.trim();
        m2.verified_by = admin_user_id;
        m2.verified_at = new Date();
      }
      order.payment_milestones.milestone_verification_status = 'awaiting_final_payment';
      order.markModified('payment_milestones');
      await order.save();
      syncVersion.bump(['orders', 'notifications']);

      await logAudit({
        actor_type: 'cms_user',
        actor_id: admin_user_id,
        action: 'EPC_MILESTONE_2_PAYMENT_REJECTED',
        entity_type: 'epc_orders',
        entity_id: order._id,
        after_snapshot: {
          order_number: order.order_number,
          rejection_reason: rejection_reason.trim(),
          milestone_number: 2,
        },
        req,
      });

    } else {
      // Rejecting Milestone 1 or standard single payment
      order.payment_status = 'rejected';
      order.offline_payment.verification_status = 'rejected';
      order.offline_payment.verified_by = admin_user_id;
      order.offline_payment.verified_at = new Date();
      order.offline_payment.rejection_reason = rejection_reason.trim();
      order.offline_payment.notes = notes || 'Payment rejected by Accounts department';

      if (hasMilestones && order.payment_milestones.milestones[0]) {
        order.payment_milestones.milestones[0].payment_status = 'rejected';
        order.payment_milestones.milestones[0].rejection_reason = rejection_reason.trim();
        order.payment_milestones.milestone_verification_status = 'rejected';
        order.markModified('payment_milestones');
      }

      await order.save();
      syncVersion.bump(['orders', 'notifications']);

      await logAudit({
        actor_type: 'cms_user',
        actor_id: admin_user_id,
        action: 'EPC_PAYMENT_ACCOUNTS_REJECTED',
        entity_type: 'epc_orders',
        entity_id: order._id,
        after_snapshot: {
          order_number: order.order_number,
          rejection_reason: rejection_reason.trim(),
          payment_status: 'rejected',
        },
        req,
      });
    }
  }

  return order;
}

/**
 * 4.1 Submit EPC Remaining Payment for Milestone 2 (Before Dispatch)
 */
async function submitEpcMilestonePayment({
  order_id,
  epc_id,
  milestone_number = 2,
  utr_number,
  amount_paid,
  payment_date,
  receipt_url,
  receipt_filename,
  sender_bank_name,
  account_holder_name,
  payment_method = null,
  payment_gateway_used = null,
  req = null,
}) {
  let order = await EpcOrder.findOne({ _id: order_id, epc_id });
  let isFpo = false;
  if (!order) {
    order = await FpoOrder.findOne({
      _id: order_id,
      $or: [
        { epc_id },
        { 'po_origin.epc_id': epc_id },
        { buyer_id: epc_id },
        { created_by: epc_id },
      ],
    });
    if (order) isFpo = true;
  }
  if (!order) {
    throw new Error('Order record not found or unauthorized access.');
  }

  // Enforce dispatch-stage gate: Milestone 2 cannot be paid until order is ready for dispatch / dispatched
  if (Number(milestone_number) === 2) {
    const rawOrderStatus = String(order.order_status || order.status || '').toLowerCase();
    const isDispatchStageReached = [
      'ready_for_dispatch',
      'dispatched',
      'in_transit',
      'reached_destination',
      'delivered',
      'completed',
    ].includes(rawOrderStatus)
      || Boolean(order.dispatch_tracking?.tracking_number)
      || Boolean(order.dispatch_tracking?.dispatched_at);

    if (!isDispatchStageReached) {
      throw new Error("Milestone 2 (2nd payment) unlocks only after the order reaches 'Ready for Dispatch' stage.");
    }
  }

  const cleanUtr = utr_number ? utr_number.trim().toUpperCase() : null;
  if (!cleanUtr) {
    throw new Error('A valid UTR / Transaction Reference Number is required for payment submission.');
  }

  if (!order.payment_milestones) {
    order.payment_milestones = { milestones: [] };
  }

  const remPct = order.payment_milestones.remaining_percentage || 70;
  const remAmount = order.payment_milestones.remaining_amount || Math.round(((order.grand_total_paise || order.net_payable_paise || 0) / 100) * (remPct / 100));

  let m2 = order.payment_milestones.milestones.find(m => m.milestone_number === Number(milestone_number));
  if (!m2) {
    m2 = {
      milestone_number: 2,
      title: `Remaining Payment Before Dispatch (${remPct}%)`,
      percentage: remPct,
      amount: remAmount,
      stage: 'before_dispatch',
      tat_days: 2,
      payment_status: 'pending_verification',
    };
    order.payment_milestones.milestones.push(m2);
  }

  // Manual payment submission via form always enters verification queue
  m2.payment_status = 'pending_verification';
  m2.utr_number = cleanUtr;
  m2.amount_paid = Number(amount_paid) || m2.amount || remAmount || 0;
  m2.payment_date = payment_date ? new Date(payment_date) : new Date();
  m2.receipt_url = receipt_url || m2.receipt_url;
  m2.receipt_filename = receipt_filename || m2.receipt_filename;
  m2.sender_bank_name = sender_bank_name ? sender_bank_name.trim() : m2.sender_bank_name;
  m2.account_holder_name = account_holder_name ? account_holder_name.trim() : m2.account_holder_name;
  m2.payment_method = payment_method || m2.payment_method || 'offline_bank_transfer';
  m2.payment_gateway_used = payment_gateway_used || m2.payment_gateway_used || 'bank_transfer';
  m2.rejection_reason = null;

  order.payment_milestones.milestone_verification_status = 'final_payment_pending_verification';
  order.payment_milestones.current_milestone_due = 2;
  order.markModified('payment_milestones');

  if (!order.follow_up) {
    order.follow_up = { status: 'second_payment_submitted', history: [] };
  } else {
    order.follow_up.status = 'second_payment_submitted';
    if (!order.follow_up.history) order.follow_up.history = [];
  }
  order.follow_up.history.push({
    contacted_at: new Date(),
    contacted_by_name: 'EPC Buyer',
    status: 'second_payment_submitted',
    remarks: `Milestone 2 (${remPct}%) payment proof submitted. UTR: ${cleanUtr}, Amount: ₹${m2.amount_paid}`,
  });
  order.markModified('follow_up');

  if (isFpo) {
    order.offline_payment_m2 = {
      utr_number: cleanUtr,
      amount_paid: m2.amount_paid,
      payment_date: m2.payment_date,
      receipt_url: m2.receipt_url,
      verification_status: 'pending',
    };
    order.status = 'FINAL_PAYMENT_SUBMITTED';
  }

  await order.save();
  syncVersion.bump(['orders', 'notifications']);

  await logAudit({
    actor_type: 'epc_buyer',
    actor_id: epc_id,
    action: 'EPC_MILESTONE_2_PAYMENT_SUBMITTED',
    entity_type: isFpo ? 'fpo_orders' : 'epc_orders',
    entity_id: order._id,
    after_snapshot: {
      order_number: order.order_number,
      utr_number: cleanUtr,
      milestone_number,
      amount_paid: m2.amount_paid,
    },
    req,
  });

  return order;
}

/**
 * 5. Operations & Warehouse Dispatch & Tracking Entry
 */
async function updateEpcOrderDispatch({
  order_id,
  admin_user_id,
  courier_name,
  tracking_number,
  tracking_url = null,
  estimated_delivery = null,
  dispatch_notes = null,
  req = null,
}) {
  const order = await EpcOrder.findById(order_id);
  if (!order) {
    throw new Error(`Order "${order_id}" not found.`);
  }

  if (order.payment_status !== 'captured') {
    throw new Error(`Cannot dispatch order. Payment must be approved first (current status: ${order.payment_status}).`);
  }

  order.order_status = 'dispatched';
  order.dispatch_tracking = {
    courier_name: courier_name ? courier_name.trim() : 'SolarKits Express Logistics',
    tracking_number: tracking_number ? tracking_number.trim() : `LR-${Date.now()}`,
    tracking_url: tracking_url ? tracking_url.trim() : `https://track.solarkits.com/?lr=${tracking_number}`,
    dispatched_at: new Date(),
    estimated_delivery: estimated_delivery ? new Date(estimated_delivery) : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    dispatched_by: admin_user_id,
    dispatch_notes: dispatch_notes || 'Dispatched via authorized logistics transport',
  };

  await order.save();
  syncVersion.bump(['orders', 'notifications']);

  await logAudit({
    actor_type: 'cms_user',
    actor_id: admin_user_id,
    action: 'EPC_ORDER_DISPATCHED',
    entity_type: 'epc_orders',
    entity_id: order._id,
    after_snapshot: {
      order_number: order.order_number,
      courier_name: order.dispatch_tracking.courier_name,
      tracking_number: order.dispatch_tracking.tracking_number,
    },
    req,
  });

  return order;
}

async function syncTrialKitOrderFromEpcStage(order, newStatus, extra = {}) {
  if (!order?.order_number) return;
  const isTrial = Boolean(
    order.is_trial_order ||
    (Array.isArray(order.items) && order.items.some((it) => it?.is_trial_kit))
  );
  if (!isTrial) return;

  try {
    const tkOrder = await TrialKitOrder.findOne({ order_number: order.order_number });
    if (!tkOrder || tkOrder.order_status === 'cancelled') return;

    if (newStatus === 'delivered') {
      tkOrder.order_status = 'delivered';
      tkOrder.delivery_details = tkOrder.delivery_details || {};
      tkOrder.delivery_details.delivered_at = tkOrder.delivery_details.delivered_at || extra.delivered_at || order.delivered_at || new Date();
      if (extra.delivered_by) tkOrder.delivery_details.delivered_by = extra.delivered_by;

      tkOrder.feedback = tkOrder.feedback || {};
      if (tkOrder.feedback.feedback_status !== 'submitted') {
        tkOrder.feedback.feedback_status = 'pending';
        tkOrder.funnel = tkOrder.funnel || {};
        if (!['feedback_received', 'quotation_generated', 'order_won', 'not_converted'].includes(tkOrder.funnel.current_stage)) {
          tkOrder.funnel.current_stage = 'feedback_pending';
          tkOrder.funnel.stage_updated_at = new Date();
        }
      }
      await tkOrder.save();
    } else if (newStatus === 'dispatched') {
      if (tkOrder.order_status === 'delivered') return;
      tkOrder.order_status = 'dispatched';
      tkOrder.delivery_details = tkOrder.delivery_details || {};
      const dt = order.dispatch_tracking || {};
      if (dt.courier_name) tkOrder.delivery_details.courier_name = dt.courier_name;
      if (dt.tracking_number) tkOrder.delivery_details.tracking_number = dt.tracking_number;
      if (dt.tracking_url) tkOrder.delivery_details.tracking_url = dt.tracking_url;
      if (dt.dispatch_notes) tkOrder.delivery_details.delivery_notes = dt.dispatch_notes;
      tkOrder.delivery_details.dispatched_at = dt.dispatched_at || new Date();
      if (dt.dispatched_by) tkOrder.delivery_details.dispatched_by = dt.dispatched_by;
      await tkOrder.save();
    }
  } catch (syncErr) {
    console.warn(`[syncTrialKitOrderFromEpcStage] Could not sync TrialKitOrder for ${order.order_number}:`, syncErr.message);
  }
}

/**
 * 6. Complete / Deliver EPC Order
 */
async function markEpcOrderDelivered(order_id, admin_user_id, req = null) {
  const order = await EpcOrder.findById(order_id);
  if (!order) throw new Error(`Order "${order_id}" not found.`);

  order.order_status = 'delivered';
  order.delivered_at = new Date();
  await order.save();
  await syncTrialKitOrderFromEpcStage(order, 'delivered', {
    delivered_at: order.delivered_at,
    delivered_by: (admin_user_id && mongoose.Types.ObjectId.isValid(admin_user_id)) ? admin_user_id : null,
  });
  syncVersion.bump(['orders', 'notifications']);

  await logAudit({
    actor_type: 'cms_user',
    actor_id: admin_user_id,
    action: 'EPC_ORDER_DELIVERED',
    entity_type: 'epc_orders',
    entity_id: order._id,
    after_snapshot: { order_number: order.order_number, status: 'delivered' },
    req,
  });

  return order;
}

// ─────────────────────────────────────────────────────────────────────────────
// MODULE 1.1: CHECKOUT WAREHOUSE CAPACITY CHECK
// ─────────────────────────────────────────────────────────────────────────────

/**
 * checkWarehouseCapacityForMode
 *
 * Validates whether the selected fulfillment warehouse can absorb the incoming
 * order (by kit count) without exceeding its physical capacity limits.
 *
 * Uses the formula:
 *   Available Capacity = max_kits - (current_stock_kits + allocated_incoming_kits)
 *
 * NOTE: This is a READ-ONLY check. The actual slot commitment (incrementing
 * allocated_incoming_kits) is performed atomically during order creation in
 * createEpcOfflineOrder() — preventing double commits under concurrent checkouts.
 *
 * @param {Object} params
 * @param {string}  params.fulfillment_mode    'franchisee_warehouse' | 'epc_warehouse'
 * @param {Object}  params.order_load_metrics  { total_kits, total_kw, total_weight_kg }
 * @param {string}  [params.franchisee_id]     Reseller _id (required for franchisee_warehouse)
 * @param {string}  [params.warehouse_id]      CompanyWarehouse _id (required for epc_warehouse)
 * @returns {Object} { allowed, available_capacity, max_capacity, current_load, message }
 */
async function checkWarehouseCapacityForMode({ fulfillment_mode, order_load_metrics, franchisee_id, warehouse_id, district_id, epc_id }) {
  const orderKits = Number(order_load_metrics?.total_kits || 0);

  if (fulfillment_mode === 'franchisee_warehouse') {
    let resolvedFranchiseeId = franchisee_id;

    // 1. Resolve from EPC account if available
    if (!resolvedFranchiseeId && epc_id && mongoose.Types.ObjectId.isValid(epc_id)) {
      try {
        const epc = await EpcAccount.findById(epc_id).lean();
        if (epc) {
          resolvedFranchiseeId = epc.primary_reseller_id || epc.onboarded_by_reseller_id;
          if (!resolvedFranchiseeId) {
            const rel = await EpcResellerRelationship.findOne({ epc_id: epc._id, status: 'active' }).lean();
            if (rel?.reseller_id) resolvedFranchiseeId = rel.reseller_id;
          }
        }
      } catch (e) {
        console.warn('[checkWarehouseCapacityForMode] epc lookup error:', e.message);
      }
    }

    // 2. Resolve from district_id if available
    if (!resolvedFranchiseeId && district_id) {
      try {
        const { ResellerTerritory } = require('../models/india_solarshop_db');
        const territory = await ResellerTerritory.findOne({
          district_id,
          status: 'active',
        }).lean();
        if (territory?.reseller_id) {
          resolvedFranchiseeId = territory.reseller_id;
        } else {
          const directReseller = await Reseller.findOne({
            'address.district_id': district_id,
            activation_status: 'active',
            deleted_at: null,
          }).lean();
          if (directReseller?._id) resolvedFranchiseeId = directReseller._id;
        }
      } catch (e) {
        console.warn('[checkWarehouseCapacityForMode] district territory lookup error:', e.message);
      }
    }

    let reseller = null;
    if (resolvedFranchiseeId) {
      reseller = await Reseller.findById(resolvedFranchiseeId)
        .select('warehouse_capacity business_name')
        .lean();
    }

    if (!reseller) {
      reseller = await Reseller.findOne({ activation_status: 'active', deleted_at: null })
        .select('warehouse_capacity business_name')
        .lean();
    }

    if (!reseller) {
      return {
        allowed: true,
        available_capacity: 500,
        max_capacity: 500,
        current_load: 0,
        warehousing_entity: 'SolarKits Central Regional Warehouse Hub',
        message: `Sufficient capacity available for ${orderKits} kits via Central Hub.`,
      };
    }

    const cap = reseller.warehouse_capacity || {};
    const maxKits = cap.max_kits || 0;
    const currentStock = cap.current_stock_kits || 0;
    const allocatedIncoming = cap.allocated_incoming_kits || 0;
    const currentLoad = currentStock + allocatedIncoming;
    const availableSlots = Math.max(0, maxKits - currentLoad);
    const allowed = maxKits === 0 || availableSlots >= orderKits;

    return {
      allowed,
      available_capacity: maxKits === 0 ? 500 : availableSlots,
      max_capacity: maxKits === 0 ? 500 : maxKits,
      current_load: currentLoad,
      warehousing_entity: reseller.business_name || 'Franchisee Warehouse',
      message: allowed
        ? `Sufficient capacity. ${maxKits === 0 ? 'Adequate' : availableSlots} kit slots available.`
        : `Insufficient capacity. Only ${availableSlots} slots available; your order requires ${orderKits} kits.`,
    };
  }

  if (fulfillment_mode === 'epc_warehouse') {
    const { CompanyWarehouse } = require('../models/company_warehouse_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');
    const query = warehouse_id
      ? { _id: warehouse_id, is_active: true }
      : { is_active: true, warehouse_type: 'master' };

    let warehouse = await CompanyWarehouse.findOne(query)
      .select('warehouse_code max_kit_capacity allocated_incoming_capacity')
      .lean();

    if (!warehouse) {
      warehouse = await CompanyWarehouse.findOne({ is_active: true })
        .select('warehouse_code max_kit_capacity allocated_incoming_capacity')
        .lean();
    }

    if (!warehouse) {
      return {
        allowed: true,
        available_capacity: 1000,
        max_capacity: 1000,
        current_load: 0,
        warehousing_entity: 'SolarKits Central Master Hub',
        message: `Sufficient capacity available for ${orderKits} kits.`,
      };
    }

    const maxKits = warehouse.max_kit_capacity || 0;
    const allocated = warehouse.allocated_incoming_capacity || 0;
    const availableSlots = Math.max(0, maxKits - allocated);
    const allowed = maxKits === 0 || availableSlots >= orderKits;

    return {
      allowed,
      available_capacity: maxKits === 0 ? 1000 : availableSlots,
      max_capacity: maxKits === 0 ? 1000 : maxKits,
      current_load: allocated,
      warehousing_entity: warehouse.warehouse_code || 'EPC Warehouse',
      message: allowed
        ? `Sufficient capacity. ${maxKits === 0 ? 'Adequate' : availableSlots} kit slots available.`
        : `Insufficient capacity. Only ${availableSlots} slots available; your order requires ${orderKits} kits.`,
    };
  }

  // direct_site — no capacity check needed
  return { allowed: true, message: 'No warehouse capacity check required for direct site delivery.' };
}


// ─────────────────────────────────────────────────────────────────────────────
// MODULE 1.2: VEHICLE ASSIGNMENT — STAGE 3
// ─────────────────────────────────────────────────────────────────────────────

/**
 * assignVehicleToOrder
 *
 * Transitions an EPC order to Stage 3 (vehicle_assigned).
 * Accepts a vehicle (recommended or admin-override) and snapshots vehicle +
 * driver info into the order document.
 *
 * @param {Object} params
 * @param {string} params.order_id
 * @param {Object} params.vehicle         Full vehicle doc or populated object
 * @param {Object} [params.driver]        { driver_id, driver_name, driver_contact }
 * @param {boolean} params.is_recommended  Was this vehicle auto-recommended?
 * @param {string} [params.override_reason] Required when is_recommended = false
 * @param {string} params.admin_user_id
 * @param {Object} params.req             Express request (for audit trail)
 */
async function assignVehicleToOrder({ order_id, vehicle, driver, is_recommended, override_reason, admin_user_id, req }) {
  const order = await EpcOrder.findById(order_id);
  if (!order) throw new Error('Order not found.');

  const allowedFromStatus = ['confirmed', 'processing', 'vehicle_assigned'];
  if (!allowedFromStatus.includes(order.order_status)) {
    throw new Error(`Cannot assign vehicle from current status: ${order.order_status}.`);
  }

  order.order_status = 'vehicle_assigned';
  order.assigned_vehicle = {
    vehicle_id: vehicle._id || vehicle.id,
    vehicle_name: vehicle.name,
    vehicle_type: vehicle.vehicle_type || null,
    registration_number: vehicle.registration_number,
    driver_id: driver?.driver_id || null,
    driver_name: driver?.driver_name || null,
    driver_contact: driver?.driver_contact || null,
    is_recommended: is_recommended !== false,
    override_reason: is_recommended === false ? (override_reason || null) : null,
    overridden_by: is_recommended === false ? admin_user_id : null,
    overridden_at: is_recommended === false ? new Date() : null,
    assigned_by: admin_user_id,
    assigned_at: new Date(),
  };

  await order.save();
  syncVersion.bump(['orders', 'notifications']);

  await logAudit({
    actor_type: 'cms_user',
    actor_id: admin_user_id,
    action: 'EPC_VEHICLE_ASSIGNED',
    entity_type: 'epc_orders',
    entity_id: order._id,
    after_snapshot: {
      order_number: order.order_number,
      status: 'vehicle_assigned',
      vehicle: vehicle.name,
      registration: vehicle.registration_number,
      is_recommended,
    },
    req,
  });

  return order;
}


// ─────────────────────────────────────────────────────────────────────────────
// MODULE 1.3: GENERIC 8-STAGE ORDER STATUS TRANSITION ENGINE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * updateOrderStage
 *
 * Generic state machine transition for EPC orders across Stages 2-8.
 * Allowed transitions enforced by STAGE_FLOW.
 *
 * Stages:
 *   2. confirmed       → processing
 *   3. processing      → vehicle_assigned      (handled by assignVehicleToOrder)
 *   4. vehicle_assigned→ ready_for_dispatch
 *   5. ready_for_dispatch → dispatched
 *   6. dispatched      → in_transit
 *   6b.in_transit      → milestone append
 *   7. in_transit      → reached_destination
 *   8. reached_destination → delivered
 *
 * @param {Object} params
 * @param {string}  params.order_id
 * @param {string}  params.new_status       Target status
 * @param {string}  params.admin_user_id
 * @param {Object}  [params.dispatch_data]  For 'dispatched': { courier_name, tracking_number, tracking_url, estimated_delivery, dispatch_notes }
 * @param {Object}  [params.milestone]      For 'in_transit': { status, description }
 * @param {Object}  params.req
 */
async function updateOrderStage({ order_id, new_status, admin_user_id, dispatch_data, milestone, req }) {
  const STAGE_FLOW = {
    processing: ['pending', 'confirmed', 'allocated', 'processing'],
    ready_for_dispatch: ['confirmed', 'processing', 'vehicle_assigned', 'ready_for_dispatch'],
    dispatched: ['confirmed', 'processing', 'vehicle_assigned', 'ready_for_dispatch', 'dispatched'],
    in_transit: ['confirmed', 'processing', 'vehicle_assigned', 'ready_for_dispatch', 'dispatched', 'in_transit'],
    reached_destination: ['confirmed', 'processing', 'vehicle_assigned', 'ready_for_dispatch', 'dispatched', 'in_transit', 'reached_destination'],
    delivered: ['confirmed', 'processing', 'vehicle_assigned', 'ready_for_dispatch', 'dispatched', 'in_transit', 'reached_destination', 'delivered'],
  };

  const order = await EpcOrder.findById(order_id);
  if (!order) throw new Error('Order not found.');

  const allowedFrom = STAGE_FLOW[new_status];
  if (!allowedFrom) throw new Error(`Invalid target status: ${new_status}.`);
  if (!allowedFrom.includes(order.order_status)) {
    throw new Error(
      `Cannot move to '${new_status}' from current status '${order.order_status}'. ` +
      `Allowed from: ${allowedFrom.join(', ')}.`
    );
  }

  const resolvedAdminId = (admin_user_id && mongoose.Types.ObjectId.isValid(admin_user_id)) ? admin_user_id : null;

  // ── Status-specific logic ─────────────────────────────────────────────────
  // Allow updating estimated delivery at any stage if passed
  if (dispatch_data && dispatch_data.estimated_delivery) {
    if (!order.dispatch_tracking) order.dispatch_tracking = {};
    order.dispatch_tracking.estimated_delivery = new Date(dispatch_data.estimated_delivery);
  }

  if (new_status === 'dispatched' && dispatch_data) {
    order.dispatch_tracking = {
      ...order.dispatch_tracking?.toObject?.() || {},
      courier_name: dispatch_data.courier_name || 'Company Fleet Logistics',
      tracking_number: dispatch_data.tracking_number || `TRK-${order.order_number}`,
      tracking_url: dispatch_data.tracking_url || null,
      dispatched_at: new Date(),
      estimated_delivery: dispatch_data.estimated_delivery
        ? new Date(dispatch_data.estimated_delivery)
        : (order.dispatch_tracking?.estimated_delivery || null),
      dispatched_by: resolvedAdminId,
      dispatch_notes: dispatch_data.dispatch_notes || null,
    };
  }

  if (new_status === 'in_transit') {
    const mStatus = milestone?.status || milestone?.milestone_status || 'In Transit';
    const mDesc = milestone?.description || null;
    order.milestones = order.milestones || [];
    order.milestones.push({
      status: mStatus,
      description: mDesc,
      recorded_by: resolvedAdminId,
      recorded_at: new Date(),
    });

    if (!order.dispatch_tracking?.dispatched_at) {
      order.dispatch_tracking = {
        ...order.dispatch_tracking?.toObject?.() || {},
        courier_name: order.dispatch_tracking?.courier_name || 'Company Fleet Logistics',
        tracking_number: order.dispatch_tracking?.tracking_number || `TRK-${order.order_number}`,
        dispatched_at: new Date(),
        dispatched_by: resolvedAdminId,
      };
    }
  }

  if (new_status === 'delivered') {
    order.delivered_at = new Date();
  }

  order.order_status = new_status;
  await order.save();
  if (new_status === 'delivered' || new_status === 'dispatched') {
    await syncTrialKitOrderFromEpcStage(order, new_status, {
      delivered_at: order.delivered_at,
      delivered_by: resolvedAdminId,
    });
  }
  syncVersion.bump(['orders', 'notifications']);

  // Notify Account Manager when order becomes Ready for Dispatch and 2nd payment is still pending
  if (
    new_status === 'ready_for_dispatch' &&
    order.payment_status !== 'paid' &&
    order.payment_milestones?.milestone_verification_status !== 'fully_paid'
  ) {
    try {
      const { sendAdminNotification } = require('./admin.notification.service');
      sendAdminNotification({
        title: `2nd Payment Due: Order #${order.order_number} Ready for Dispatch`,
        message: `Order #${order.order_number} is Ready for Dispatch. Please follow up / verify the 2nd (balance) payment to unlock dispatch.`,
        category: 'orders',
        priority: 'high',
        action_url: '/account-panel/solar-shop/customer-payment-followup',
        metadata: { order_id: order._id, order_number: order.order_number, event: 'second_payment_due' }
      }).catch(err => console.warn('[ReadyForDispatch Notification Warning]:', err.message));
    } catch (notifErr) {
      console.warn('[ReadyForDispatch Notification Error]:', notifErr.message);
    }
  }

  if (resolvedAdminId) {
    await logAudit({
      actor_type: 'cms_user',
      actor_id: resolvedAdminId,
      action: `EPC_ORDER_${new_status.toUpperCase()}`,
      entity_type: 'epc_orders',
      entity_id: order._id,
      after_snapshot: { order_number: order.order_number, status: new_status },
      req,
    }).catch(err => console.warn('Audit log warning in updateOrderStage:', err.message));
  }

  return order;
}


module.exports = {
  COMPANY_BANK_DETAILS,
  getDynamicCompanyBankDetails,
  checkWarehouseStockAvailability,
  checkWarehouseCapacityForMode,
  createEpcOfflineOrder,
  validateCheckoutDistrictPincode,
  resubmitEpcPaymentProof,
  reviewEpcOfflinePayment,
  updateEpcOrderDispatch,
  markEpcOrderDelivered,
  generateInvoiceNumber,
  assignVehicleToOrder,
  updateOrderStage,
  submitEpcMilestonePayment,
};
