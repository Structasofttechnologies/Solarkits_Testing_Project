import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import { FiUsers, FiShield, FiActivity, FiExternalLink, FiAward, FiClock } from 'react-icons/fi';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6'];

export default function DashboardEpcSection({ data = {}, activeEpcDays = 30, onDrillDown }) {
  const {
    summary = {},
    verificationFunnel = [],
    verificationPendingList = [],
    topEpcs = [],
  } = data;
  const days = Number(summary.activeEpcDays || data.activeEpcDays || activeEpcDays || 30);
  const pendingCount = summary.verificationPendingEpcs ?? verificationPendingList.length ?? 0;

  return (
    <div id="section-epc" className="bg-white dark:bg-card-dark border border-border/80 dark:border-border-dark rounded-2xl p-5 shadow-xs mb-6 scroll-mt-20">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/60 dark:border-border-dark/60 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <FiUsers className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-text-primary dark:text-text-primary-dark">
              EPC Network Analytics
            </h2>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
              Database EPC leads, admin GST verification, lifetime buyers & active buyers (last {days} days)
            </p>
          </div>
        </div>
        <button
          onClick={() => onDrillDown && onDrillDown('epcs', 'All Registered EPC Contractors')}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
        >
          <span>View EPC Directory</span>
          <FiExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Business Rule Notice Banner */}
      <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-300 flex items-center justify-between">
        <span>
          <strong>EPC Classification Rules:</strong> <strong>Registered</strong> = Database EPC leads • <strong>Verified</strong> = GST onboarded &amp; verified by admin • <strong>Verification Pending</strong> = Store-logged DB EPC with GST onboarding pending • <strong>Buyer</strong> = Bought at least 1 time • <strong>Active</strong> = Bought in last <strong>{days} days</strong>.
        </span>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Registered EPCs</span>
          <span className="text-lg font-black text-text-primary dark:text-text-primary-dark">{(summary.registeredEpcs || 0).toLocaleString()}</span>
        </div>
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Verified EPCs</span>
          <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">{(summary.verifiedEpcs || 0).toLocaleString()}</span>
        </div>
        <button
          type="button"
          onClick={() => onDrillDown && onDrillDown('epcs', 'Verification Pending — GST Onboarding Pending', 'verification_pending_epcs')}
          className="text-left bg-amber-50/70 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-800/60 hover:border-amber-500 rounded-xl p-3 transition-colors"
        >
          <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 block mb-0.5">Verification Pending</span>
          <span className="text-lg font-black text-amber-600 dark:text-amber-400 block">{pendingCount.toLocaleString()}</span>
          <span className="text-[10px] font-medium text-amber-700/80 dark:text-amber-400/80">GST Onboarding Pending</span>
        </button>
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Buyer EPCs</span>
          <span className="text-lg font-black text-teal-600 dark:text-teal-400">{(summary.buyerEpcs ?? summary.epcsWithOrders ?? 0).toLocaleString()}</span>
        </div>
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Active EPCs ({days}d)</span>
          <span className="text-lg font-black text-primary dark:text-primary-dark">{(summary.activeEpcs || 0).toLocaleString()}</span>
        </div>
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Inactive Buyers</span>
          <span className="text-lg font-black text-text-secondary">{(summary.inactiveBuyerEpcs ?? summary.inactiveEpcs ?? 0).toLocaleString()}</span>
        </div>
        <div className="bg-bg-light/60 dark:bg-bg-dark border border-border/60 dark:border-border-dark rounded-xl p-3">
          <span className="text-[11px] font-semibold text-text-secondary dark:text-text-secondary-dark block mb-1">Never Ordered</span>
          <span className="text-lg font-black text-rose-600 dark:text-rose-400">{(summary.epcsWithoutOrders || 0).toLocaleString()}</span>
        </div>
      </div>

      {/* Grid: Funnel Chart and Top EPCs Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Funnel Bar Chart */}
        <div className="border border-border/60 dark:border-border-dark rounded-xl p-4">
          <h3 className="text-xs font-bold text-text-primary dark:text-text-primary-dark mb-3">
            EPC Network Lifecycle Funnel
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" data={verificationFunnel}>
                <XAxis type="number" stroke="#94a3b8" fontSize={11} />
                <YAxis dataKey="stage" type="category" stroke="#94a3b8" fontSize={10} width={95} />
                <Tooltip />
                <Bar dataKey="count" fill="#10b981" radius={[0, 6, 6, 0]}>
                  {verificationFunnel.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Top Performing EPCs Table */}
        <div className="lg:col-span-2 border border-border/60 dark:border-border-dark rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-bg-light/60 dark:bg-bg-dark border-b border-border/60 dark:border-border-dark flex items-center justify-between">
            <h3 className="text-xs font-bold text-text-primary dark:text-text-primary-dark flex items-center gap-1.5">
              <FiAward className="w-3.5 h-3.5 text-amber-500" /> Top Performing EPCs by Order Value
            </h3>
            <span className="text-[11px] text-text-secondary">Ranked by volume</span>
          </div>
          <div className="overflow-x-auto max-h-60">
            <table className="w-full text-left text-xs">
              <thead className="bg-bg-light/40 dark:bg-bg-dark/40 text-text-secondary sticky top-0 border-b border-border/50">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">EPC Contractor</th>
                  <th className="py-2.5 px-3 font-semibold">State</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Orders</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Order Value</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {topEpcs.length > 0 ? (
                  topEpcs.map((epc) => (
                    <tr key={epc.id} className="hover:bg-primary/5 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-text-primary dark:text-text-primary-dark">{epc.name}</div>
                        <div className="text-[10px] text-text-secondary">{epc.gstin}</div>
                      </td>
                      <td className="py-2.5 px-3 text-text-secondary">{epc.state}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-primary">{epc.totalOrders}</td>
                      <td className="py-2.5 px-3 text-right font-black text-emerald-600">₹{(epc.orderValue || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={() => onDrillDown && onDrillDown('epcs', `EPC: ${epc.name}`)}
                          className="text-[11px] font-semibold text-primary hover:underline"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-text-secondary">No EPC orders recorded in this filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Dedicated Panel: Verification Pending — Store-Logged Database EPCs (GST Onboarding Pending) */}
      <div className="mt-6 border border-amber-200/80 dark:border-amber-800/50 rounded-xl overflow-hidden bg-amber-50/20 dark:bg-amber-950/10">
        <div className="px-4 py-3 bg-amber-50/70 dark:bg-amber-950/40 border-b border-amber-200/70 dark:border-amber-800/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FiClock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <div>
              <h3 className="text-xs font-bold text-text-primary dark:text-text-primary-dark flex items-center gap-2">
                Verification Pending — Store-Logged Database EPCs
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60">
                  {pendingCount.toLocaleString()} GST Onboarding Pending
                </span>
              </h3>
              <p className="text-[11px] text-text-secondary dark:text-text-secondary-dark">
                Registered database EPCs who logged into the store but have not completed GST onboarding &amp; admin verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDrillDown && onDrillDown('epcs', 'Verification Pending — GST Onboarding Pending', 'verification_pending_epcs')}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition-colors"
          >
            <span>View All Pending</span>
            <FiExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-light/60 dark:bg-bg-dark/60 text-text-secondary sticky top-0 border-b border-border/50">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Database EPC Name</th>
                <th className="py-2.5 px-3 font-semibold">Contact</th>
                <th className="py-2.5 px-3 font-semibold">Location</th>
                <th className="py-2.5 px-3 font-semibold">Last Store Login</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40 bg-white dark:bg-card-dark">
              {verificationPendingList.length > 0 ? (
                verificationPendingList.map((epc) => (
                  <tr key={epc.id} className="hover:bg-amber-500/5 transition-colors">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-text-primary dark:text-text-primary-dark">{epc.name}</div>
                      <div className="text-[10px] text-text-secondary">{epc.sourceLabel || 'Database EPC'}</div>
                    </td>
                    <td className="py-2.5 px-3 text-text-secondary">
                      <div>{epc.email || '—'}</div>
                      <div className="text-[10px]">{epc.phone || ''}</div>
                    </td>
                    <td className="py-2.5 px-3 text-text-secondary">
                      {epc.district ? `${epc.district}, ${epc.state}` : epc.state}
                    </td>
                    <td className="py-2.5 px-3 text-text-secondary">
                      {epc.lastStoreLoginAt
                        ? new Date(epc.lastStoreLoginAt).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : 'Store Logged'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        {epc.statusLabel || 'GST Onboarding Pending'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onDrillDown && onDrillDown('epcs', 'Verification Pending — GST Onboarding Pending', 'verification_pending_epcs')}
                        className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-text-secondary">
                    No store-logged database EPCs pending GST onboarding in this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
