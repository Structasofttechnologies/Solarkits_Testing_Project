# SOLARKITS — Complete Weekly Implementation Report (Done vs Remaining)

- **Report Period:** 21 December – 28 December 2026
- **Repository:** `SolarKits v2.0` (`main` through `PR #76` + current local working tree)
- **Prepared For:** Management / Boss Review
- **Status:** ⚠️ **Hold Production Deploy Until Pre-Live Blockers (Section 6) Are Resolved & Working Tree Is Committed**
- **Verification Basis:** Checked directly against Git commit history (`PR #67`–`#76`), live source schemas/routes/UI files, and current `git status`. Items outside Git (marketing executions, YouTube videos, BDE calls) are explicitly flagged for team confirmation.

---

## 1. Executive Summary

| Work Stream | Committed (`main`, 21–25 Dec) | Local Uncommitted (25–28 Dec) | Overall Status |
| :--- | :--- | :--- | :--- |
| **Doc 1: Supplier / OEM Partner Module** | PR `#76` (Hub v1 + Supplier Portal `:5181`) | OEM Agreements, Plan A v4, Service/QR, Approvals, Billing, 12 Reports | **Admin Hub & APIs mostly Done** · Supplier Portal sub-tabs & Staff Login **Pending** |
| **Doc 2: Weekly Work Plan (21–26 Dec)** | PR `#67`, `#69` (SEO/GA4/SSR Blogs), `#70`–`#75` (i18n, Tour, Store fixes), `#76` (Marketing Automations) | Dual Dedup, Checkout/SSE resilience, Compare Kits BOS | **Core Tech Done** · Team execution stats (Campaigns, YouTube, BDE) **Team Input Needed** |
| **Doc 3: WH Restrictions, PO Locking, Multi-Brand & Automation** | PR `#68`, `#70`, `#71`, `#75`, `#76` | GST/Checkout hardening, Product-filtered suppliers, Lead dedup | **Partial / Core Done** · PO Address Amendment, Production Allocation screen & Automation Enrollment table **Pending** |
| **Bonus Core Ops & Stability** | PR `#74` (`DeliveryOrder` 2nd-half sync) | PI↔PO Sync + 30%/70% Lock, Approval Desk Split, Core EPC Dedup | **Done Locally** *(Needs commit + Boss sign-off on PR `#74`)* |

### Git Delivery Snapshot
- **Merged on `main` (21–25 Dec 2026):** 10 Pull Requests (`PR #67`, `#68`, `#69`, `#70`, `#71`, `#72`, `#73`, `#74`, `#75`, `#76`)
- **Uncommitted Working Tree (25–28 Dec 2026):** **53 modified files + 21 new source files** (+5,525 / -2,265 lines in tracked files; 2 staging PDFs excluded from code count)
- **Status Legend:** `✅ DONE` (implemented & verified) · `🔄 LOCAL` (done in working tree, needs commit/PR) · `🟡 PARTIAL` (backend/API or basic version ready, UI or sub-feature pending) · `⏳ PENDING` (not yet built) · `👥 TEAM` (non-code work outside Git)

---

## 2. Module 1 — Supplier / OEM Partner Management (Done vs Remaining)

**Admin Panel Hub:** `SupplierOemManagementHub.jsx` (**17 tabs live**)  
**Supplier Portal App:** `customer-apps/supplier-portal/` (`localhost:5181`, **5 sidebar tabs + Profile dropdown w/ 5 sub-tabs**)

### A. Feature-by-Feature Status

