/**
 * Non-destructive Verification Script for Warehouse -> Cluster -> Store Flow
 * Run: node tests/verify_warehouse_cluster_flow.js
 */
const axios = require('axios');

const BASE_URL = process.env.TEST_BACKEND_URL || 'http://localhost:5000';

async function runTests() {
  console.log(`\n🔍 Running Warehouse-Cluster-Store Verification against: ${BASE_URL}\n`);
  let passed = 0;
  let failed = 0;

  const assert = (cond, label, detail = '') => {
    if (cond) {
      console.log(`✅ PASS: ${label}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
      failed++;
    }
  };

  // Test 1: Store combo-kits without location must NOT return static fallback kits
  try {
    const t0 = Date.now();
    const res = await axios.get(`${BASE_URL}/api/india/v1/shop/combo-kits`);
    const ms = Date.now() - t0;
    assert(
      res.status === 200 && Array.isArray(res.data?.data) && res.data.data.length === 0 && res.data.empty_reason === 'no_location_selected',
      `Store /combo-kits without location returns empty + no_location_selected (${ms}ms)`,
      JSON.stringify(res.data)
    );
  } catch (err) {
    assert(false, 'Store /combo-kits without location', err.message);
  }

  // Test 2: Store combo-kits with random unmapped ObjectId must NOT fall back to all warehouses
  try {
    const fakeDistrictId = '65f000000000000000000001';
    const t0 = Date.now();
    const res = await axios.get(`${BASE_URL}/api/india/v1/shop/combo-kits?district_id=${fakeDistrictId}`);
    const ms = Date.now() - t0;
    assert(
      res.status === 200 && Array.isArray(res.data?.data) && res.data.data.length === 0 && res.data.empty_reason === 'no_warehouse_mapped',
      `Store /combo-kits for unmapped district returns empty + no_warehouse_mapped (${ms}ms)`,
      JSON.stringify(res.data)
    );
  } catch (err) {
    assert(false, 'Store /combo-kits for unmapped district', err.message);
  }

  // Test 3: Store /combo-kits with an invalid/non-existent state_id must NOT fall back
  try {
    const fakeStateId = '65f000000000000000000002';
    const res = await axios.get(`${BASE_URL}/api/india/v1/shop/combo-kits?state_id=${fakeStateId}`);
    assert(
      res.status === 200 && Array.isArray(res.data?.data) && res.data.data.length === 0,
      'Store /combo-kits for unmapped state returns empty array (no all-India fallback)',
      JSON.stringify(res.data)
    );
  } catch (err) {
    assert(false, 'Store /combo-kits for unmapped state', err.message);
  }

  // Test 4: Optional authenticated Admin checks if ADMIN_TOKEN env is provided
  const adminToken = process.env.ADMIN_TOKEN;
  if (adminToken) {
    const headers = { Authorization: adminToken.startsWith('Bearer ') ? adminToken : `Bearer ${adminToken}` };
    try {
      const t0 = Date.now();
      const actRes = await axios.get(`${BASE_URL}/admin-api/solarshop/warehouse-kit-activations`, { headers });
      const ms = Date.now() - t0;
      assert(actRes.status === 200, `Admin /warehouse-kit-activations responded in ${ms}ms`);
    } catch (err) {
      assert(false, 'Admin /warehouse-kit-activations', err.response?.data?.message || err.message);
    }

    try {
      const t0 = Date.now();
      const mapRes = await axios.get(`${BASE_URL}/admin-api/solarshop/cluster-routing/mappings`, { headers });
      const ms = Date.now() - t0;
      assert(mapRes.status === 200, `Admin /cluster-routing/mappings responded in ${ms}ms`);
    } catch (err) {
      assert(false, 'Admin /cluster-routing/mappings', err.response?.data?.message || err.message);
    }
  } else {
    console.log('ℹ️  Skipping authenticated Admin API timing checks (set ADMIN_TOKEN env var to run them).');
  }

  console.log(`\n📊 Summary: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
