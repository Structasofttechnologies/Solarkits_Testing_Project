import axios from "axios";
import { authHeaderObj } from "@/app/authHeader";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000/admin-api").replace(/\/$/, "");

function seoUrl(path) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_URL}/seo${cleanPath}`;
}

const config = () => ({ headers: authHeaderObj() });

// Dashboard & Health Score
export const getSeoOverview = async (params = {}) => {
  const res = await axios.get(seoUrl("/dashboard/overview"), { ...config(), params });
  return res.data;
};

export const getSeoKeywords = async (params = {}) => {
  const res = await axios.get(seoUrl("/dashboard/keywords"), { ...config(), params });
  return res.data;
};

export const updateSeoHealthWeights = async (websiteId, weights) => {
  const res = await axios.put(seoUrl("/health/weights"), { websiteId, weights }, config());
  return res.data;
};

// Websites
export const getSeoWebsites = async () => {
  const res = await axios.get(seoUrl("/websites"), config());
  return res.data;
};

export const createSeoWebsite = async (payload) => {
  const res = await axios.post(seoUrl("/websites"), payload, config());
  return res.data;
};

export const updateSeoWebsite = async (id, payload) => {
  const res = await axios.put(seoUrl(`/websites/${id}`), payload, config());
  return res.data;
};

export const deleteSeoWebsite = async (id) => {
  const res = await axios.delete(seoUrl(`/websites/${id}`), config());
  return res.data;
};

export const importWebsiteSitemap = async (id) => {
  const res = await axios.post(seoUrl(`/websites/${id}/import-sitemap`), {}, config());
  return res.data;
};

// Countries
export const getSeoCountries = async () => {
  const res = await axios.get(seoUrl("/countries"), config());
  return res.data;
};

export const createSeoCountry = async (payload) => {
  const res = await axios.post(seoUrl("/countries"), payload, config());
  return res.data;
};

export const updateSeoCountry = async (id, payload) => {
  const res = await axios.put(seoUrl(`/countries/${id}`), payload, config());
  return res.data;
};

// Pages
export const getSeoPages = async (params = {}) => {
  const res = await axios.get(seoUrl("/pages"), { ...config(), params });
  return res.data;
};

export const createSeoPage = async (payload) => {
  const res = await axios.post(seoUrl("/pages"), payload, config());
  return res.data;
};

export const updateSeoPage = async (id, payload) => {
  const res = await axios.put(seoUrl(`/pages/${id}`), payload, config());
  return res.data;
};

export const deleteSeoPage = async (id) => {
  const res = await axios.delete(seoUrl(`/pages/${id}`), config());
  return res.data;
};

// Goals
export const getSeoGoals = async (params = {}) => {
  const res = await axios.get(seoUrl("/goals"), { ...config(), params });
  return res.data;
};

export const createSeoGoal = async (payload) => {
  const res = await axios.post(seoUrl("/goals"), payload, config());
  return res.data;
};

export const updateSeoGoal = async (id, payload) => {
  const res = await axios.put(seoUrl(`/goals/${id}`), payload, config());
  return res.data;
};

export const deleteSeoGoal = async (id) => {
  const res = await axios.delete(seoUrl(`/goals/${id}`), config());
  return res.data;
};

// Integrations
export const getSeoIntegrations = async (params = {}) => {
  const res = await axios.get(seoUrl("/integrations"), { ...config(), params });
  return res.data;
};

export const upsertSeoIntegration = async (payload) => {
  const res = await axios.put(seoUrl("/integrations"), payload, config());
  return res.data;
};

export const disconnectSeoIntegration = async (id) => {
  const res = await axios.post(seoUrl(`/integrations/${id}/disconnect`), {}, config());
  return res.data;
};

export const triggerSeoSync = async (id) => {
  const res = await axios.post(seoUrl(`/integrations/${id}/sync`), {}, config());
  return res.data;
};

export const getSeoSyncLogs = async (params = {}) => {
  const res = await axios.get(seoUrl("/integrations/logs"), { ...config(), params });
  return res.data;
};

// PageSpeed / Core Web Vitals
export const getSeoPageSpeed = async (params = {}) => {
  const res = await axios.get(seoUrl("/pagespeed"), { ...config(), params });
  return res.data;
};

// SEO Blogs
export const getSeoBlogCategories = async () => {
  const res = await axios.get(seoUrl("/blogs/categories"), config());
  return res.data;
};

export const createSeoBlogCategory = async (payload) => {
  const res = await axios.post(seoUrl("/blogs/categories"), payload, config());
  return res.data;
};

export const updateSeoBlogCategory = async (id, payload) => {
  const res = await axios.put(seoUrl(`/blogs/categories/${id}`), payload, config());
  return res.data;
};

export const reorderSeoBlogCategories = async (orderedIds) => {
  const res = await axios.put(seoUrl("/blogs/categories/reorder"), { orderedIds }, config());
  return res.data;
};

export const deleteSeoBlogCategory = async (id) => {
  const res = await axios.delete(seoUrl(`/blogs/categories/${id}`), config());
  return res.data;
};

export const getSeoBlogs = async (params = {}) => {
  const res = await axios.get(seoUrl("/blogs"), { ...config(), params });
  return res.data;
};

export const getSeoBlogById = async (id) => {
  const res = await axios.get(seoUrl(`/blogs/${id}`), config());
  return res.data;
};

export const createSeoBlog = async (payload) => {
  const res = await axios.post(seoUrl("/blogs"), payload, config());
  return res.data;
};

export const updateSeoBlog = async (id, payload) => {
  const res = await axios.put(seoUrl(`/blogs/${id}`), payload, config());
  return res.data;
};

export const deleteSeoBlog = async (id) => {
  const res = await axios.delete(seoUrl(`/blogs/${id}`), config());
  return res.data;
};

export const uploadSeoBlogImage = async (file) => {
  const fd = new FormData();
  fd.append("image", file);
  const res = await axios.post(seoUrl("/blogs/upload-image"), fd, {
    headers: { ...authHeaderObj(), "Content-Type": "multipart/form-data" },
  });
  return res.data;
};