| Section | Feature / Requirement | Status | Done (Verified in Code) | Remaining / Pending |
| :--- | :--- | :---: | :--- | :--- |
| **§2A** | Supplier / OEM Registration & Partner Type | ✅ / 🔄 LOCAL | Admin-only `Supplier Onboarding` tab (`v4/onboarding`); GST, PAN, Bank, Service Responsibility, Agreement fields in `supplier.schema.js`; `partner_type` locked to Admin (`403` from Supplier Portal) + `partner_type_audit` trail | — |
| **§2A** | OEM Multi-PDF Agreements & Badge | 🔄 LOCAL | Upload up to 15 PDFs × 20 MB, validity dates, covered SKUs, Save Draft / Send → Supplier signs & uploads → Admin approves → auto **`Confirmed OEM Partner`** badge (`OemAgreementsTab.jsx`, `OemAgreementsPanel.jsx`) | Clean staging dummy PDF; move storage from local `public/uploads/` to persistent volume/cloud |
| **§2B** | Supplier Login Roles (`Supplier Admin`, `Accounts`, `Dispatch`, `Service`, `Director`) | 🟡 PARTIAL | `supplier_staff` schema + CRUD API supports all 5 roles + warehouse scoping; `ROLE_PERMISSIONS` matrix API (`/portal/permissions`) implemented | **Sub-user separate login** (current `auth.handler.js` authenticates `Supplier` doc only, not `supplier_staff`) + **role-based UI tab hiding** inside Supplier Portal |
| **§3** | Director Commercial Approval Workflow (8 types) | 🟡 PARTIAL | `commercial_approval.schema.js` supports all 8 action types (`rate`, `special_pricing`, `bulk_rate`, `discount`, `credit_period`, `delivery_charge`, `replacement_stock`, `agreement`) with old/new value, remarks & actor history; Admin **`Approvals`** tab live | **Supplier Director Approval UI tab** inside Supplier Portal (review/approve/reject from Director login) |
| **§4A–C** | Quantity Slabs, Order-Time OEM Rates & Inverter Capacity Display | ✅ / 🔄 LOCAL | `supplier_rate_card.schema.js` supports `quantity_slab`, `order_time`, `fixed`, inverter type/capacity, GST/freight/other charges, validity, approval history, **SKU CSV template & bulk import**, and immutable `rate_snapshot` on `PurchaseOrder` | — |
| **§4D** | Rate Comparison & Negotiation | 🟡 PARTIAL | Live 3-tier **Benchmark Comparison** (`benchmark.service.js`), variance amount/%, above-benchmark flagging, approval history remarks | Separate dedicated fields/UI for **Target Rate**, **Market Reference Rate**, and multi-round negotiation thread |
| **§4+** | Cascading Catalog & "My Products" | 🔄 LOCAL | Pure MongoDB aggregation cascade (`WH → Active Kits → Industry/Project → Products → Exact SKUs`); Supplier ticks assigned items (`MyProductsAndRates.jsx`); `403` check on unassigned SKUs | — |
| **§5** | State, Cluster, Kit & Order Type Allocation + Demand Alerts | 🟡 PARTIAL | Warehouse-first supplier mapping (`primary`/backup, capacity, lead time), Order-Type Eligibility Matrix, Demand & Supply Alerts (`demandHook.service.js` hooked into `epc.quotes.handler.js`), `v4/suppliers-by-product` | Multi-select **district-level allocation UI**, automatic **split supply order** creation, and **emergency reassignment** workflow |
| **§6** | Supplier / OEM Dashboard | 🟡 PARTIAL | Admin `Supplier Dashboard` tab + Supplier Portal `Dashboard`, `My Products`, `Rates & Capacity`, `Supply Orders`, `Payment Terms`, `Profile` (`Overview`, `Factories`, `Staff`, `Warehouses`, `OEM Agreements`), Notifications bell | Add Supplier Portal sidebar tabs for **Service Tickets**, **Replacement Stock**, **Billing/Invoices**, and **Approvals** (backend APIs in `supplier.route.js` are already built) |
| **§7** | Supplier Billing, Invoices & Separate Payment Release | 🟡 PARTIAL | `supplier_invoice.schema.js` enforces separate `approved_by` vs `payment_released_by`, GRN verified qty, GST, e-way bill, transporter, credit period; Admin **`Billing & Payments`** tab + Supplier Portal invoice APIs built | **Supplier Portal Invoice Upload & Accounts Dashboard UI tab** pending |
| **§8** | Overall Profitability & Margin (Admin Only) | 🟡 PARTIAL | Admin-only **`Profit %`** & **`Kit Blended Profit %`** tabs; 3-month PO staggered `supply_batches`; GST ITC, freight, discount separated (`profitability.service.js`); stripped from Supplier APIs | Dedicated **State-wise**, **Cluster-wise**, **OEM-wise**, **Kit-wise** & **Inverter Type/Capacity** profitability breakdown reports |
| **§9A** | Service Responsibility Configuration | 🔄 LOCAL | `service_responsibility_config.schema.js` maps Partner / Product Category / Brand / Model → `front_end` / `back_end` / `both` / `internal`; Admin **`Service & QR Hub`** tab live | — |
| **§9B** | OEM Dedicated Replacement Inverter Stock | 🟡 PARTIAL | `oem_replacement_stock.schema.js` (strictly separate from saleable `WarehouseStock`), ledger (`opening`, `received`, `reserved`, `issued`, `released`, `defective_returned`), serial tracking, warranty flag, OEM reimbursement status, Admin issue flow | Supplier Portal **OEM Replacement Stock view tab** pending |
| **§9C** | Supplier Front-End Service with QR Code | 🟡 PARTIAL | `product_qr_codes.schema.js` linked to serial, supplier, PO, invoice, warranty dates; Admin QR generation & ticket routing; public APIs `GET /supplier-api/public/qr/:qrCode` & `POST /supplier-api/public/qr/:qrCode/ticket` | **Customer/EPC mobile QR scan web page**, **rate-limiting/spam guard** on public QR endpoints, and **Supplier Portal Service Ticket UI tab** |
| **§10–11** | Delivery TAT, Alerts & Notifications | 🟡 PARTIAL | Dynamic TAT configs, 7 trigger events (`po_received`, `acceptance_pending`, `dispatch_approaching`, `dispatch_overdue`, `delivery_overdue`, `repeated_delay_escalation`, `service_tat_overdue`), `tatAlertRunner.service.js` + `POST /tat/run-check`, Admin & Supplier in-app notifications | Automated **cron scheduler confirmation**, **WhatsApp approved template dispatch**, and **role-wise notification preference UI** |
| **§12** | Overall Settings (Main Admin) | 🟡 PARTIAL | Dynamic config tabs exist across Hub (`Auth & OTP`, `Payment & TAT Terms`, `TAT Triggers`, `WH Eligibility`, `Service Config`) | Single consolidated **`Overall Settings`** master toggle screen (if leadership wants all toggles in one page) |
| **§13** | Reports Required (**12 of 17 Live**) | 🟡 PARTIAL | **12 live CSV-exportable reports:** Supply Performance, Overdue Orders, TAT Performance, Rate Comparison, Qty-Slab Rates, PO Profitability, Outstanding Billing, Payment History, OEM Replacement Inventory, Service Tickets, QR Service History, Supplier Scorecard | **5 remaining reports:** (1) OEM-wise product procurement, (2) State & cluster supplier allocation, (3) Kit-wise & order-type-wise supply, (4) Inverter type & capacity profitability, (5) Service resolution TAT |

