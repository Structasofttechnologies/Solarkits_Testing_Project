import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  FiUserPlus,
  FiSearch,
  FiRefreshCw,
  FiPhone,
  FiMail,
  FiMapPin,
  FiClock,
  FiCheckCircle,
  FiAlertCircle,
  FiShield,
  FiX,
  FiEdit3,
} from 'react-icons/fi';
import { authHeaderObj } from '../../../app/authHeader';
import useSmartAutoRefresh from '../../../../../hooks/useSmartAutoRefresh';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const getHeaders = () => ({
  headers: {
    ...authHeaderObj(),
    'Content-Type': 'application/json',
  },
});

function useDebounce(value, delay) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(handler);
  }, [value, delay]);
  return debouncedValue;
}

const formatTimestamp = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function SignupLeads() {
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState({
    total_incomplete: 0,
    otp_sent_count: 0,
    otp_verified_count: 0,
  });
  const [availableStates, setAvailableStates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 350);
  const [stateFilter, setStateFilter] = useState('all');
  const [stepFilter, setStepFilter] = useState('all'); // 'all' | 'otp_sent' | 'otp_verified'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'new' | 'contacted' | 'assigned' | 'closed'
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 20 });

  // Edit follow-up modal
  const [editingLead, setEditingLead] = useState(null);
  const [editForm, setEditForm] = useState({ status: 'new', remarks: '' });
  const [saving, setSaving] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, stateFilter, stepFilter, statusFilter]);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (stateFilter !== 'all') params.set('state_name', stateFilter);
      if (stepFilter !== 'all') params.set('signup_status', stepFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);

      const res = await axios.get(
        `${API_BASE}/website-leads/signup-leads?${params.toString()}`,
        getHeaders()
      );
      if (res.data?.success) {
        setLeads(res.data.leads || []);
        setStats(
          res.data.stats || {
            total_incomplete: 0,
            otp_sent_count: 0,
            otp_verified_count: 0,
          }
        );
        setAvailableStates(res.data.available_states || []);
        setPagination(res.data.pagination || { total: 0, pages: 1, limit: 20 });
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to load sign-up leads', 'error');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, stateFilter, stepFilter, statusFilter]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useSmartAutoRefresh(['leads', 'epcs', 'accounts'], () => {
    fetchLeads();
  });

  const openEditModal = (lead) => {
    setEditingLead(lead);
    setEditForm({
      status: lead.status || 'new',
      remarks: lead.remarks || '',
    });
  };

  const handleSaveFollowup = async (e) => {
    e.preventDefault();
    if (!editingLead) return;
    setSaving(true);
    try {
      const res = await axios.patch(
        `${API_BASE}/website-leads/signup-leads/${editingLead._id}`,
        editForm,
        getHeaders()
      );
      if (res.data?.success) {
        showToast('Sign-up lead updated successfully');
        setEditingLead(null);
        fetchLeads();
      } else {
        showToast(res.data?.message || 'Failed to update lead', 'error');
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update lead', 'error');
    } finally {
      setSaving(false);
    }
  };

  const renderGstBadge = (lead) => {
    if (!lead.gstin) {
      return <span className="text-[11px] text-text-muted italic">Not entered</span>;
    }
    const st = lead.gst_verification_status;
    const cls =
      st === 'verified' || st === 'on_file'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : st === 'failed'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-amber-50 text-amber-700 border-amber-200';
    const label =
      st === 'verified'
        ? 'Verified'
        : st === 'on_file'
        ? 'DB On File'
        : st === 'failed'
        ? 'Invalid'
        : 'Pending';

    return (
      <div className="space-y-0.5">
        <div className="font-mono text-[11px] font-bold text-text-primary">{lead.gstin}</div>
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border ${cls}`}>
          <FiShield size={9} /> {label}
        </span>
      </div>
    );
  };

  const renderDropOffBadge = (lead) => {
    if (lead.signup_status === 'otp_verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
          <FiCheckCircle size={11} />
          Stopped at Step 2 (OTP Verified, PIN Pending)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
        <FiClock size={11} />
        Stopped at Step 1 (OTP Sent)
      </span>
    );
  };

  const renderFollowupBadge = (status) => {
    const s = status || 'new';
    const styles = {
      new: 'bg-blue-50 text-blue-700 border-blue-200',
      contacted: 'bg-amber-50 text-amber-700 border-amber-200',
      assigned: 'bg-purple-50 text-purple-700 border-purple-200',
      closed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
    return (
      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${styles[s] || styles.new}`}>
        {s}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2 border ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? <FiAlertCircle /> : <FiCheckCircle />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
            <FiUserPlus size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black text-text-primary">Sign Up Leads (Incomplete Registrations)</h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Only EPC users who completed Step 1 &amp; sent OTP (or verified OTP) but did not finish sign-up. Users who finish sign-up move automatically to <strong>Self-Registered EPCs</strong> for Admin approval.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchLeads}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-hover hover:bg-border/60 border border-border text-xs font-bold text-text-primary cursor-pointer shrink-0 disabled:opacity-50"
        >
          <FiRefreshCw className={loading ? 'animate-spin' : ''} size={13} />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Total Incomplete Leads</div>
          <div className="text-2xl font-black text-text-primary mt-1">{stats.total_incomplete}</div>
          <div className="text-[11px] text-text-secondary mt-0.5">Dropped off before completing Step 3</div>
        </div>
        <div className="bg-surface border border-amber-200/80 rounded-2xl p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Stopped at Step 1 (OTP Sent)</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{stats.otp_sent_count}</div>
          <div className="text-[11px] text-text-secondary mt-0.5">Sent OTP, verification pending</div>
        </div>
        <div className="bg-surface border border-indigo-200/80 rounded-2xl p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Stopped at Step 2 (OTP Verified)</div>
          <div className="text-2xl font-black text-indigo-600 mt-1">{stats.otp_verified_count}</div>
          <div className="text-[11px] text-text-secondary mt-0.5">Verified OTP, PIN setup pending</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, GSTIN..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-bg border border-border text-xs text-text-primary focus:outline-none focus:border-primary"
          />
        </div>

        <select
          value={stepFilter}
          onChange={(e) => setStepFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-bg border border-border text-xs font-semibold text-text-primary"
        >
          <option value="all">All Drop-off Steps</option>
          <option value="otp_sent">Stopped at Step 1 (OTP Sent)</option>
          <option value="otp_verified">Stopped at Step 2 (OTP Verified)</option>
        </select>

        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-bg border border-border text-xs font-semibold text-text-primary"
        >
          <option value="all">All States</option>
          {availableStates.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-bg border border-border text-xs font-semibold text-text-primary"
        >
          <option value="all">All Follow-up Statuses</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="assigned">Assigned</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-surface border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-surface-hover border-b border-border text-text-secondary uppercase text-[10px] tracking-wider font-bold">
                <th className="py-3 px-4">Lead ID</th>
                <th className="py-3 px-4">EPC &amp; Contact</th>
                <th className="py-3 px-4">GSTIN</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Drop-off Step</th>
                <th className="py-3 px-4">Last Activity</th>
                <th className="py-3 px-4">Status &amp; Remarks</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-text-muted font-semibold">
                    Loading sign-up leads...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-text-muted">
                    <p className="font-bold text-sm text-text-primary">No incomplete sign-up leads found.</p>
                    <p className="text-xs mt-1">When an EPC sends OTP during sign-up and leaves before finishing, they will appear here.</p>
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead._id} className="hover:bg-surface-hover/60 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">
                      {lead.lead_id}
                      {lead.user_type && (
                        <div className="text-[9px] font-sans uppercase text-text-muted mt-0.5">
                          {lead.user_type === 'manual' ? 'New / Custom EPC' : 'Listed EPC'}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-text-primary">{lead.company_name || lead.name || 'EPC Lead'}</div>
                      <div className="flex items-center gap-1 text-[11px] text-text-secondary mt-0.5">
                        <FiPhone size={10} /> {lead.phone || lead.whatsapp || '—'}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-text-secondary">
                        <FiMail size={10} /> {lead.email || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">{renderGstBadge(lead)}</td>
                    <td className="py-3.5 px-4 text-text-secondary">
                      <div className="flex items-center gap-1">
                        <FiMapPin size={11} className="text-primary shrink-0" />
                        <span>
                          {lead.district_name ? `${lead.district_name}, ` : ''}
                          {lead.state_name || '—'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">{renderDropOffBadge(lead)}</td>
                    <td className="py-3.5 px-4 text-[11px] text-text-secondary whitespace-nowrap">
                      {formatTimestamp(lead.otp_verified_at || lead.otp_sent_at || lead.updated_at)}
                    </td>
                    <td className="py-3.5 px-4 max-w-[200px]">
                      {renderFollowupBadge(lead.status)}
                      {lead.remarks && (
                        <div className="text-[11px] text-text-secondary mt-1 line-clamp-2" title={lead.remarks}>
                          {lead.remarks}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditModal(lead)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold cursor-pointer"
                      >
                        <FiEdit3 size={12} /> Update
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border text-xs">
            <span className="text-text-secondary">
              Page <strong>{pagination.page}</strong> of <strong>{pagination.pages}</strong> ({pagination.total} leads)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-border font-bold disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= pagination.pages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg border border-border font-bold disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Follow-up Edit Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-text-primary">Update Follow-Up</h3>
                <p className="text-[11px] text-text-secondary font-mono">{editingLead.lead_id}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <FiX size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveFollowup} className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-bold text-text-secondary block mb-1">Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, status: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-bg border border-border font-semibold text-text-primary"
                >
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="assigned">Assigned</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-text-secondary block mb-1">Remarks</label>
                <textarea
                  rows={3}
                  value={editForm.remarks}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, remarks: e.target.value }))}
                  placeholder="Call outcome / reason user dropped off..."
                  className="w-full px-3 py-2 rounded-xl bg-bg border border-border text-text-primary"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="px-4 py-2 rounded-xl border border-border font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-primary text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
