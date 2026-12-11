/**
 * mainDashboardApi.js
 * Centralized API client for SOLARKITS Main Admin Dashboard.
 */

import axios from 'axios';
import { authHeaderObj } from '../app/authHeader';

const rawApiUrl =
  import.meta.env.VITE_ADMIN_API_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:5000/admin-api';

const API_BASE = `${rawApiUrl.replace(/\/+$/, '')}/main-dashboard`;

const cleanQuery = (params = {}) => {
  const clean = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all' && v !== 'undefined') {
      clean[k] = v;
    }
  });
  return new URLSearchParams(clean).toString();
};

const getReq = async (endpoint, params = {}, options = {}) => {
  const q = cleanQuery(params);
  const url = `${API_BASE}/${endpoint}${q ? `?${q}` : ''}`;
  const res = await axios.get(url, {
    headers: authHeaderObj(),
    timeout: options.timeout || 45000,
    signal: options.signal,
  });
  return res.data;
};

export const mainDashboardApi = {
  // 1. Master filter options (States, Districts, EPC Types, BDEs, Kits, Campaigns)
  getBootstrap: async (params = {}, options = {}) => {
    return getReq('bootstrap', params, options);
  },

  // 1B. Consolidated single-request summary for all dashboard sections
  getSummary: async (params = {}, options = {}) => {
    return getReq('summary', params, options);
  },

  // 2. Overview 14 KPI Cards (Current vs Previous + % change)
  getOverviewKpis: async (params = {}, options = {}) => {
    return getReq('overview', params, options);
  },

  // 3. Website Performance
  getWebsitePerformance: async (params = {}, options = {}) => {
    return getReq('website-performance', params, options);
  },

  // 4. Enquiry Funnel
  getEnquiryFunnel: async (params = {}, options = {}) => {
    return getReq('enquiry-funnel', params, options);
  },

  // 5. EPC Network
  getEpcNetwork: async (params = {}, options = {}) => {
    return getReq('epc-network', params, options);
  },

  // 6. Sales Pipeline
  getSalesPipeline: async (params = {}, options = {}) => {
    return getReq('sales-pipeline', params, options);
  },

  // 7. Conversion Analytics (Ratios + Verification Payloads)
  getConversionAnalytics: async (params = {}, options = {}) => {
    return getReq('conversions', params, options);
  },

  // 8. Kit Potential & Demand
  getKitDemand: async (params = {}, options = {}) => {
    return getReq('kit-demand', params, options);
  },

  // 9. Geography Analytics & Map Data
  getGeographyAnalytics: async (params = {}, options = {}) => {
    return getReq('geography', params, options);
  },

  // 9B. Franchise Cluster Geography Analytics & Map Data
  getClusterGeographyAnalytics: async (params = {}, options = {}) => {
    return getReq('cluster-geography', params, options);
  },

  // 10. Revenue & Margin
  getRevenueMargin: async (params = {}, options = {}) => {
    return getReq('revenue-margin', params, options);
  },

  // 11. Campaign Performance
  getCampaignPerformance: async (params = {}, options = {}) => {
    return getReq('campaign-performance', params, options);
  },

  // 12. In-Page Drill-Down Detailed Records
  getDrillDownRecords: async (params = {}, options = {}) => {
    return getReq('drill-down', params, options);
  },

  // 13. Insights & Suggestive AI
  getInsightsAi: async (params = {}, options = {}) => {
    return getReq('insights-ai', params, options);
  },

  // 14. Admin EPC Active Window Settings
  getEpcSettings: async () => {
    const url = `${API_BASE}/epc-settings`;
    const res = await axios.get(url, { headers: authHeaderObj(), timeout: 15000 });
    return res.data;
  },

  updateEpcSettings: async (payload = {}) => {
    const url = `${API_BASE}/epc-settings`;
    const res = await axios.put(url, payload, { headers: authHeaderObj(), timeout: 15000 });
    return res.data;
  },
};