### B. Doc 1 — 17-Point Developer Acceptance Checklist

| # | Acceptance Item | Status |
| :---: | :--- | :---: |
| 1 | Supplier and OEM registration and separate login work | 🟡 Partial *(Registration & main login done; separate sub-user login pending)* |
| 2 | Supplier Admin can create Accounts, Dispatch and Service users | ✅ Done *(CRUD + 5 roles + warehouse scope live; separate staff login pending)* |
| 3 | Director approval workflow works for configured commercial actions | 🟡 Partial *(Admin tab + 8-type API done; Director Portal UI pending)* |
| 4 | Quantity-wise supplier asking rates work | ✅ Done *(PR `#76` + Local)* |
| 5 | OEM order-time rates are correctly saved as order snapshots | ✅ Done *(`rate_snapshot` on `PurchaseOrder`)* |
| 6 | Inverter type and capacity-wise rate display works | ✅ Done *(Rates & Capacity tab + SKU CSV import)* |
| 7 | Supplier allocation by state, cluster, kit and order type works | 🟡 Partial *(WH/Kit/Order-type/Demand done; district split PO pending)* |
| 8 | Supplier dashboard displays correct operational and commercial info | 🟡 Partial *(Core tabs live; Service/Invoice/Approvals tabs pending)* |
| 9 | Billing, invoice verification and payment workflow work | 🟡 Partial *(Admin tab + API done; Supplier invoice upload UI pending)* |
| 10 | Profitability reports correctly distinguish revenue, cost and margin | ✅ Done *(GST ITC, freight & discounts separated; extra breakdowns pending)* |
| 11 | OEM replacement inverter stock is tracked separately | ✅ Done *(Dedicated `oem_replacement_stocks` collection)* |
| 12 | Supplier front-end service tickets work with QR codes | 🟡 Partial *(Admin + APIs done; mobile scan UI, Supplier tab & rate limit pending)* |
| 13 | Service ticket routing follows product and partner responsibility | ✅ Done *(`service_responsibility_configs` + Admin ticket assignment)* |
| 14 | Delivery TAT and overdue alerts work | ✅ Done *(7 triggers + `tatAlertRunner`; cron/WA delivery confirmation pending)* |
| 15 | Role-wise notifications and permissions work | 🟡 Partial *(Permission matrix API ready; UI gating & WA prefs pending)* |
| 16 | All reports and audit logs are available to authorized users | 🟡 Partial *(12 of 17 reports live + approval/partner-type audits)* |
| 17 | Complete supply order to invoice to service journey tested | ⏳ Pending *(Full QA E2E sign-off pending after UI wiring & commit)* |

