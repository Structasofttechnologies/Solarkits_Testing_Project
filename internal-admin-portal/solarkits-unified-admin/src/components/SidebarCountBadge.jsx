import React from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * Shared SidebarCountBadge
 * Renders live resource counts in the unified format:
 * - Total count in Blue
 * - New / Pending count in Red ("X New")
 */
export default function SidebarCountBadge({
  total = null,
  pending = 0,
  label = '',
  showChevronWhenEmpty = false,
  useGrey = false,
}) {
  const numericTotal = total !== null && total !== undefined ? Number(total) : null;
  const numericPending = Number(pending) || 0;

  if ((numericTotal === null || Number.isNaN(numericTotal)) && numericPending <= 0) {
    return showChevronWhenEmpty ? <ChevronRight className="w-3.5 h-3.5 opacity-40 shrink-0" /> : null;
  }

  const containerCls = useGrey
    ? 'border-slate-300 bg-slate-100 dark:border-slate-600 dark:bg-slate-800'
    : 'border-blue-200 bg-blue-50';
  const totalTextCls = useGrey
    ? 'text-slate-700 dark:text-slate-200'
    : 'text-blue-700';
  const singlePillCls = useGrey
    ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
    : 'bg-blue-100 text-blue-700';

  if (numericPending > 0 && numericTotal !== null && !Number.isNaN(numericTotal)) {
    return (
      <div
        className={`inline-flex items-center rounded-full border ${containerCls} overflow-hidden shrink-0 text-[10px] leading-none shadow-2xs`}
        title={label || `${numericTotal} active/pending • ${numericPending} New`}
      >
        <span className={`px-1.5 py-1 font-bold ${totalTextCls}`}>{numericTotal}</span>
        <span className="px-1.5 py-1 font-black bg-orange-500 text-white whitespace-nowrap">
          {numericPending} New
        </span>
      </div>
    );
  }

  if (numericPending > 0) {
    return (
      <span
        className="px-2 py-1 text-[10px] font-black rounded-full leading-none shrink-0 shadow-2xs bg-orange-500 text-white whitespace-nowrap"
        title={label || `${numericPending} New`}
      >
        {numericPending} New
      </span>
    );
  }

  return (
    <span
      className={`px-2 py-1 min-w-[24px] text-center text-[10px] font-bold rounded-full ${singlePillCls} leading-none shrink-0`}
      title={label || `${numericTotal} active/pending`}
    >
      {numericTotal}
    </span>
  );
}
