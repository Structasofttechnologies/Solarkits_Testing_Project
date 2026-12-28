# SolarKits B2B Platform — Complete Pre-Live Feature-Wise Change Guide & Boss Approval Report

- **Report Date:** 27 December 2026
- **Branch:** `abhishek/solarkits-update` (at `HEAD 17ef8139`, aligned with `origin/main`)
- **Full Coverage Window:** 14 Dec 2026 – 27 Dec 2026 (Last Report Baseline `8f836796` → PR #74–#76 → Uncommitted Working Tree)
- **Prepared For:** Boss / Leadership Pre-Live Verification, Approval & Post-Release Root-Cause Reference
- **Status:** ⚠️ **Hold Until Pre-Live Blockers Are Fixed & Working Tree Is Committed**

---

## 1. Executive Summary & Git Diff Metrics

| Release Stage | Date Window | Scope | Files Changed | Added Lines | Removed Lines | Git Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **Stage 1: Baseline (Prev Report)** | 14 Dec – 23 Dec 2026 | PRs `#59 – #73` (`a0510e11~1..8f836796`) | 518 | +70,138 | -17,090 | Merged on `main` |
| **Stage 2: This Week's Merged PRs** | 24 Dec – 25 Dec 2026 | PRs `#74 – #76` (`8f836796..17ef8139`) | 128 | +15,986 | -1,873 | Merged on `main` |
| **Stage 3: Today / Working Tree** | 25 Dec – 27 Dec 2026 | 53 Modified + 21 New Code Files (+2 test PDFs) | 74 code | +12,808 | -2,265 | **UNCOMMITTED** |
| **Cumulative Committed (`main`)** | 14 Dec – 25 Dec 2026 | 57 commits (`a0510e11~1..HEAD`), 18 PRs | 613 unique* | +85,872 | -18,711 | Merged on `main` |

*\*Some files were modified across both Stage 1 and Stage 2, so cumulative unique committed files = 613. Stage 3 adds 5,525 insertions / 2,265 deletions in 53 tracked files + 7,283 lines across 21 brand-new untracked source files (plus 2 staging PDF uploads excluded from code count).*

### Critical Snapshot Before Going Live
- **18 PRs merged** since 14 Dec (3 new PRs `#74, #75, #76` landed after the 24 Dec Boss Approval Report).
- **13 detailed feature tracks (`F01`–`F13`)** covering Stage 2 + Stage 3 (plus recap of all 12 baseline topics from Stage 1).
- **12 live staging screenshots (`SS-01` to `SS-12`)** verified and mapped to exact features and risks.
- **2 Critical Pre-Live Blockers detected** (Dockerfile wrong frontend folder + `.gitignore` missing `public/uploads/`).

---

## 2. Critical Pre-Live Blockers & High-Priority Audit Findings

1. **CRITICAL — `Dockerfile` Builds Missing Old Folder (`supplier-panel-frontend/`):**
   - `Dockerfile` lines 83–91 run `COPY supplier-panel-frontend/...`, which **does NOT exist**.
   - The new Supplier & OEM Portal lives in `customer-apps/supplier-portal/` (running on `localhost:5181`).
   - **Impact:** Production Docker build will **fail immediately at Stage 9** unless updated to `customer-apps/supplier-portal/`.
2. **CRITICAL — Uncommitted Code & Binary Test PDFs Risk:**
   - 53 modified files + 21 new code files are **still uncommitted** in the working tree.
   - 2 staging test PDFs are sitting untracked inside `backend/solarkits-central-backend/public/uploads/oem_agreements/` (`oem_agr_1798364376060_296976346.pdf`, `oem_agr_1798364680233_324813126.pdf`).
   - `.gitignore` does **NOT** ignore `uploads`. **Fix:** Add `backend/solarkits-central-backend/public/uploads/` to `.gitignore`, configure persistent Docker volume/object storage for production OEM PDFs so files survive container restarts, and verify staging PDFs are not committed.
3. **HIGH — Dummy Test File Visible in Staging (`SS-08`):**
   - Agreement `OEM-AGR-2026-0001` shows signed PDF named **`TutorHub Phase 2 Batches, Attendance, Fees.pdf`** (unrelated test upload). Replace/clean staging test data before go-live demos or DB migration.
4. **HIGH — Previously "Paused on Hold" Fix Actually Merged in PR #74:**
   - The 24 Dec report listed *"Warehouse DeliveryOrder 50% balance auto-sync fix"* as paused on hold. Code audit confirms `syncLinkedDeliveryOrderSecondHalf()` **was committed** in PR #74 (`93f00a26`) inside `solarshop.accounts.handler.js`. Boss should explicitly approve this behavior.
5. **MEDIUM — Public QR Routes Have No Auth Gate:**
   - `GET /supplier-api/public/qr/:qrCode` and `POST /supplier-api/public/qr/:qrCode/ticket` are unauthenticated by design for customer QR scanning. Confirm rate limiting / spam protection before going live.
6. **MEDIUM — Central Lead DB Modal Displays Max 200 Rows (`SS-01` & `SS-03`):**
   - `CentralLeadDatabasePage.jsx` line 246 queries `limit: '200'`. Uttar Pradesh shows **8,823 total EPCs** on the left list while the modal displays **"Showing 200 matching records"**. Confirm whether `Download Excel` exports all 8,823 or only the fetched 200 rows.

---

## 3. End-to-End Business Flows

### Flow A — Supplier Onboarding → OEM Agreement → My Products → SKU Rates (`SS-05` to `SS-11`)
1. Admin (`Supplier & OEM Hub → Supplier Onboarding`) onboards Supplier with assigned Warehouses, Combo Kits, Products & Exact SKUs (`SS-09`).
2. Admin clicks **`Make OEM Partner`** → multi-PDF modal (`SS-10`): sets validity dates, covered SKUs (`6/6`), uploads up to 15 PDFs (20 MB each), clicks Save Draft or Save & Send.
3. Supplier (`localhost:5181 → Profile → 5. OEM Agreements`) downloads Admin PDF(s), signs & stamps, uploads signed PDF(s) (`SS-08`).
4. Admin (`OEM Agreements` tab) reviews sent vs signed PDFs (`SS-11`) → Approves → Supplier automatically receives **`Confirmed OEM Partner` badge** (`SS-07`, `SS-09`).
5. Supplier (`My Products`) ticks assigned Combo Kits / Categories / Sub-categories / Exact SKUs and saves (`SS-05`).
6. Supplier (`Rates & Capacity`) downloads pre-filled SKU template CSV or submits individual SKU rate + supply capacity + MOQ (`SS-06`) → Admin reviews against 3-tier live benchmark.

### Flow B — Procurement Batch PI ↔ Supplier PO ↔ 30% / 70% Payment Lock (`SS-12`)
1. EPC / Franchise Order passes **strict Admin Payment Approval** before entering `NewOrdersProcurement`.
2. Accounts generates **Batch Procurement Group (`#PG-2026-XXXX`)** with component PIs (Panels, Inverter, BOS Kit — `SS-12`).
3. Accounts pays **30% Advance** per component PI → Gate checks **ALL** component PIs in batch have 30% advance paid before transferring full order to Warehouse New Orders.
4. `piToPoSync.service.js` idempotently creates/links `PurchaseOrder` (`po_number = pi_number`) back onto `purchase_indents.po_id` (`getOrders()` also auto-backfills missing POs).
5. **70% Balance Payment Lock (`SS-12`):** Stays **`AWAITING PRODUCTION READY`** / **`🔒 Awaiting Supplier Ready`** until Supplier clicks **`Mark Ready to Dispatch`** (`ready_to_dispatch = true`).
6. Once unlocked, Accounts submits 70% Balance request → Admin approves → UTR recorded → Warehouse Inward Ready.

### Flow C — Dual Deduplication Rules (`SS-01` to `SS-04`)
- **EPC Marketing (`source_panel: 'epc_marketing'`):** State-wise unique — same EPC in same state deduplicated; same EPC in different states kept & auto-grouped into **`Multi-State EPCs`**. Excludes `source_panel: 'lead_marketing'`.
- **Lead Marketing (`source_panel: 'lead_marketing'`):** 1 DB record per lead — uploading existing lead to a new group merges group into existing doc; duplicate in same group skips.
- **Core Platform Onboarding (`epcDedup.util.js`):** Checks normalized email, phone variants (`+91`/`91`/`0`), and GSTIN across all 6 onboarding channels.

---

## 4. Feature-Wise Detailed Change Guide (`F01`–`F13`)

### F01 — Solar Store Multi-Language i18n Phase 2 (Phases 4A–4G)
- **Stage:** PR `#74` (`93f00a26`, 24 Dec) | **Risk:** `LOW`
- **What Changed:** 5-language support (`en, hi, gu, mr, te`) across Login/SignUp/ForgotPassword, EpcProfile, CustomComboKit, EpcCatalogue, BulkKits, BulkOrderCart, Lead Forms, Storefront modals, Policy pages, NotFoundPage & ComingSoon (`phase4a`–`phase4g`).
- **If Issue Occurs Tomorrow:** Check matching `src/i18n/locales/phase4*/<lang>.js` pack for missing/mismatched keys.

### F02 — Warehouse DeliveryOrder 2nd-Half Auto-Sync & Order UI Polish
- **Stage:** PR `#74` (`93f00a26`) & PR `#75` (`3982ae4a`, 25 Dec) | **Risk:** `HIGH`
- **What Changed:** Added `syncLinkedDeliveryOrderSecondHalf()` in `solarshop.accounts.handler.js` (previously marked paused on hold — now merged!). PR #75 mapped `in_production` to `PROCESSING` stage config in `ProjectOrderStatus.jsx`, fixed delivered completion badge & `login_title` in `hi.js`, updated `Header.jsx` & `EpcPoAllocations.jsx`.
- **If Issue Occurs Tomorrow:** Check `order_number` / `po_number` / `epc_id` matching inside `syncLinkedDeliveryOrderSecondHalf()`.

### F03 — Supplier & OEM Management Hub v1 + New Supplier Portal App (`:5181`)
- **Stage:** PR `#76` (`708563f6`, 25 Dec) | **Risk:** `CRITICAL` (Dockerfile blocker!)
- **What Changed:** Launched standalone `customer-apps/supplier-portal/`, 11 new management schemas, `supplier_mgmt.handler.js`, `supplier_portal.handler.js`, benchmark/demand/profitability services, `/supplier-api/admin/mgmt` mount, sync-version invalidation scopes, `SupplierOemManagementHub.jsx`, `Suppliers.jsx`, `SolarshopDashboard.jsx`.
- **If Issue Occurs Tomorrow:** Fix `Dockerfile` Stage 9 (`supplier-panel-frontend/` → `customer-apps/supplier-portal/`). Verify `VITE_API_URL` and `/supplier-api/` proxy.

### F04 — Marketing Automation Journeys & Lead-Marketing Panel Parity
- **Stage:** PR `#76` (`708563f6`, 25 Dec) | **Risk:** `MEDIUM`
- **What Changed:** Added `DEFAULT_AUTOMATION_RULES` in `purposeConfig.service.js`, `panelMode` isolation (`?panel=lead_marketing`), and `/lead-marketing-panel/automations` route inside Lead Marketing `Dashboard.jsx`.
- **If Issue Occurs Tomorrow:** Check `?panel=lead_marketing` query param & `panelMode` prop if rules cross-appear.

### F05 — OEM Partner Multi-PDF Agreements & Confirmed OEM Badge
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `HIGH` | **Screenshots:** `SS-07`–`SS-11`
- **What Changed:** New `oem_partner_agreements.schema.js`, `oem_agreement.handler.js` (multer, max 15 PDFs × 20 MB in `public/uploads/oem_agreements/`), `OemAgreementsTab.jsx`, `OemAgreementsPanel.jsx`, extended `supplier.schema.js`.
- **If Issue Occurs Tomorrow:** Ensure `public/uploads/` is in `.gitignore`, mounted as persistent volume/cloud storage, and remove `TutorHub...pdf` test file from staging.

### F06 — Plan A v4: Admin Onboarding, Cascading Catalog, My Products & SKU Rates
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `HIGH` | **Screenshots:** `SS-05`–`SS-07`
- **What Changed:** New `plan_v4.handler.js` (798 lines), `catalogCascade.handler.js` (575 lines, pure MongoDB aggregation), `SupplierV4Panels.jsx` (1,269 lines), refactored Supplier Portal `App.jsx` into `MyProductsAndRates.jsx` & `ProfileFactoryPanel.jsx`. Added SKU-wise rate card fields, CSV template/bulk import, 403 check on unassigned SKUs, 3-tier benchmark (`benchmark.service.js`), and 60s TTL cache (`warehouseLookup.service.js`).
- **If Issue Occurs Tomorrow:** Row 2 in `SS-06` is a legacy non-SKU rate (`—`); WH renames take up to 60s; 403 means SKU missing in `assigned_sku_ids`.

### F07 — Plan A Extensions: Service/QR Hub, Replacement Stock, Approvals, Invoices & TAT
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `MEDIUM`
- **What Changed:** 5 new schemas (`service_responsibility_config`, `oem_replacement_stock`, `product_qr_codes`, `commercial_approval`, `supplier_invoice`), extended `solarkits_service_tickets.schema.js`, `plan_a_ext.route.js`, `tatAlertRunner.service.js`, `demandHook.service.js` (wired into `epc.quotes.handler.js`), `PlanAExtensionsPanel.jsx` (17 total Hub tabs), plus 2 public QR routes.
- **If Issue Occurs Tomorrow:** Add rate limiting to `/supplier-api/public/qr/*`; use `POST /tat/run-check` to test TAT alerts.

### F08 — Procurement PI ↔ Supplier PO Auto-Sync & 70% Balance Dispatch Lock
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `HIGH` | **Screenshot:** `SS-12`
- **What Changed:** New `piToPoSync.service.js` (190 lines), `PurchaseIndent.schema.js` (`po_id, po_number, ready_to_dispatch, ready_to_dispatch_at` + indexes), parallel batch 30% advance gate (`procurement.handler.js`), `AWAITING PRODUCTION READY` / `🔒 Awaiting Supplier Ready` lock (`Payments.jsx`), strict approval gate (`accounts.handler.js` + `NewOrdersProcurement.jsx`), parallel UTR check (`paymentValidation.js`).
- **If Issue Occurs Tomorrow:** Check `purchase_indents.po_id`, `ready_to_dispatch === true`, and SKU mapping inside `piToPoSync.service.js`.

### F09 — Order Approvals Desk Split, Unified Loose Orders & Vehicle Assignment
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `HIGH`
- **What Changed:** Split `AdminOrderApprovalDashboard.jsx` (`epc_only` vs `supplier_only` at `/:countryName/supplier-payment-approvals`), newest-first sorting, aligned `awaiting_admin` tab counts (`solarshop.accounts.handler.js` + `AdminEpcOrders.jsx`), EPC Loose Order confirm & vehicle assign (`franchisee.po.service.js` + `reseller.checkout.handler.js` + `LooseOrders.jsx` UTR/receipt/milestone chips).
- **If Issue Occurs Tomorrow:** Check `milestone_number` (`m2Pending` vs `1`) & `reviewEpcOfflinePayment()` if EPC confirm in Loose Orders misfires.

### F10 — Central EPC Database: State-Wise Uniqueness & Multi-State Auto-Group
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `HIGH` | **Screenshots:** `SS-01`–`SS-04`
- **What Changed:** State-wise uniqueness & `getMultiStateEpcGroupSummary()` in `epcUnifiedCatalog.service.js`, `source_panel` on `LeadMaster.schema.js`, expanded `epc_companies.schema.js`, Multi-State banner/modal (`CentralLeadDatabasePage.jsx`), `panelScope` isolation (`LeadMarketingBulkUploadModal.jsx`), UTF-16 Meta Lead Ads bulk upload & batch defaults (`SS-02`).
- **If Issue Occurs Tomorrow:** Check `source_panel` flag if EPC missing; verify `Download Excel` exports all 8,823 UP rows vs modal `limit: 200`.

### F11 — Lead Marketing Same-Group Dedup & Cross-Group Merge
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `MEDIUM`
- **What Changed:** Canonical group bucket keys in `leadCrm.controller.js` (+518/-173) & `segmentGroups.controller.js` (1 DB doc/lead; cross-group merge; same-group skip); updated `DynamicLeadUploadPage.jsx`, `SegmentGroupsPage.jsx`, `leadAnalyticsAndCampaigns.controller.js`, `segmentPromotion.service.js`.
- **If Issue Occurs Tomorrow:** Cross-group merges are intentional; only same-group duplicates skip.

### F12 — Shared Core EPC Identity Deduplication (`epcDedup.util.js`)
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `MEDIUM`
- **What Changed:** Shared helper checking normalized email, phone variants (`+91`/`91`/`0`), and GSTIN across `epcs.handler.js`, `website.epc.lead.handler.js`, `epc.reseller.service.js`, `bde.portal.handler.js`, `epc.profile.handler.js`, and `shop.handler.js`.
- **If Issue Occurs Tomorrow:** Intentional branch EPCs sharing phone/email/GSTIN will hit HTTP 409.

### F13 — Cross-Tab SSE Leader, Checkout Resilience, Compare Kits BOS & Warmup
- **Stage:** Uncommitted (25–27 Dec) | **Risk:** `MEDIUM`
- **What Changed:** Web Locks + `BroadcastChannel` single EventSource/origin (`useSmartAutoRefresh.js`), dual SSE close cleanup (`v1.routes.js`), 15s timeouts + race guards + retry UI + GST `epcDeliveryStateId` priority + online-only ICICI SSE (`CheckOut.jsx`, `EpcStateWarehouseSelector.jsx`, `DistrictPincodeSelect.jsx`, `axiosInstance.js`), `Included BOS Items` row (`CompareKitsPage.jsx`), `paymentBroadcaster.js` cleanup, Atlas-connected cache warmup (`index.js`).
- **If Issue Occurs Tomorrow:** Check Web Locks fallback in older Safari; offline checkout intentionally skips ICICI SSE; inspect `[MarketingWarmup]` logs.

---

## 5. Baseline Recap (`14–23 Dec`, PR `#59–#73`)
*(Full details in `SolarKits_Boss_Approval_Report_Dec14-24_2026.pdf` — 518 files, +70,138 / -17,090.)*
1. Multi-Language i18n Core & Phases 2–3f (PR #71, #73)
2. Interactive Guided Spotlight Tour & Onboarding (PR #70, #72)
3. Enterprise SEO, GA4/PageSpeed Sync & SSR Blogs CMS (PR #59, #67, #69)
4. Bulk PO Quote, Allocation Drawdowns & Token Penalty Lifecycle (PR #60, #63, #68, #70–71)
5. Offers Engine, Conflict Override & Targeted Coupons (PR #61, #63–64, #66, #68)
6. EPC Profile Rules, Multi-WH & Team Cart Approvals (PR #61–62, #64, #66)
7. Marketing Automation, Studios & Email/WA Quotas (PR #60–61, #64–65, #70–71)
8. Geolocation Masters Cleanup & EPC Analytics Map (PR #60–64)
9. Cart/Signup Leads, Checkout & Storefront Catalogs (PR #60–61, #64, #66, #68, #71)
10. Franchisee / Reseller Product Auth & Cluster Pricing (PR #60, #61)
11. Trial Kit Ordering, Accounts, WH Dispatch & Feedback (PR #68, #70, #71)
12. Operational Dashboard, Auto-Refresh, Notifications & Cleanup (PR #62–64, #66, #68)

---

## 6. Screenshot Reference Table (`SS-01` to `SS-12`)

| Ref | Portal / URL | Screen / Modal | Feature | Key Highlight / QA Note |
| :--- | :--- | :--- | :--- | :--- |
| **SS-01** | Marketing Panel `/central-lead-database` | EPC Details — Uttar Pradesh | F10 | 200 rows shown; check Excel export vs 8,823 total |
| **SS-02** | Marketing Panel `/central-lead-database` | Bulk Upload Registered EPCs | F10 | Meta UTF-16 CSV/XLSX, extra columns, Batch Defaults |
| **SS-03** | Marketing Panel `/central-lead-database` | Central EPC Database | F10 | Red box: `View Multi-State EPCs (2)` (20,421 total) |
| **SS-04** | Marketing Panel `/central-lead-database` | Multi-State EPCs Modal | F10 | Jansa Solar & Green Energy (`Gujarat` + `Maharashtra`) |
| **SS-05** | Supplier Portal `localhost:5181/` | My Products | F06 | WH filter, Combo Kit, Category, Sub-category, Exact SKUs |
| **SS-06** | Supplier Portal `localhost:5181/` | Rates & Capacity | F06 | CSV template/import + 4-step form; Row 2 is legacy (`—`) |
| **SS-07** | Supplier Portal `localhost:5181/` | Profile Overview | F05, F06 | Confirmed OEM Partner, 57% (4/7 steps), 5 tabs |
| **SS-08** | Supplier Portal `localhost:5181/` | Profile → 5. OEM Agreements | F05 | **Remove `TutorHub...pdf` test upload before live!** |
| **SS-09** | Admin Panel `supplier-oem-management` | Supplier Onboarding Tab | F05, F06 | `Make OEM Partner`, badge, `+ Add Agreement`, `Edit` |
| **SS-10** | Admin Panel `supplier-oem-management` | Make OEM Partner Modal | F05 | Max 15 PDFs × 20 MB, Covered SKUs (`6/6`), Draft/Send |
| **SS-11** | Admin Panel `supplier-oem-management` | OEM Agreements Tab | F05 | KPI cards, Sent vs Signed counts, `View Signed Docs` |
| **SS-12** | Account Panel `/account-panel/payments` | Supplier Payments (`PG-2026-0008`) | F08 | Red box: `AWAITING PRODUCTION READY` & `🔒 Awaiting Supplier Ready` |

---

## 7. Pre-Live Checklist

- [ ] Fix `Dockerfile` Stage 9: `supplier-panel-frontend/` → `customer-apps/supplier-portal/`.
- [ ] Add `backend/solarkits-central-backend/public/uploads/` to `.gitignore` & drop 2 staging test PDFs before commit.
- [ ] Mount persistent Docker volume / S3 storage for OEM Agreement PDFs in production.
- [ ] Commit & open PR for all 53 modified + 21 new source files.
- [ ] Remove dummy `TutorHub Phase 2 Batches, Attendance, Fees.pdf` from staging `OEM-AGR-2026-0001`.
- [ ] Add rate limiting on `/supplier-api/public/qr/*` public routes.
- [ ] Verify Central Lead DB `Download Excel` exports all 8,823 UP rows vs modal `limit: 200`.
- [ ] Explicitly approve PR #74 `syncLinkedDeliveryOrderSecondHalf()`.
- [ ] Smoke test OEM flow, SKU CSV rate import, 30%/70% Ready-to-Dispatch lock, Multi-State EPC upload, Checkout offline/online SSE, Compare Kits BOS row.
- [ ] Verify MongoDB indexes & cold-start logs (`[MarketingWarmup]`, `[piToPoSync]`).