**Doc 1 Totals:** `8 Done · 8 Partial · 1 Pending QA` (out of 17 acceptance items)

---

## 3. Module 2 — Weekly Work Plan (21–26 Dec 2026) (Done vs Remaining)

| Work Area | Status | Done (Verified in Git / Code) | Remaining / Pending |
| :--- | :---: | :--- | :--- |
| **§1. EPC Onboarding & State-wise Sales Campaigns (GJ, MP, MH, RJ, UP, BR, JH, AP)** | 👥 TEAM | Tech enablers done: Central EPC DB state-wise dedup + Multi-State auto-group, Meta UTF-16 bulk upload, Signup Leads page (`PR #68`) | **Team confirmation needed:** Live state-wise 1/2/3 kW campaign launches, lead database counts, BDE follow-up & first-order conversion numbers |
| **§2. Email Marketing — Templates & Execution** | 🟡 / 👥 TEAM | Email Studio, template generator & campaign wizard upgrades (`PR #71`, `#76`), `DEFAULT_AUTOMATION_RULES` | **Team confirmation needed:** Live campaign sends, open/CTR/attribution reports |
| **§3. WhatsApp Marketing — Templates & Execution** | 🟡 / 👥 TEAM | WhatsApp Studio, template updates & regional panel files (`PR #71`, `#76`), opt-in consent check | **Team confirmation needed:** Hindi/Gujarati approved WhatsApp templates & state-wise live campaign responses |
| **§4. YouTube — Solar Knowledge & Kit Videos** | 👥 TEAM | — *(Content work outside Git)* | **Pending / Team input:** Knowledge videos, 1 kW / 2 kW / 3 kW product videos & publishing checklist |
| **§5A–B. SEO Panel Completion** | 🟡 PARTIAL | **Done (`PR #67`, `#69`):** Google Sync (GSC/GA4), India State GA4 analytics, PageSpeed service, Cookie Consent, Websites/Pages + Sitemap Import + Primary/Secondary Keywords, Goals (traffic, impressions, clicks, CTR, target ranking, owner), **SSR SEO Blog CMS** (`SeoBlogsManager.jsx`, `blog.public.route.js`, `LatestBlogsSection.jsx`), Overview Dashboard | **Remaining in SEO Panel:** (1) Competitor Analysis module, (2) Dedicated SEO Task Manager module, (3) Automated keyword rank-history tracking, (4) Per-page canonical/robots UI editor verification |
| **§5C–D. SEO Promotional Activities & Blog Publishing** | 👥 TEAM | Sitemap updates (`PR #67`), SSR blog rendering live | **Team confirmation needed:** Optimized 1/2/3 kW kit pages, published blog count, backlinks & Search Console monitoring |
| **§6. Store Bug Fixes & Performance Improvement** | ✅ / 🔄 LOCAL | **Done (`PR #70`–`#75` + Local):** Full **5-language i18n** (`en, hi, gu, mr, te` Phases 1 & 2), **Guided Spotlight Tour**, Checkout resilience (15s timeout, race guards, retry UI, GST state priority, online-only ICICI SSE), **Cross-Tab SSE Leader**, Compare Kits **`Included BOS Items`** row, PO Allocations & `in_production` badge fix, `hi.js` fix, Atlas cache warmup | **Remaining:** Multi-user concurrency/load testing, formal bug tracker sign-off & QA retest across full EPC shopping journey |

