import axios from 'axios';
import { authHeaderObj } from '../app/authHeader';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const getHeaders = () => ({
  headers: {
    ...authHeaderObj(),
  },
});

export const archiveApi = {
  listArchived: async (params = {}) => {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    const res = await axios.get(`${API_BASE}/manage-users/archived${qs ? `?${qs}` : ''}`, getHeaders());
    return res.data;
  },

  getArchivedDetail: async (entityType, id) => {
    const res = await axios.get(`${API_BASE}/manage-users/archived/${entityType}/${id}`, getHeaders());
    return res.data;
  },

  archiveEntity: async (entityType, id, reason = '') => {
    const res = await axios.post(
      `${API_BASE}/manage-users/archived/archive/${entityType}/${id}`,
      { reason },
      getHeaders()
    );
    return res.data;
  },

  restoreEntity: async (entityType, id) => {
    const res = await axios.post(
      `${API_BASE}/manage-users/archived/restore/${entityType}/${id}`,
      {},
      getHeaders()
    );
    return res.data;
  },

  permanentDeleteEntity: async (entityType, id) => {
    const res = await axios.delete(
      `${API_BASE}/manage-users/archived/permanent/${entityType}/${id}`,
      getHeaders()
    );
    return res.data;
  },

  requestArchive: async (entityType, id, reason = '', requestedByRole = 'staff') => {
    const res = await axios.post(
      `${API_BASE}/manage-users/archived/request/${entityType}/${id}`,
      { reason, requested_by_role: requestedByRole },
      getHeaders()
    );
    return res.data;
  },

  listRequests: async (params = {}) => {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    const res = await axios.get(`${API_BASE}/manage-users/archived/requests${qs ? `?${qs}` : ''}`, getHeaders());
    return res.data;
  },

  approveRequest: async (requestId) => {
    const res = await axios.post(`${API_BASE}/manage-users/archived/requests/${requestId}/approve`, {}, getHeaders());
    return res.data;
  },

  rejectRequest: async (requestId, rejectionReason = '') => {
    const res = await axios.post(
      `${API_BASE}/manage-users/archived/requests/${requestId}/reject`,
      { rejection_reason: rejectionReason },
      getHeaders()
    );
    return res.data;
  },
};
