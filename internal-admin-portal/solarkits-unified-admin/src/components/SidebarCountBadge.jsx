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
}) {
  const numericTotal = total !== null && total !== undefined ? Number(total) : null;
  const numericPending = Number(pending) || 0;

  if ((numericTotal === null || Number.isNaN(numericTotal)) && numericPending <= 0) {
    return showChevronWhenEmpty ? <ChevronRight className="w-3.5 h-3.5 opacity-40 shrink-0" /> : null;
  }

  if (numericPending > 0 && numericTotal !== null && !Number.isNaN(numericTotal)) {
    return (
      <div
        className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 overflow-hidden shrink-0 text-[10px] leading-none shadow-2xs"
        title={label || `${numericTotal} total • ${numericPending} New`}
      >
        <span className="px-1.5 py-1 font-bold text-blue-700">{numericTotal}</span>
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
      className="px-2 py-1 min-w-[24px] text-center text-[10px] font-bold rounded-full bg-blue-100 text-blue-700 leading-none shrink-0"
      title={label || `${numericTotal} total`}
    >
      {numericTotal}
    </span>
  );
}