---

## 4. Module 3 — Delivery WH Restrictions, PO Locking, Multi-Brand Kits & Campaign Automation

### A. Feature-by-Feature Status

| Section | Feature / Requirement | Status | Done (Verified in Code) | Remaining / Pending |
| :--- | :--- | :---: | :--- | :--- |
| **§1** | Loose Quantity Delivery Warehouse & GST Restrictions | ✅ / 🔄 LOCAL | Checkout GST `epcDeliveryStateId` priority, PIN/state/warehouse selector resilience, race guards, retry UI (`CheckOut.jsx`, `EpcStateWarehouseSelector.jsx`, `DistrictPincodeSelect.jsx`, `shop.handler.js`), EPC Loose Order confirm & vehicle assignment (`LooseOrders.jsx`, `franchisee.po.service.js`) | Confirm **post-order delivery address change Admin approval workflow** & strict block if multi-GST state mismatch |
| **§2** | PO One-Time Delivery Warehouse Entry & Permanent Locking | 🟡 PARTIAL | PO Quote captures delivery address/PIN/GST and carries into `PurchaseOrder` upon conversion; **price/commercial lock** (`price_lock_enabled`, `LOCKED_AFTER_PAYMENT_STATUSES`) & penalty lifecycle active (`PR #68`, `#70`, `#71`, `#75`) | **Missing:** (1) Formal **PO Delivery Address Amendment workflow** w/ approval & revised costing, (2) **`po_delivery_lock_history`** audit collection, (3) Hard guard blocking Admin direct overwrite of locked address, (4) Optional Google Map link / delivery site type / supporting doc upload confirmation |
| **§3** | Multi-Brand Kit Configuration & Datasheet | 🟡 PARTIAL | `combo_kits.schema.js` supports `brand_ids` on `base_components` & `bos_kits`; Combo Kit Variants & BOS Kit Manager enhanced; Compare Kits shows `Included BOS Items` | **Missing:** Kit-level **`supplier_type`** selector, kit brand-edit **version history**, and auto-generated **multi-brand datasheet PDF** |
| **§4** | Order Production Supplier Preselection & Allocation | 🟡 PARTIAL | Warehouse-first supplier mapping, Order-Type Eligibility Matrix, `v4/suppliers-by-product`, Demand Surge & **No-Eligible-Supplier** alerts (`PR #76` + Local) | **Missing:** Dedicated **Order Production → Supplier Allocation** screen (`order_supplier_allocations`) to confirm/override supplier per order & cross-region supply toggle |
| **§5** | Single & Automated Series Email/WA Campaigns | 🟡 PARTIAL | Single Campaign + Multi-Step follow-up pipeline (`CreateCampaignWizard.jsx`), `DEFAULT_AUTOMATION_RULES` (Onboarding & GSTIN, Welcome→First Order, Cart Recovery), smart stop-on-goal (`stop_on_purchase`), opt-in consent & unsubscribe checks (`PR #71`, `#76`) | **Missing:** Standalone `marketing_automation_enrollments` table w/ version lock per EPC, quiet-hours & frequency-cap UI controls, pause/resume per-enrolled-EPC history |
| **§6** | EPC & Lead Marketing Panel Automation Filters | 🟡 PARTIAL | `panelMode` isolation (`/lead-marketing-panel/automations`), Campaigns list filters (type/status/objective), Lead/EPC Dual Dedup & Multi-State auto-group | **Missing:** Automation-specific filters inside **both** EPC & Lead Marketing dashboards (`Automation Status`, `Trigger`, `Step`, `Conversion Status`) + **Single vs Automated** & **step-wise drop-off** comparison reports |

