import React, { useState } from 'react';
import { Archive, X, AlertTriangle } from 'lucide-react';
import api from '../services/api';

export default function ArchiveEpcModal({
  epc,
  onClose,
  onArchived,
  endpointPrefix = '/epc',
  entityLabel = 'EPC Account',
}) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!epc) return null;

  const epcId = endpointPrefix === '/franchisees'
    ? (epc.franchisee_id || epc.id || epc._id)
    : (epc._id || epc.id);
  const epcName = epc.business_name || epc.companyName || epc.company_name || epc.name || `this ${entityLabel}`;

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!epcId) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await api.post(`${endpointPrefix}/${epcId}/archive`, { reason });
      onArchived?.(res?.data?.message || `${entityLabel} archived successfully`);
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.message || `Failed to archive ${entityLabel}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-amber-50">
          <div className="flex items-center gap-2 text-amber-800">
            <Archive className="w-5 h-5" />
            <h3 className="font-bold text-sm">Archive {entityLabel}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Archive {epcName}?</p>
              <p className="mt-1 text-amber-800">
                This {entityLabel.toLowerCase()} will become inactive and will no longer appear in your lists, counts, or dashboards. Details remain preserved for Admin recovery.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason (Optional)</label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., No response / Not interested..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-amber-500 outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-60 flex items-center gap-1.5"
            >
              <Archive className="w-3.5 h-3.5" />
              {submitting ? 'Archiving...' : 'Confirm Archive'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
