# SolarKits Platform — Complete Flow, Field Guide & QA Testing Steps (16 Dec 2026)

> [!IMPORTANT]
> **Kis Ke Liye Hai Yeh Document?**
> Yeh guide **Boss (Management)** aur **Junior Non-Technical Tester** dono ke liye banayi gayi hai. Ismein aaj (**16 Dec 2026**) kiye gaye **har ek change, naye module, har form field ka matlab, logic flow, bug fixes**, aur **step-by-step testing checklist** simple bhasha mein live screenshots ke saath diye gaye hain.

---

## Quick Index
1. [Location Settings: Rural/Urban Tagging, Country/State/District/Pincode Edit-Delete & Bulk Upload](#1-location-settings-ruralurban-crud--bulk-upload)
2. [Offers Management: Sabhi 4 Subtabs, Offer Types, Form ke Har Field ka Kaam & Customer Flow](#2-offers-management-subtabs-offer-types-form-fields--customer-flow)
3. [Marketing & Automation Module: Multi-Step Pipeline, Experienced/New EPC Filter & Coupon Sync](#3-marketing--automation-module-multi-step-pipeline--targeting)
4. [Know My Margin & Store Compare ON/OFF Toggles + 10-Sec Auto-Refresh](#4-know-my-margin--store-compare-onoff-toggles--10-sec-auto-refresh)
5. [Aaj Fix Kiye Gaye Sabhi Bugs & Data Accuracy Improvements](#5-aaj-fix-kiye-gaye-sabhi-bugs--improvements)

---

## 1. Location Settings: Rural/Urban, CRUD & Bulk Upload

### Kya Change Hua Aur Kyun?
Pehle Admin Location Settings mein **Country, State, District, Pincode** ko directly edit/delete karne, **Rural/Urban** mark karne, aur state ke andar locked bulk upload karne mein kamiyan thi. Aaj yeh sab add aur fix kiya gaya:
1. **Country, State, District, Pincode Full Edit & Delete:** Ab Admin (`ADM_SETUP_LOC` permission ke saath) kisi bhi Country, State, District, ya individual Pincode ko **Add, Edit, Activate/Deactivate, aur Delete** kar sakta hai.
2. **Rural / Urban Area Type Tagging:** Har District ko ab **`urban`**, **`rural`**, ya **`unassigned`** mark kiya ja sakta hai (single edit se bhi aur **Bulk Update** se bhi), aur `expected_pincodes_count` bhi save hota hai.
3. **State-Locked Bulk Upload + Rejected Rows Report:** Jab kisi State ke andar Excel/CSV upload karte hain, toh system har row validate karta hai, duplicate/galat names ko reject karke **Rejected Rows list** aur **Upload Stats** dikhata hai.
4. **Cluster Protection (Safety Lock):** Agar koi District kisi **Franchisee Cluster** se juda hai, toh use delete karne par system block kar dega aur ek warning popup dikhayega taaki live territory na toote.
5. **Cards / Table View Toggle:** Active States screen par ab **Cards View** aur **Table View** switch kar sakte hain, aur state ke districts dekhne ke liye quick table modal hai.

### Logic Flow
```mermaid
flowchart LR
    A["Admin Location Settings"] --> B["State / District Add-Edit ya Bulk Upload"]
    B --> C{"District Cluster se Linked Hai?"}
    C -- "Haan (Delete Attempt)" --> D["Delete Blocked + Warning Popup"]
    C -- "Nahi" --> E["Save / Update / Delete + Rural/Urban Tag Saved"]
```

### Live Screenshot
![Admin Portal — Setup Location (India States & Details Table)](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/04_active_states.png)

### Junior Tester Ke Liye Testing Steps
| Step | Kahan Jaana Hai & Kya Karna Hai | Expected Result (Kya Dikhna Chahiye) |
| :--- | :--- | :--- |
| **1.1** | Admin Portal → **Settings → Setup Location → Active States** par jaayein. | Cards aur Table View toggle dikhega; table mein **Edit, Bulk Upload, Status** buttons honge. |
| **1.2** | Ek naya State add karein, phir **Edit** button dabakar naam ya status change karein. | State bina error ke save aur update ho jaana chahiye. |
| **1.3** | **Active Districts** mein jaakar kisi District ko Edit karein aur **Area Type = `Rural`** ya **`Urban`** select karke save karein (ya multiple districts par Bulk Area Type update karein). | District card/row par `Rural` ya `Urban` tag save ho jaana chahiye. |
| **1.4** | Kisi District ke **Pincodes** modal mein ek naya pincode add karein, edit karein, aur delete karein. | Pincode list turant update honi chahiye. |
| **1.5** | Kisi aise District ko **Delete** karne ki koshish karein jo kisi Franchisee Cluster mein assigned ho. | System delete nahi hone dega aur **Cluster Blocked Warning Popup** dikhayega. |
| **1.6** | **Bulk Upload** mein ek CSV/Excel daalein jismein kuch sahi aur kuch galat/duplicate rows hon. | Valid rows upload hongi aur galat rows **Rejected Rows** table mein reason ke saath dikhengi. |

---

## 2. Offers Management: Subtabs, Offer Types, Form Fields & Customer Flow

### A. Offers Management Ke 4 Subtabs Aur Unka Kaam
Admin Portal → **Solar Shop → Order Management Settings → Offers Management** mein ab **4 Subtabs** hain:

1. **`Coupon & Offer Master` (`master`):**
   - Yahan saare general offers, sales days, bundle offers, aur coupon codes bante aur manage hote hain.
   - **Location Filter:** Pehle **Warehouse** chuno → phir **Multi-Select States** → phir **Franchisee Cluster** filter kar sakte hain.
2. **`Coupon Performance Dashboard` (`dashboard`):**
   - Yahan dikhta hai ki ab tak kitne coupons use hue, kitna total discount diya gaya, aur coupons se kitna total revenue generate hua.
3. **`Particular EPC Coupons` (`particular_epc`):**
   - Yahan Admin **Live EPC Carts** dekh sakta hai (kaunsa EPC abhi apne cart mein kya kit rakh kar baitha hai).
   - Admin wahin se us **ek specific EPC** ke liye **Personal Coupon** bana kar bhej sakta hai (yeh coupon sirf usi EPC ko dikhega, kisi aur ko nahi!).
4. **`Profile Completion Coupon` (`welcome`):**
   - Yahan **Welcome / Profile Completion** coupons aur **Dynamic Profile Questions** (jaise company capacity, business type, etc.) set kiye jaate hain.
   - Jab naya EPC apni profile ke required steps aur questions complete karta hai, tab yeh coupon uske liye unlock hota hai.

### B. Offer Types Explained (Har Offer Type Ka Matlab)
| Offer Type (`offer_type`) | Simple Matlab (Kya Karta Hai) |
| :--- | :--- |
| **`discount`** | Standard product/kit discount — bina coupon code dale automatically applicable items par lag sakta hai. |
| **`sales_day`** | Flash Sale / Special Sale Day (e.g. "Winter Sale") — fixed dates aur max quantity limit ke saath high-priority sale. |
| **`bundle`** | Bundle Offer — jab customer multiple kits/combos ek saath leta hai tab per-kW / bundle discount milta hai. |
| **`coupon`** | Promo / Coupon Code (e.g. `SOLAR5000`) — customer Cart ya Checkout par code daal kar ya *Accept* karke discount leta hai. |
| **`welcome_offer`** | Naye EPCs ke liye Welcome Offer (coupon code ke saath). |
| **`profile_completion_coupon`** | Tabhi unlock/apply hota hai jab EPC apni **Profile 100% / Required Questions** complete kar le (`requires_profile_completion = true`). |
| **`welcome_coupon`** | Welcome + Profile Completion combined coupon type. |

### C. Offer / Coupon Form Ke Har Field Ka Kaam
| Form Field | Kya Kaam Karta Hai (Simple Explanation) |
| :--- | :--- |
| **Offer / Sale Name** (`offer_name`) | Offer ka naam jo Admin aur Customer ko dikhta hai (e.g., *Diwali Solar Dhamaka*). |
| **Offer Type** (`offer_type`) | Upar bataye gaye 7 types mein se kaunsa offer banana hai. |
| **Coupon Code** (`coupon_code`) | Capital letters mein code (e.g., `SAVE2000`) — `coupon`, `welcome_offer`, `profile_completion_coupon`, `welcome_coupon` ke liye zaroori hai. |
| **Discount Type** (`discount_type`) | `Flat (₹)` = fixed rupaye kam; `Percent (%)` = bill ka % kam; `Per Kit / Per kW` = har kit/kW par discount. |
| **Discount Value** (`discount_value`) | Kitne rupaye ya kitna % discount dena hai. |
| **Min Order Value** (`min_order_value`) | Kam se kam kitne ₹ ka order hona chahiye tabhi coupon lagega (0 matlab koi minimum nahi). |
| **Max Discount Cap** (`max_discount_cap`) | Percent discount mein maximum kitne ₹ tak ki chhoot milegi (e.g., 10% up to ₹15,000). |
| **Start Date & End Date** | Offer kab se kab tak valid rahega. |
| **Order Tier** (`order_tier`) | `All` (sab orders), `Loose` (chhote/direct orders), ya `Bulk PO` (bade PO orders). |
| **Min Order Qty / Max Qty** | Kam se kam aur zyada se zyada kitni kits par offer chalega. |
| **Applicable Scope** (`applicable_scope`) | `All Kits` (sabhi kits par) ya `Selected Kits` (sirf chuni hui kits par). |
| **Customer Type** (`customer_type`) | Kis tarah ke customer ko milega: `All`, `EPC`, `Verified EPC`, `New EPC`, `EPC Buyer`, `Registered (No GSTIN)`, ya `Lead`. |
| **Total Usage Limit** | Poori company mein yeh coupon total kitni baar use ho sakta hai (e.g., first 100 orders). |
| **Per User Limit** | Ek customer/EPC is coupon ko kitni baar use kar sakta hai (default `1`). |
| **Priority & Stackable** | Agar 2 offers ek saath hon toh kaunsa pehle lagega (1 = highest), aur kya dusre offer ke saath jud sakta hai (`Stackable`). |
| **Region Scope / Location Filters** | Kis Warehouse, State(s), aur Franchisee Cluster mein yeh offer chalega. |
| **Notification Settings** | `Enabled` ON karne par channels (**WhatsApp, Email, Platform Profile**), repeat reminder days (e.g. har 3 din), expiry alert days (e.g. 7, 3, 1 din pehle), aur custom message set hota hai. |

### D. Customer Kaise Offer Dekhega, Apply Karega Aur Order Mein Kaise Reflect Hoga
```mermaid
flowchart LR
    A["1. Storefront / Cart\n(Banner + CartCouponsPanel mein Offer Dikhta Hai)"] --> B["2. EPC Profile\n(Agar Profile Coupon hai toh Questions Complete Karega)"]
    B --> C["3. Cart / Checkout\n(Accept Offer ya Promo Code Enter Karega)"]
    C --> D["4. Order Created\n(Order Total se Discount Minus + Green Coupon Badge)"]
    D --> E["5. Admin Loose Orders & Track Status\n(Dono Jagah 'Special Coupon (CODE) • Saved ₹X' Dikhega)"]
```

### Live Screenshots
![Admin Portal — Offers Management (Master Tab)](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/01_offers_master.png)

![Admin Portal — Particular EPC Coupons (Live Carts & Personal Coupon)](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/02_particular_epc_coupons.png)

![Admin Portal — Profile Completion Coupon & Dynamic Questions](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/03_welcome_profile_coupons.png)

![Customer Store — Cart Page with Available Offers & Coupons Panel](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/10_store_cart_coupons.png)

![Customer Store — Checkout Page with Open Coupon Box](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/11_store_checkout_coupon.png)

![Customer Store — EPC Profile Completion Bar & Coupon Alerts](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/12_store_epc_profile.png)

### Junior Tester Ke Liye Testing Steps
| Step | Kahan Jaana Hai & Kya Karna Hai | Expected Result |
| :--- | :--- | :--- |
| **2.1** | Admin → **Offers Management → Coupon & Offer Master** mein **Warehouse** select karein aur `+ Create Offer` click karein. | Form khulega; `Coupon` type mein code daal kar Flat ₹1000 discount + aaj ki dates ke saath save karein. |
| **2.2** | Customer Store (`solar-store`) mein login karke **Cart** mein 1 kit add karein aur **Cart** page kholein. | Cart mein **Available Offers & Coupons** panel dikhega aur wahan naya coupon dikhega. |
| **2.3** | Admin → **Particular EPC Coupons** tab kholein. | Upar step 2.2 wale EPC ka **Live Cart** dikhega; wahin se **Send Personal Coupon** click karke us EPC ko personal code bhejein. |
| **2.4** | Customer Store ke **Cart** par wapas aayein (ya 10 sec ruken). | EPC ko turant *"Special Personal Offer unlocked for you"* alert dikhega; woh sirf usi EPC ke Cart mein dikhna chahiye (kisi dusre EPC ko nahi!). |
| **2.5** | Admin → **Profile Completion Coupon** tab mein ek **Dynamic Question** add karein aur ek `Profile Completion Coupon` banayein. | Customer Store → **EPC Profile** par progress bar aur naya question dikhega; answers save karne par profile complete hogi aur coupon unlock hoga. |
| **2.6** | Customer Store → **Checkout** par jaayein aur coupon apply karke order place karein. | Coupon input box pehle se khula dikhega; discount total se minus hoga. |
| **2.7** | Order place hone ke baad Customer → **Track Order Status** aur Admin → **Loose Orders** check karein. | Dono jagah green badge dikhega: **`Special Coupon Order (CODE) • Saved ₹X`**. |
| **2.8** | Admin → **Coupon Performance Dashboard** tab kholein. | Redemption count aur total discount amount update hua dikhna chahiye. |

---

## 3. Marketing & Automation Module: Multi-Step Pipeline & Targeting

### Kya Change Hua Aur Logic Kaise Kaam Karta Hai?
1. **Verified EPC Experience Filter (`All` / `Experienced` / `New`):**
   - Jab koi EPC approve hota hai aur uska GST registration **1 saal (365 din) ya usse purana** hota hai, toh system use automatically **`experienced`** tag karta hai; 1 saal se kam par **`new`** tag karta hai.
   - Ab **Create Campaign Wizard** aur **Audience Service** mein aap sirf *Experienced EPCs* ya sirf *New EPCs* ko target kar sakte hain!
2. **Multi-Step Automation Pipeline (`switchPipelineStep`):**
   - Automation campaigns mein ab aap **Step 1, Step 2, Step 3...** ke beech switch karke har step ka **apna alag Purpose (e.g. Coupon / Reminder) aur Creative (WhatsApp/Email message)** alag-alag edit aur save kar sakte hain.
3. **Cluster District Area Type Display & Expand:**
   - Campaign Wizard mein cluster select karne par uske districts aur unka **Urban / Rural** tag dikhta hai aur expand karke dekha ja sakta hai.
4. **Offer Master Sync (`syncCampaignCouponToOfferMaster`):**
   - Campaign mein banaya gaya coupon (selected variants, BOS offers, clusters, usage limits, min order value ke saath) automatically **Offer Master** mein sync ho jaata hai taaki Storefront par turant chal sake.
5. **Smart Cache Version Sync:**
   - Resources aur Campaigns list ab version-synced hai, isliye naya campaign ya coupon banate hi stale cache nahi dikhta.

### Live Screenshot
![Admin Portal — Create Multi-Territory Campaign Wizard](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/07_create_campaign_wizard.png)

### Junior Tester Ke Liye Testing Steps
| Step | Kahan Jaana Hai & Kya Karna Hai | Expected Result |
| :--- | :--- | :--- |
| **3.1** | Admin → **Marketing → Create Campaign Wizard** kholein. | Multi-step campaign wizard khulega. |
| **3.2** | Audience section mein **Verified Experience** filter ko **`Experienced`** aur phir **`New`** par switch karein. | Eligible audience count uske hisaab se filter hokar update hona chahiye. |
| **3.3** | Automation mode mein **Step 1** aur **Step 2** ke beech switch karke alag-alag message/offer set karein. | Har step ka apna data alag save rehna chahiye, ek dusre ko overwrite nahi karna chahiye. |
| **3.4** | Campaign mein ek **Coupon** attach karke launch/save karein, phir **Offers Management → Master** check karein. | Campaign wala coupon Offer Master mein bhi synced dikhna chahiye. |

---

## 4. Know My Margin & Store Compare ON/OFF Toggles + 10-Sec Auto-Refresh

### Kaise ON/OFF Karein Aur Kaise Kaam Karta Hai?
1. Admin Portal → **Solar Shop → Combo Kit Configurations → Combo Kit Variants** ke header mein **2 Live Toggle Switches** add kiye gaye hain:
   - **`Show Variants & Compare in Store`** (`enable_kit_variants_and_compare`)
   - **`Show Know My Margin in Store`** (`enable_know_my_margin`)
2. Jaise hi Admin kisi toggle ko **OFF** karta hai:
   - Backend `solarshop_settings` update karta hai aur `feature_flags` version bump karta hai.
   - Customer Store (`solar-store`) ka **`useSmartAutoRefresh`** har ~10 second mein check karta hai aur bina page reload kiye sidebar se **Know My Margin** gayab kar deta hai (aur agar koi direct `/know-my-margin` URL khole toh use `/preconfigured-combo-kit` par redirect kar deta hai!).
3. Isi tarah Admin jab bhi **kit rates, stock, MOQ, Bulk PO, Loose pricing, BOS, ya coupons** change karta hai, Customer Store ~10 seconds mein khud refresh ho jaata hai.

### Live Screenshots
![Admin Portal — Combo Kit Variants Header with Live Toggles](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/06_combo_kit_variants_toggles.png)

![Customer Store — Sidebar Showing Know My Margin](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/09_store_board_auth.png)

### Junior Tester Ke Liye Testing Steps
| Step | Kahan Jaana Hai & Kya Karna Hai | Expected Result |
| :--- | :--- | :--- |
| **4.1** | Admin → **Combo Kit Variants** mein **`Show Know My Margin in Store`** toggle ko **OFF** karein. | Customer Store ke sidebar mein ~10 sec ke andar **Know My Margin** option gayab ho jaana chahiye (bina F5 dabaye). |
| **4.2** | Customer Store mein URL bar mein manually `/know-my-margin` type karke enter karein. | Page open nahi hoga, user automatically `/preconfigured-combo-kit` par redirect ho jaayega. |
| **4.3** | Admin mein toggle ko wapas **ON** karein. | ~10 sec mein Customer Store sidebar mein **Know My Margin** wapas dikh jaayega. |

---

## 5. Aaj Fix Kiye Gaye Sabhi Bugs & Improvements

| # | Bug / Problem Jo Pehle Thi | Aaj Kya Fix Kiya Gaya | Tester Kaise Verify Kare |
| :--- | :--- | :--- | :--- |
| **1** | **Know My Margin Quotes Mixing:** EPCs ke rough self-service quotes (`epc_self_service`) Admin ke real Commercial Quotes & kW Demand KPIs mein jud rahe the. | Main Dashboard, Store Dashboard, Quote Settings, aur EPC Behavior Analytics se `epc_self_service` exclude kiya; Cancelled/Rejected/Expired quotes kW se hataye; EPC Profile mein alag *Know My Margin Quotes* section banaya. | Customer Store mein Know My Margin se 1 quote banayein → Admin Quotes list aur Main Dashboard kW mein woh nahi judna chahiye; sirf us EPC ke Profile detail mein dikhega. |
| **2** | **India Map par Dirty District Names:** Galat/duplicate district strings (e.g. `"alwar rajasthan"`, numbers) map ko pollute karte the. | Main Dashboard Geography mein master `GeoLevel2` se `normalizeDistrictForState` lagaya; unrecognized garbage `"Other / Unmapped"` mein group hota hai. | Admin → Main Dashboard Geography map/table check karein — duplicate/garbage district names nahi dikhne chahiye. |
| **3** | **Offline Order vs Storefront Price Mismatch:** Offline/Reseller checkout pehle warehouse/cluster resolve kiye bina margin uthata tha. | Ab pricing se pehle **Fulfillment Warehouse & Cluster** resolve hota hai (`findBestCompanyMargin`) + offline orders mein coupon discount save & deduct hota hai. | Admin se Loose/Offline order banayein with coupon → price Storefront se match hona chahiye aur Loose Orders list mein green coupon badge dikhna chahiye. |
| **4** | **Primary Warehouse Zero Stock Issue:** Agar primary warehouse mein ek component ka stock 0 hota tha toh kit unavailable dikhti thi. | Storefront par priority warehouse mein stock missing hone par next-priority eligible warehouse se automatic fallback stock check hota hai. | Storefront par aise district ki kit dekhein jahan primary warehouse mein stock 0 aur secondary mein available ho → kit available dikhni chahiye. |
| **5** | **PO Allocations Payment Card Bug:** Offline mode mein bhi ICICI Virtual Account (VAN) card dikh raha tha aur IFSC missing tha. | ICICI VAN card ab sirf **Online / Both** mode mein dikhega; **Offline / Both** mode mein **Company Escrow Bank Account Details** (IFSC + UTR) card dikhega. | Customer Store → **PO Allocations** mein Reorder pay karte waqt Offline mode select karein → Company Escrow Bank card dikhna chahiye (ICICI VAN nahi). |
| **6** | **Placeholder Email par Approval Mail:** EPC approve karte waqt `@lead.solarkits.in` / `@epc.solarkits.in` jaise dummy emails par mail jaane ki koshish hoti thi. | `isSystemPlaceholderEmail` filter lagaya, login URL `store.solarkits.in/login` kiya, aur company name fallback chain fix ki. | Dummy email wale EPC ko approve karein → real email na hone par dummy email par mail nahi jaayegi, sirf WhatsApp credentials jaayenge. |
| **7** | **BDE Portal mein Internal Tier Names:** BDE dropdown mein `Buyer EPC`, `Verified EPC`, `New EPC` jaise internal tiers aa rahe the. | `list_bde_epc_types` banakar internal tiers filter kar diye — ab sirf clean business types dikhte hain. | BDE Portal mein EPC Type dropdown kholein → `Buyer EPC` / `Verified EPC` nahi dikhna chahiye. |
| **8** | **Cart Local Items Sync Issue:** Login ke baad agar Redux cart mein local items the aur reservation expiry nahi thi, toh DB se sync nahi hote the. | Cart mount par agar local items hain aur `!cartExpiryTime` hai toh `syncCartWithBackend()` automatically run hota hai. | Guest cart mein item daal kar login karein aur Cart page kholein → item backend cart mein sync hokar dikhna chahiye. |

### Related Screenshots (Loose Orders, Project Order Status & PO Allocations)
![Admin Portal — Loose Orders Workspace](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/08_loose_orders.png)

![Customer Store — Project Order Status & 8-Stage Timeline](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/13_store_project_orders.png)

![Customer Store — PO Allocations Workspace](C:/Users/Admin/.gemini/antigravity/brain/6ba314cd-12c8-450e-902a-11abec699660/scratch/screenshots/14_store_po_allocations.png)