### B. Doc 3 — 26-Point Developer Acceptance Checklist

| # | Checklist Item | Status |
| :---: | :--- | :---: |
| 1 | Loose quantity order validates EPC GST state and delivery PIN code | ✅ Done *(enhanced in Local `CheckOut.jsx`)* |
| 2 | Only eligible state-wise warehouses are displayed | ✅ Done |
| 3 | Warehouse must be active, onboarded and serviceable | ✅ Done |
| 4 | PO quotation captures the delivery warehouse and address | 🟡 Partial *(address/PIN/GST captured; map/site-type/doc upload check pending)* |
| 5 | Approved PO locks its delivery location | 🟡 Partial *(commercial/price lock active; dedicated hard address-lock guard pending)* |
| 6 | All partial deliveries under one PO use the locked location | 🟡 Partial *(carried on PO; confirm enforcement on partial dispatch)* |
| 7 | Different POs from the same EPC can have different delivery warehouses | ✅ Done *(each PO stores its own `delivery_address` & `warehouse_id`)* |
| 8 | PO address amendment requires authorized approval and audit history | ⏳ Pending *(`po_delivery_lock_history` & amendment flow not yet built)* |
| 9 | Kit creation supports multiple panel and inverter brands | ✅ Done *(`brand_ids` in `combo_kits.schema.js`)* |
| 10 | Kit datasheet reflects configured brand options | ⏳ Pending *(dynamic multi-brand datasheet PDF pending)* |
| 11 | Supplier master supports multiple supplier types and brands | ✅ Done *(`partner_type`, `supplier_types`, brand/SKU assignments)* |
| 12 | Warehouse-wise supplier mapping works | ✅ Done *(`supplier_warehouse_mapping`)* |
| 13 | Supplier preselection considers region, brand, capacity and availability | 🟡 Partial *(Hub filtering ready; full order-level preselection screen pending)* |
| 14 | SOLARKITS own kits show eligible OEM suppliers | 🟡 Partial *(order-type eligibility matrix ready; kit `supplier_type` link pending)* |
| 15 | Admin can change supplier with authorization | 🟡 Partial *(Hub mapping edit exists; per-order override screen pending)* |
| 16 | No eligible supplier creates an operational alert | ✅ Done *(`no_eligible_supplier_alert` in Demand Alerts)* |
| 17 | Single campaign creation and scheduling work | ✅ Done *(`CreateCampaignWizard.jsx`)* |
| 18 | Automated series supports multiple steps and delays | ✅ Done *(`DEFAULT_AUTOMATION_RULES` + multi-step pipeline)* |
| 19 | Registration, profile and cart triggers work | ✅ Done *(Onboarding, Welcome→First Order, Cart Recovery rules)* |
| 20 | Conditional steps execute correctly | 🟡 Partial *(previous-step event + goal stop implemented; richer rule builder pending)* |
| 21 | Order completion stops applicable sales automation | ✅ Done *(`stop_on_purchase` / `goal_event: 'order_completed'`)* |
| 22 | EPC Marketing Panel shows automation filters | 🟡 Partial *(basic type/status/objective filters; trigger/step filters pending)* |
| 23 | Lead Marketing Panel shows automation filters | 🟡 Partial *(`/automations` isolated route added; trigger/step/enrollment filters pending)* |
| 24 | Consent and opt-out are checked at send time | ✅ Done *(`require_consent` & `is_unsubscribed` suppression)* |
| 25 | Duplicate messages and repeated trigger enrolments are prevented | 🟡 Partial *(goal stop & lead dedup done; enrollment version lock table pending)* |
| 26 | Campaign attribution reports leads and orders accurately | 🟡 Partial *(basic analytics live; Single-vs-Automated & step drop-off report pending)* |

---

## 5. Additional Work Completed This Week (Core Operations & Stability)

