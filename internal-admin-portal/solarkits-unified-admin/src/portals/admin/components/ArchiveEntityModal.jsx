import React, { useState } from 'react';
import { Archive, X, AlertTriangle } from 'lucide-react';
import { useDispatch } from 'react-redux';
import { setAlert } from '@/features/alert.slice';
import { archiveApi } from '../api/archiveApi';

/**
 * Reusable confirmation modal for archiving any User / EPC / BDE / Reseller / Supplier / Dealer / Distributor.
 */
export default function ArchiveEntityModal({
  open,
  onClose,
  entityType,
  entityId,
  entityName,
  entityLabel = 'User / EPC',
  onArchived,
  customArchiveFn,
}) {
  const dispatch = useDispatch();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!entityId) return;
    setSubmitting(true);
    try {
      const res = customArchiveFn
        ? await customArchiveFn(entityId, reason)
        : await archiveApi.archiveEntity(entityType, entityId, reason);
      dispatch(setAlert({ type: 'success', message: res?.message || `${entityLabel} archived successfully` }));
      setReason('');
      onClose?.();
      onArchived?.();
    } catch (err) {
      dispatch(setAlert({ type: 'error', message: err?.response?.data?.message || err?.message || `Failed to archive ${entityLabel}` }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-amber-50/70">
          <div className="flex items-center gap-2.5 text-amber-800">
            <Archive className="w-5 h-5" />
            <h3 className="font-semibold text-base">Archive {entityLabel}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">
                Are you sure you want to archive <span className="font-bold">{entityName || 'this record'}</span>?
              </p>
              <p className="mt-1 text-amber-800/90">
                Their account will become inactive immediately and their counts/effects will be removed from all dashboards, maps, and lists. Only Admin can restore or permanently delete it from <strong>Manage Users → Archived Users</strong>.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Archive Reason (Optional)
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., No response / Not interested / Duplicate account..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:ring-2 focus:ring-amber-200 outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60 rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Archive className="w-4 h-4" />
              {submitting ? 'Archiving...' : 'Confirm Archive'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
