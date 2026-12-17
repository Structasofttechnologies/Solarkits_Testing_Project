/**
 * LocationEpcsModal.jsx
 * Drill-down modal showing full EPC details for a selected State, District, or Location Category
 * with inline search and status/category filters.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiX,
  FiSearch,
  FiMapPin,
  FiRefreshCw,
  FiUser,
  FiPhone,
  FiMail,
  FiExternalLink,
  FiRotateCcw,
} from 'react-icons/fi';
import { epcAnalyticsApi } from '../../../api/epcAnalyticsApi';

const CATEGORY_BADGE = {
  urban: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  rural: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  mixed: 'bg-amber-100 text-amber-700 border-amber-200',
  unclassified: 'bg-slate-100 text-slate-700 border-slate-200',
};

const APPROVAL_BADGE = {
  approved: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  rejected: 'bg-rose-100 text-rose-700',
};

export default function LocationEpcsModal({
  isOpen,
  onClose,
  context,
  globalFilters = {},
  onOpenEpcProfile,
}) {
  const [epcs, setEpcs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [approvalFilter, setApprovalFilter] = useState('all');

  useEffect(() => {
    if (isOpen && context) {
      setCategoryFilter(context.location_category || 'all');
      setStatusFilter(context.status || 'all');
      setApprovalFilter('all');
      setSearch('');
    }
  }, [isOpen, context]);

  const fetchEpcs = useCallback(async () => {
    if (!isOpen || !context) return;
    setLoading(true);
    setError(null);
    try {
      const data = await epcAnalyticsApi.getLocationReportEpcs({
        state_id: globalFilters.state,
        district_id: globalFilters.district,
        date_range: globalFilters.dateRange,
        state_name: context.state_name || '',
        district_name: context.district_name || '',
        location_category: categoryFilter,
        status: statusFilter,
        epc_status: approvalFilter,
        search,
      });
      setEpcs(data?.epcs || []);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load EPC details');
    } finally {
      setLoading(false);
    }
  }, [isOpen, context, globalFilters.state, globalFilters.district, globalFilters.dateRange, categoryFilter, statusFilter, approvalFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchEpcs();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchEpcs]);

  if (!isOpen || !context) return null;

  const handleReset = () => {
    setSearch('');
    setCategoryFilter(context.location_category || 'all');
    setStatusFilter(context.status || 'all');
    setApprovalFilter('all');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-6xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 bg-surface-subtle/50">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <FiMapPin className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-text">{context.title || 'EPC Location Details'}</h3>
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-primary/10 text-primary">
                  {epcs.length} EPC{epcs.length === 1 ? '' : 's'}
                </span>
              </div>
              {context.subtitle && (
                <p className="text-xs text-text-muted mt-0.5">{context.subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-subtle transition-colors"
            aria-label="Close modal"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        {/* Inline Filters */}
        <div className="px-5 py-3 border-b border-border bg-surface flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <FiSearch className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search EPC name, company, email, phone, GSTIN, pincode..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text font-semibold"
          >
            <option value="all">All Categories</option>
            <option value="urban">Urban</option>
            <option value="rural">Rural</option>
            <option value="mixed">Mixed</option>
            <option value="unclassified">Unclassified</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text font-semibold"
          >
            <option value="all">All Account Status</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>

          <select
            value={approvalFilter}
            onChange={(e) => setApprovalFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-text font-semibold"
          >
            <option value="all">All Approvals</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-border hover:bg-surface-subtle text-text-muted hover:text-text"
          >
            <FiRotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            onClick={fetchEpcs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary/10 text-primary hover:bg-primary/20"
          >
            <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {error ? (
            <div className="p-8 text-center text-xs text-rose-600 font-semibold">{error}</div>
          ) : loading && epcs.length === 0 ? (
            <div className="p-10 text-center text-xs text-text-muted">Loading EPC details...</div>
          ) : epcs.length === 0 ? (
            <div className="p-10 text-center text-xs text-text-muted">
              No EPC accounts match the selected location &amp; filter criteria.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle text-text-muted sticky top-0 z-10 border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 font-bold">EPC / Company</th>
                  <th className="px-4 py-2.5 font-bold">Contact</th>
                  <th className="px-4 py-2.5 font-bold">Location</th>
                  <th className="px-4 py-2.5 font-bold">Classification</th>
                  <th className="px-4 py-2.5 font-bold">GSTIN &amp; Source</th>
                  <th className="px-4 py-2.5 font-bold">Status &amp; Orders</th>
                  <th className="px-4 py-2.5 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {epcs.map((epc) => {
                  const catClass = CATEGORY_BADGE[epc.locationCategory] || CATEGORY_BADGE.unclassified;
                  const appClass = APPROVAL_BADGE[epc.status] || 'bg-slate-100 text-slate-700';
                  return (
                    <tr key={epc.id} className="hover:bg-surface-subtle/50 transition-colors">
                      <td className="px-4 py-3 align-top">
                        <div className="font-bold text-text flex items-center gap-1.5">
                          <FiUser className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span>{epc.name}</span>
                        </div>
                        {epc.companyName && (
                          <div className="text-[11px] text-text-muted mt-0.5">{epc.companyName}</div>
                        )}
                        <div className="text-[10px] text-text-muted mt-1">
                          Type: <span className="font-semibold text-text">{epc.epcType}</span> · Tier:{' '}
                          <span className="font-semibold text-text">{epc.customerTier}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top space-y-1">
                        {epc.email && (
                          <div className="flex items-center gap-1.5 text-text">
                            <FiMail className="w-3 h-3 text-text-muted shrink-0" />
                            <span className="truncate max-w-[180px]" title={epc.email}>{epc.email}</span>
                          </div>
                        )}
                        {epc.whatsapp && (
                          <div className="flex items-center gap-1.5 text-text-muted">
                            <FiPhone className="w-3 h-3 shrink-0" />
                            <span>{epc.whatsapp}</span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-text">
                          {epc.stateName} / {epc.districtName}
                        </div>
                        {epc.pincode && (
                          <div className="text-[11px] text-text-muted">PIN: {epc.pincode}</div>
                        )}
                        {epc.address && (
                          <div className="text-[10px] text-text-muted truncate max-w-[200px]" title={epc.address}>
                            {epc.address}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${catClass}`}>
                          {epc.locationCategory}
                        </span>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-[11px] font-semibold text-text">
                          {epc.gstin || 'No GSTIN'}
                        </div>
                        <div className="text-[10px] text-text-muted mt-0.5 capitalize">
                          GST: {String(epc.gstVerificationStatus).replace(/_/g, ' ')}
                        </div>
                        <div className="text-[10px] text-text-muted capitalize">
                          Source: {epc.onboardingSource}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${appClass}`}>
                            {epc.status}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              epc.isActive ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {epc.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                        <div className="text-[11px] text-text-muted">
                          Orders: <span className="font-bold text-text">{epc.ordersCount}</span>
                          {epc.totalSpend > 0 && (
                            <> · ₹{Number(epc.totalSpend).toLocaleString('en-IN')}</>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenEpcProfile) {
                              onOpenEpcProfile(epc.id);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-white text-[11px] font-bold hover:opacity-90 transition-opacity"
                        >
                          <FiExternalLink className="w-3 h-3" />
                          View Profile
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
