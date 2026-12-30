import React, { useEffect, useState, useCallback } from 'react';
import {
  Archive,
  RotateCcw,
  Trash2,
  Eye,
  Printer,
  Download,
  Search,
  RefreshCw,
  X,
  AlertTriangle,
  CheckCircle2,
  UserX,
} from 'lucide-react';
import { useDispatch } from 'react-redux';
import { setAlert } from '@/features/alert.slice';
import { archiveApi } from '../../../api/archiveApi';

const ENTITY_TABS = [
  { key: 'all', label: 'All Archived' },
  { key: 'epc_account', label: 'EPC Accounts' },
  { key: 'epc_company', label: 'EPC Directory' },
  { key: 'bde', label: 'BDEs' },
  { key: 'reseller', label: 'Franchisees' },
  { key: 'cms_user', label: 'Staff Users' },
  { key: 'supplier', label: 'Suppliers' },
  { key: 'bde_lead', label: 'Franchisee Leads' },
  { key: 'epc_lead', label: 'EPC Leads' },
  { key: 'marketing_lead', label: 'Marketing Leads' },
  { key: 'marketing_campaign', label: 'Campaigns' },
];

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

function printSingleArchivedRecord(detail) {
  if (!detail) return;
  const s = detail.summary || {};
  const p = detail.profile || {};
  const ord = detail.order_summary || {};
  const ob = detail.onboarded_by || {};

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    return;
  }

  const orderRows = Object.entries(ord)
    .map(([k, v]) => `<tr><td class="lbl">${k.replace(/_/g, ' ').toUpperCase()}</td><td>${v ?? '—'}</td></tr>`)
    .join('');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Archived Record - ${s.name || 'Details'}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #1e293b; padding: 28px; line-height: 1.5; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; }
          .title { font-size: 20px; font-weight: 700; color: #0f172a; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fef3c7; color: #92400e; }
          .section { margin-bottom: 18px; }
          .section h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 8px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; }
          td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
          td.lbl { width: 32%; font-weight: 600; color: #475569; }
          .footer { margin-top: 28px; font-size: 11px; color: #64748b; text-align: right; }
          @media print { body { padding: 12px; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">${s.name || 'Archived Account'}</div>
            <div style="font-size:12px;color:#64748b;margin-top:4px;">Entity Type: ${s.entity_label || s.entity_type} | ID: ${s.id || s._id}</div>
          </div>
          <span class="badge">ARCHIVED</span>
        </div>

        <div class="section">
          <h3>Account & Contact Details</h3>
          <table>
            <tr><td class="lbl">Name</td><td>${s.name || '—'}</td></tr>
            <tr><td class="lbl">Email</td><td>${s.email || '—'}</td></tr>
            <tr><td class="lbl">Phone / WhatsApp</td><td>${s.phone || '—'}</td></tr>
            <tr><td class="lbl">GSTIN</td><td>${s.gstin || '—'}</td></tr>
            <tr><td class="lbl">State / District</td><td>${s.state_name || '—'} / ${s.district_name || '—'}</td></tr>
            <tr><td class="lbl">Address</td><td>${p.address || p.address_line || p.shop_address?.address_line || '—'}</td></tr>
            <tr><td class="lbl">Pincode</td><td>${p.pincode || p.shop_address?.pincode || '—'}</td></tr>
            <tr><td class="lbl">Account Created</td><td>${formatDate(s.created_at)}</td></tr>
          </table>
        </div>

        <div class="section">
          <h3>Archive & Recovery Metadata</h3>
          <table>
            <tr><td class="lbl">Archived At</td><td>${formatDate(s.archived_at)}</td></tr>
            <tr><td class="lbl">Archived By</td><td>${s.archived_by_name || '—'} (${s.archived_by_type || 'admin'})</td></tr>
            <tr><td class="lbl">Archive Reason</td><td>${s.archive_reason || 'No reason provided'}</td></tr>
          </table>
        </div>

        ${(ob.bde || ob.reseller) ? `
        <div class="section">
          <h3>Onboarding Attribution</h3>
          <table>
            ${ob.bde ? `<tr><td class="lbl">Onboarded By BDE</td><td>${ob.bde.full_name || ''} (${ob.bde.bde_id || ''}) - ${ob.bde.mobile_number || ''}</td></tr>` : ''}
            ${ob.reseller ? `<tr><td class="lbl">Assigned Franchisee</td><td>${ob.reseller.business_name || ''} - ${ob.reseller.mobile || ''}</td></tr>` : ''}
          </table>
        </div>` : ''}

        ${orderRows ? `
        <div class="section">
          <h3>Historical Activity Summary (Excluded from Active Dashboards)</h3>
          <table>${orderRows}</table>
        </div>` : ''}

        <div class="footer">Printed from SolarKits Admin — ${new Date().toLocaleString('en-IN')}</div>
        <script>window.onload = () => { window.print(); };</script>
      </body>
    </html>
  `);
  win.document.close();
}

function printArchivedList(items, activeTabLabel) {
  const win = window.open('', '_blank', 'width=1100,height=750');
  if (!win) {
    return;
  }
  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${item.entity_label}</td>
        <td><strong>${item.name}</strong></td>
        <td>${item.email}<br/><small>${item.phone}</small></td>
        <td>${item.gstin || '—'}</td>
        <td>${item.state_name || '—'} / ${item.district_name || '—'}</td>
        <td>${item.archived_by_name || '—'}<br/><small>${formatDate(item.archived_at)}</small></td>
        <td>${item.archive_reason || '—'}</td>
      </tr>`
    )
    .join('');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Archived Users List - ${activeTabLabel}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #1e293b; padding: 20px; }
          h2 { margin: 0 0 4px 0; }
          p { margin: 0 0 16px 0; font-size: 12px; color: #64748b; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
          th { background: #f1f5f9; font-weight: 700; }
          @media print { body { padding: 8px; } }
        </style>
      </head>
      <body>
        <h2>SolarKits — Archived Users & EPCs (${activeTabLabel})</h2>
        <p>Total Records: ${items.length} | Generated: ${new Date().toLocaleString('en-IN')}</p>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Type</th>
              <th>Name</th>
              <th>Contact</th>
              <th>GSTIN</th>
              <th>Location</th>
              <th>Archived By / Date</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <script>window.onload = () => { window.print(); };</script>
      </body>
    </html>
  `);
  win.document.close();
}

export default function ArchivedUsers() {
  const dispatch = useDispatch();
  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [countsByType, setCountsByType] = useState({});
  const [totalAll, setTotalAll] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, total_pages: 1 });

  const [detailModal, setDetailModal] = useState({ open: false, loading: false, data: null });
  const [confirmAction, setConfirmAction] = useState({ open: false, type: null, item: null, submitting: false });
  const [pendingRequests, setPendingRequests] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [reviewingId, setReviewingId] = useState(null);

  const fetchPendingRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const res = await archiveApi.listRequests({ status: 'pending' });
      const data = res?.data || {};
      setPendingRequests(data.requests || []);
      setPendingCount(data.pending_count || 0);
    } catch {
      // ignore
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const fetchArchived = useCallback(async () => {
    if (activeTab === 'pending_approvals') return;
    setLoading(true);
    try {
      const res = await archiveApi.listArchived({
        entity_type: activeTab,
        search: search.trim(),
        from_date: fromDate,
        to_date: toDate,
        page,
        limit: 25,
      });
      const data = res?.data || {};
      setItems(data.items || []);
      setCountsByType(data.counts_by_type || {});
      setTotalAll(data.total_all_archived || 0);
      setPagination(data.pagination || { page: 1, limit: 25, total: 0, total_pages: 1 });
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || 'Failed to load archived users' }));
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, fromDate, toDate, page]);

  useEffect(() => {
    fetchArchived();
    fetchPendingRequests();
  }, [fetchArchived, fetchPendingRequests]);

  const handleApproveRequest = async (reqItem) => {
    setReviewingId(reqItem._id);
    try {
      const res = await archiveApi.approveRequest(reqItem._id);
      dispatch(setAlert({ type: 'success', message: res?.message || 'Approved and archived successfully' }));
      await Promise.all([fetchPendingRequests(), fetchArchived()]);
      window.dispatchEvent(new CustomEvent('sidebar-counts-refresh'));
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || 'Failed to approve request' }));
    } finally {
      setReviewingId(null);
    }
  };

  const handleRejectRequest = async (reqItem) => {
    const rejectionReason = window.prompt(`Reject archive request for "${reqItem.entity_name}"? Reason (optional):`, 'Rejected by Admin');
    if (rejectionReason === null) return;
    setReviewingId(reqItem._id);
    try {
      const res = await archiveApi.rejectRequest(reqItem._id, rejectionReason);
      dispatch(setAlert({ type: 'success', message: res?.message || 'Archive request rejected' }));
      await fetchPendingRequests();
      window.dispatchEvent(new CustomEvent('sidebar-counts-refresh'));
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || 'Failed to reject request' }));
    } finally {
      setReviewingId(null);
    }
  };

  const handleViewDetail = async (item) => {
    setDetailModal({ open: true, loading: true, data: null });
    try {
      const res = await archiveApi.getArchivedDetail(item.entity_type, item.id);
      setDetailModal({ open: true, loading: false, data: res?.data || null });
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || 'Failed to load record details' }));
      setDetailModal({ open: false, loading: false, data: null });
    }
  };

  const handleConfirmAction = async () => {
    const { type, item } = confirmAction;
    if (!item) return;
    setConfirmAction((prev) => ({ ...prev, submitting: true }));
    try {
      if (type === 'restore') {
        const res = await archiveApi.restoreEntity(item.entity_type, item.id);
        dispatch(setAlert({ type: 'success', message: res?.message || 'Account restored successfully' }));
      } else if (type === 'delete') {
        const res = await archiveApi.permanentDeleteEntity(item.entity_type, item.id);
        dispatch(setAlert({ type: 'success', message: res?.message || 'Account permanently deleted' }));
      }
      setConfirmAction({ open: false, type: null, item: null, submitting: false });
      fetchArchived();
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || 'Action failed' }));
      setConfirmAction((prev) => ({ ...prev, submitting: false }));
    }
  };

  const handleExportCsv = () => {
    if (!items.length) {
      dispatch(setAlert({ type: 'info', message: 'No archived records to export' }));
      return;
    }
    const headers = ['Type', 'Name', 'Email', 'Phone', 'GSTIN', 'State', 'District', 'Archived By', 'Archived At', 'Reason'];
    const rows = items.map((i) => [
      i.entity_label,
      i.name,
      i.email,
      i.phone,
      i.gstin,
      i.state_name,
      i.district_name,
      i.archived_by_name,
      formatDate(i.archived_at),
      i.archive_reason,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `archived_users_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeTabLabel = ENTITY_TABS.find((t) => t.key === activeTab)?.label || 'All Archived';

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Archive className="w-6 h-6 text-amber-600" />
            Archived Users & EPCs (Admin Recovery Vault)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Archived accounts are inactive and excluded from all dashboards, counts, and maps. Only Admin can inspect, print, restore, or permanently delete them.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => printArchivedList(items, activeTabLabel)}
            disabled={!items.length}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            Print List
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!items.length}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={fetchArchived}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Type Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('pending_approvals')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-2 ${
            activeTab === 'pending_approvals'
              ? 'bg-orange-500 text-white shadow-sm'
              : 'bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100'
          }`}
        >
          <span>Pending Archive Approvals</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[11px] font-black ${
              activeTab === 'pending_approvals'
                ? 'bg-white/25 text-white'
                : 'bg-orange-500 text-white'
            }`}
          >
            {pendingCount > 0 ? `${pendingCount} New` : 0}
          </span>
        </button>
        {ENTITY_TABS.map((tab) => {
          const count = tab.key === 'all' ? totalAll : (countsByType[tab.key] || 0);
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-2 ${isActive
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] ${isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                  }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {activeTab === 'pending_approvals' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-orange-50/50">
            <span className="text-xs font-bold text-slate-800">
              Pending Archive Requests Awaiting Admin Approval ({pendingRequests.length})
            </span>
            <button
              type="button"
              onClick={fetchPendingRequests}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Refresh Queue
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Account / Lead</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Requested By</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Admin Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {requestsLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">Loading pending requests...</td>
                  </tr>
                ) : pendingRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      No pending archive requests. All requests have been reviewed.
                    </td>
                  </tr>
                ) : (
                  pendingRequests.map((r) => (
                    <tr key={r._id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px] uppercase">
                          {r.entity_type?.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900">
                        <div>{r.entity_name}</div>
                        {r.location_summary && <div className="text-[11px] font-normal text-slate-500">{r.location_summary}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>{r.entity_email || '—'}</div>
                        <div className="text-[11px]">{r.entity_phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{r.requested_by_name}</div>
                        <div className="text-[10px] uppercase text-slate-400">{r.requested_by_role} • {formatDate(r.created_at)}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs">{r.reason}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={reviewingId === r._id}
                            onClick={() => handleApproveRequest(r)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Approve & Archive
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === r._id}
                            onClick={() => handleRejectRequest(r)}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold hover:bg-rose-600 hover:text-white disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, email, phone, GSTIN, or reason..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-amber-500 outline-none"
          />
        </div>
        <div>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 outline-none"
            title="Archived From Date"
          />
        </div>
        <div>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 outline-none"
            title="Archived To Date"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Account Name & GSTIN</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Archived By & Date</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    Loading archived records...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    <UserX className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    No archived users or EPCs found.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={`${item.entity_type}-${item.id}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                        {item.entity_label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      {item.gstin && item.gstin !== '—' && (
                        <div className="text-xs text-slate-500 font-mono">GST: {item.gstin}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">{item.email}</div>
                      <div className="text-xs text-slate-500">{item.phone}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{item.state_name}</div>
                      <div className="text-slate-400">{item.district_name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-slate-800">{item.archived_by_name}</div>
                      <div className="text-slate-500">{formatDate(item.archived_at)}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[200px] truncate" title={item.archive_reason}>
                      {item.archive_reason}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleViewDetail(item)}
                          title="View & Print Full Details"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ open: true, type: 'restore', item, submitting: false })}
                          title="Restore / Re-activate Account"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ open: true, type: 'delete', item, submitting: false })}
                          title="Permanently Delete Account (Admin Only)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 text-xs font-semibold"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.total_pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
            <span>
              Page {pagination.page} of {pagination.total_pages} ({pagination.total} records)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded border border-slate-300 bg-white disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-slate-300 bg-white disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
        </>
      )}

      {/* View & Print Detail Modal */}
      {detailModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {detailModal.data?.summary?.name || 'Archived Account Details'}
                </h3>
                <p className="text-xs text-slate-500">
                  {detailModal.data?.summary?.entity_label} — Recovery & Print View
                </p>
              </div>
              <div className="flex items-center gap-2">
                {detailModal.data && (
                  <button
                    type="button"
                    onClick={() => printSingleArchivedRecord(detailModal.data)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Details
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailModal({ open: false, loading: false, data: null })}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-sm">
              {detailModal.loading ? (
                <div className="py-10 text-center text-slate-500">Loading full details...</div>
              ) : detailModal.data ? (
                <>
                  <div className="grid grid-cols-2 gap-3 p-4 rounded-lg bg-amber-50/70 border border-amber-200 text-xs">
                    <div><span className="font-semibold text-slate-600">Archived At:</span> {formatDate(detailModal.data.summary.archived_at)}</div>
                    <div><span className="font-semibold text-slate-600">Archived By:</span> {detailModal.data.summary.archived_by_name}</div>
                    <div className="col-span-2"><span className="font-semibold text-slate-600">Reason:</span> {detailModal.data.summary.archive_reason}</div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold uppercase text-slate-500">Contact & Identity</h4>
                      <p><span className="text-slate-500">Email:</span> {detailModal.data.summary.email}</p>
                      <p><span className="text-slate-500">Phone:</span> {detailModal.data.summary.phone}</p>
                      <p><span className="text-slate-500">GSTIN:</span> {detailModal.data.summary.gstin}</p>
                      <p><span className="text-slate-500">Location:</span> {detailModal.data.summary.state_name} / {detailModal.data.summary.district_name}</p>
                    </div>
                    {detailModal.data.order_summary && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-bold uppercase text-slate-500">Historical Activity</h4>
                        {Object.entries(detailModal.data.order_summary).map(([k, v]) => (
                          <p key={k}>
                            <span className="text-slate-500 capitalize">{k.replace(/_/g, ' ')}:</span>{' '}
                            <span className="font-semibold">{v ?? 0}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Restore / Permanent Delete Confirmation Modal */}
      {confirmAction.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden p-5 space-y-4">
            <div className="flex items-start gap-3">
              {confirmAction.type === 'restore' ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-red-600 shrink-0" />
              )}
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {confirmAction.type === 'restore' ? 'Restore & Re-activate Account' : 'Permanently Delete Account'}
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  {confirmAction.type === 'restore' ? (
                    <>
                      Restore <strong>{confirmAction.item?.name}</strong>? Their account will become active again and reappear in all panels, dashboards, and counts.
                    </>
                  ) : (
                    <>
                      Permanently delete <strong>{confirmAction.item?.name}</strong> from the database? This action cannot be undone.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={confirmAction.submitting}
                onClick={() => setConfirmAction({ open: false, type: null, item: null, submitting: false })}
                className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmAction.submitting}
                onClick={handleConfirmAction}
                className={`px-4 py-2 rounded-lg text-white text-sm font-semibold disabled:opacity-60 ${confirmAction.type === 'restore'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                  }`}
              >
                {confirmAction.submitting
                  ? 'Processing...'
                  : confirmAction.type === 'restore'
                    ? 'Confirm Restore'
                    : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