1. **Procurement PI ↔ Supplier PO Auto-Sync & 30% / 70% Dispatch Lock (`LOCAL`):** `piToPoSync.service.js`, `PurchaseIndent.schema.js` indexes, parallel batch 30% advance gate, **`AWAITING PRODUCTION READY` / `🔒 Awaiting Supplier Ready`** lock on 70% balance payment (`Payments.jsx`), strict Admin payment approval gate before `NewOrdersProcurement`.
2. **Order Approvals Desk Split & Unified Loose Orders (`LOCAL`):** Split `AdminOrderApprovalDashboard.jsx` into `epc_only` vs `supplier_only` (`/:countryName/supplier-payment-approvals`), newest-first sorting, aligned `awaiting_admin` counts, EPC Loose Order confirm & vehicle assignment with UTR/receipt/milestone chips (`LooseOrders.jsx`).
3. **Dual Deduplication + Core EPC Identity Dedup (`LOCAL`):**
   - **EPC Marketing:** State-wise unique + **`Multi-State EPCs` auto-group** + Meta UTF-16 bulk upload.
   - **Lead Marketing:** 1 DB doc per lead — cross-group merge, same-group skip.
   - **Core Onboarding (`epcDedup.util.js`):** Normalized email, phone variants (`+91`/`91`/`0`), and GSTIN checked across 6 onboarding channels.
4. **Warehouse DeliveryOrder 2nd-Half Auto-Sync (`PR #74`, 24 Dec):** `syncLinkedDeliveryOrderSecondHalf()` merged in `solarshop.accounts.handler.js` — *previously marked paused on hold; requires explicit Boss sign-off.*

---

## 6. Critical Pre-Live Blockers (Must Fix Before Deployment)

| Severity | Blocker | Action Required |
| :---: | :--- | :--- |
| **CRITICAL** | `Dockerfile` lines 83–91 reference missing `supplier-panel-frontend/` folder | Update Stage 9 to `customer-apps/supplier-portal/` (otherwise Docker prod build fails immediately) |
| **CRITICAL** | 53 modified + 21 new source files uncommitted & `public/uploads/` missing from `.gitignore` | Add `backend/solarkits-central-backend/public/uploads/` to `.gitignore`, exclude 2 staging test PDFs, mount persistent volume/cloud storage, commit & open PR |
| **HIGH** | Dummy staging PDF in `OEM-AGR-2026-0001` | Delete/replace unrelated `TutorHub Phase 2 Batches, Attendance, Fees.pdf` test upload before demos/migration |
| **HIGH** | PR `#74` DeliveryOrder 2nd-half auto-sync approval | Get explicit Boss confirmation for `syncLinkedDeliveryOrderSecondHalf()` |
| **MEDIUM** | Unauthenticated public QR routes (`/supplier-api/public/qr/*`) | Add rate limiting / spam protection before live exposure |
| **MEDIUM** | Central Lead DB modal `limit: 200` preview | Verify `Download Excel` exports all matching records (e.g., all 8,823 UP EPCs), not only 200 rows |

---

## 7. Next-Sprint Priority Roadmap (For All Remaining Work)

- **P0 — Immediate Go-Live Fixes (Day 1):** Fix `Dockerfile` Stage 9, update `.gitignore`, configure persistent PDF storage, commit/PR working tree, clean staging test PDF, rate-limit public QR endpoints, confirm PR `#74` auto-sync & Excel export limit.
- **P1 — Supplier & PO Completion:** Wire `supplier_staff` login + role-based UI hiding, add Supplier Portal tabs (**Service Tickets, Replacement Stock, Billing/Invoices, Director Approvals**), build **Mobile QR Scan Page**, implement **PO Delivery Address Amendment + `po_delivery_lock_history`**.
- **P2 — Catalog, Reports & Analytics:** Build **Order Production Supplier Allocation screen**, Kit-level `supplier_type` + **Multi-Brand Datasheet PDF** + version history, remaining **5 Supplier reports** + State/Cluster/Inverter profitability views, Rate Negotiation/Target Rate fields, unified **Overall Settings** page.
- **P2 — SEO, Marketing & QA:** Build **SEO Competitor Analysis & Task Manager**, `marketing_automation_enrollments` + quiet-hours/frequency caps + **Trigger/Step filters & drop-off comparison**, collect non-code team stats (campaigns, YouTube, blogs, BDE), run **QA load testing & full E2E sign-off**.
