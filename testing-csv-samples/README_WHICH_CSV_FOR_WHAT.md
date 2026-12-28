# Testing CSV Samples — Quick Guide

Use these CSV files with the deep testing guide to verify every feature built on 28 Dec 2026.

| CSV File | Where to Upload | What It Tests |
|---|---|---|
| `01_single_state_district_cluster_autoselect.csv` | Lead Marketing / EPC Marketing Bulk Upload | Case 1A: Single State/District/Cluster auto-selects in Step 2 dropdowns |
| `02_mixed_states_districts_chips.csv` | Lead Marketing / EPC Marketing Bulk Upload | Case 1B: Shows clickable **"Detected in file"** chips for mixed states/districts; manual pick won't be overwritten |
| `03_no_geo_fallback_manual_cluster.csv` | Lead Marketing / EPC Marketing Bulk Upload | Case 1C: No geo columns — pick **Cluster** without State first, State auto-fills |
| `04_override_geo_test.csv` | Lead Marketing / EPC Marketing Bulk Upload | Case 1D: Unchecked **Override** keeps file geo; checked replaces with Step 2 defaults |
| `05_district_spelling_aliases.csv` | Lead Marketing / EPC Marketing Bulk Upload | Case 1E & Sec 3: Gujarat district spelling aliases (`Ahmadabad`, `Dohad`, `Dangs`, `Kutch`, `Baroda`, etc.) normalize & map cleanly |
| `06_lead_with_raw_gstin_not_converted.csv` | **Lead Marketing** → EPC Sales Leads | Case 2D & Sec 5: Raw GSTIN alone MUST NOT mark `Converted`, MUST NOT leak into EPC Marketing or Main Admin Dashboard |
| `07_conversion_lifecycle_single_lead.csv` | **Lead Marketing** → EPC Sales Leads | Sec 5 full lifecycle: Upload → Signup (`Registered EPC`) → Admin GST Approve (`Verified EPC`) → Place Order (`Buyer EPC`) |

> **Tip**: Upload `01`–`06` into a dedicated Secondary Segment group like `QA Test 28Dec` so you can easily verify `SegmentDashboardPage` cards/table/modal/campaigns and delete/archive the test group after QA finishes.
> Delete this `testing-csv-samples/` folder once testing is done so it doesn't stay in the repo.
