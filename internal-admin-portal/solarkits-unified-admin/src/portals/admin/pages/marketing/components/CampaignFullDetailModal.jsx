import React, { useState, useMemo } from 'react';
import {
  FaTimes,
  FaUsers,
  FaMousePointer,
  FaShoppingCart,
  FaCheckCircle,
  FaClock,
  FaEnvelope,
  FaWhatsapp,
  FaBullhorn,
  FaHistory,
  FaListAlt,
  FaSearch,
  FaExternalLinkAlt
} from 'react-icons/fa';
import CampaignCtaBreakdownView from './CampaignCtaBreakdownView';

const formatDateTime = (val) => {
  if (!val) return '-';
  try {
    return new Date(val).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '-';
  }
};

export default function CampaignFullDetailModal({ modalState, onClose, initialTab = 'journey' }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [journeyFilter, setJourneyFilter] = useState('all'); // 'all' | 'bought' | 'clicked_not_bought' | 'visited' | 'failed'
  const [searchTerm, setSearchTerm] = useState('');

  const campaign = modalState?.campaign || {};
  const userJourneys = Array.isArray(modalState?.userJourneys) ? modalState.userJourneys : [];
  const journeySummary = modalState?.journeySummary || {};
  const deliveryLogs = Array.isArray(modalState?.deliveryLogs) ? modalState.deliveryLogs : [];
  const runHistory = Array.isArray(campaign?.run_history) ? campaign.run_history : [];
  const editHistory = Array.isArray(campaign?.edit_history) ? campaign.edit_history : [];

  const objective = String(campaign.campaign_objective || '').toLowerCase();
  const isOnboarding = objective === 'epc_onboarding';
  const isCoupon = objective === 'seasonal_coupon';
  const isLeadOrVisit = objective === 'lead_generation' || objective === 'store_visits';

  const card7 = isOnboarding
    ? { label: 'EPC Sign-Ups', value: (journeySummary.epc_signups_count ?? journeySummary.buyers_count ?? 0).toLocaleString('en-IN') }
    : isCoupon
      ? { label: 'Coupon Redeemed', value: (journeySummary.coupon_redemptions_count ?? journeySummary.buyers_count ?? 0).toLocaleString('en-IN') }
      : isLeadOrVisit
        ? { label: 'Site Visits', value: (journeySummary.visited_users ?? 0).toLocaleString('en-IN') }
        : { label: 'Buyers / Orders', value: (journeySummary.buyers_count ?? 0).toLocaleString('en-IN') };

  const card8 = isOnboarding
    ? { label: 'Verified EPCs', value: (journeySummary.verified_epcs_count ?? 0).toLocaleString('en-IN') }
    : isLeadOrVisit
      ? { label: 'Form / Lead Submits', value: (journeySummary.leads_submitted_count ?? 0).toLocaleString('en-IN') }
      : { label: isCoupon ? 'Coupon Revenue' : 'Revenue', value: `₹${Number(journeySummary.total_revenue_inr || 0).toLocaleString('en-IN')}` };

  const convertedLabel = isOnboarding ? 'Signed Up' : isCoupon ? 'Redeemed' : isLeadOrVisit ? 'Submitted Form' : 'Bought';
  const notConvertedLabel = isOnboarding ? 'Clicked CTA - Not Signed Up' : isLeadOrVisit ? 'Clicked CTA - No Form' : 'Clicked CTA - Not Bought';

  const filteredJourneys = useMemo(() => {
    let list = userJourneys;
    if (journeyFilter === 'bought') list = list.filter((u) => u.purchased);
    else if (journeyFilter === 'clicked_not_bought') list = list.filter((u) => u.cta_click_count > 0 && !u.purchased);
    else if (journeyFilter === 'visited') list = list.filter((u) => u.visit_count > 0 || u.journey_stage === 'Visited Site');
    else if (journeyFilter === 'failed') list = list.filter((u) => u.delivery_status === 'failed');

    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      list = list.filter(
        (u) =>
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [userJourneys, journeyFilter, searchTerm]);

  if (!modalState) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {campaign.campaign_name || 'Campaign Details'}
              </h3>
              {campaign.campaign_code && (
                <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200">
                  {campaign.campaign_code}
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                {campaign.status || 'draft'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 flex items-center gap-1">
                <FaHistory className="w-2.5 h-2.5" />
                Ran {campaign.run_count || 0}×
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold">
                {campaign.campaign_type === 'whatsapp' ? <FaWhatsapp className="text-emerald-600" /> : campaign.campaign_type === 'email' ? <FaEnvelope className="text-blue-600" /> : <FaBullhorn className="text-purple-600" />}
                {campaign.campaign_type || 'both'}
              </span>
              {campaign.campaign_objective && <span>• Objective: <strong>{campaign.campaign_objective}</strong></span>}
              {(campaign.owner_email || campaign.owner_name) && (
                <span>• Owner: <strong>{campaign.owner_email || campaign.owner_name}</strong></span>
              )}
              {campaign.sender_email && (
                <span>• Sender: <strong>{campaign.sender_email}</strong></span>
              )}
              {Array.isArray(campaign.state_names) && campaign.state_names.length > 0 && (
                <span>• States: <strong>{campaign.state_names.join(', ')}</strong></span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-center shrink-0">
            {(() => {
              const ratios = journeySummary.conversion_ratios || campaign.conversion_ratios || null;
              const rawReadCt = Number(ratios?.read_count ?? journeySummary.read ?? campaign.stats?.opened_or_read ?? 0);
              const effReadCt = Number(ratios?.effective_read_count ?? Math.max(rawReadCt, Number(ratios?.unique_clickers ?? journeySummary.clicked_users ?? 0)));
              const uniqClk = Number(ratios?.unique_clickers ?? journeySummary.clicked_users ?? 0);
              const totClk = Number(ratios?.total_cta_clicks ?? journeySummary.total_cta_clicks ?? 0);
              const uniquePct = ratios?.read_to_cta_unique_pct ?? (effReadCt > 0 ? Number(((uniqClk / effReadCt) * 100).toFixed(1)) : 0);
              const totalPct = ratios?.read_to_cta_total_pct ?? (effReadCt > 0 ? Number(((totClk / effReadCt) * 100).toFixed(1)) : 0);
              const gapCt = Number(ratios?.clickers_without_read_receipt ?? Math.max(0, uniqClk - rawReadCt));
              return (
                <div
                  className="px-3 py-1.5 rounded-2xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 text-right"
                  title={`Unique Read → CTA Click: ${uniqClk}/${effReadCt} (${uniquePct}%). Confirmed read receipts: ${rawReadCt}.${gapCt > 0 ? ` Includes ${gapCt} clicker(s) with WhatsApp read receipts turned off.` : ''}`}
                >
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-300">
                    Read → CTA Conv.
                  </div>
                  <div className="text-base font-black text-violet-900 dark:text-white leading-tight">
                    {uniquePct}%
                    <span className="text-[10px] font-semibold text-violet-600 dark:text-violet-300 ml-1">
                      ({uniqClk}/{effReadCt})
                    </span>
                  </div>
                  <div className="text-[9.5px] text-violet-600/80 dark:text-violet-300/80 font-semibold">
                    {gapCt > 0 ? `Total clicks: ${totalPct}% • ${gapCt} w/o receipt` : `Total clicks: ${totalPct}%`}
                  </div>
                </div>
              );
            })()}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              title="Close"
            >
              <FaTimes />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {modalState.loading ? (
            <div className="py-16 text-center text-sm font-semibold text-slate-400">
              Loading live campaign user journeys, CTA clicks & order conversions...
            </div>
          ) : (
            <>
              {/* Summary KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Targeted</div>
                  <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">
                    {(journeySummary.total_recipients ?? campaign.total_recipients ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/50">
                  <div className="text-[10px] font-bold uppercase text-cyan-600">Sent</div>
                  <div className="text-xl font-black text-cyan-900 dark:text-white mt-0.5">
                    {Number(journeySummary.sent ?? campaign.stats?.messages_sent ?? userJourneys.filter((u) => !['queued', 'failed', 'unsubscribed', 'skipped_unsubscribed'].includes(u.delivery_status)).length).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50">
                  <div className="text-[10px] font-bold uppercase text-blue-600">Delivered</div>
                  <div className="text-xl font-black text-blue-900 dark:text-white mt-0.5">
                    {Number(journeySummary.delivered ?? campaign.stats?.delivered ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/50">
                  <div className="text-[10px] font-bold uppercase text-teal-600">Read</div>
                  <div className="text-xl font-black text-teal-900 dark:text-white mt-0.5">
                    {Number(journeySummary.read ?? campaign.stats?.opened_or_read ?? userJourneys.filter((u) => u.read_at || u.delivery_status === 'read').length).toLocaleString('en-IN')}
                  </div>
                  {(journeySummary.conversion_ratios?.clickers_without_read_receipt || 0) > 0 && (
                    <div className="text-[9.5px] font-semibold text-teal-600/80 dark:text-teal-300/80 mt-0.5">
                      +{journeySummary.conversion_ratios.clickers_without_read_receipt} clicked (receipt off)
                    </div>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50">
                  <div className="text-[10px] font-bold uppercase text-rose-600">Failed</div>
                  <div className="text-xl font-black text-rose-700 dark:text-rose-300 mt-0.5">
                    {Number(journeySummary.failed ?? campaign.stats?.failed ?? userJourneys.filter((u) => u.delivery_status === 'failed').length).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/50">
                  <div className="text-[10px] font-bold uppercase text-indigo-600">CTA Clicks</div>
                  <div className="text-xl font-black text-indigo-900 dark:text-white mt-0.5">
                    {(journeySummary.total_cta_clicks ?? 0).toLocaleString('en-IN')}
                    <span className="text-[10px] font-semibold text-indigo-600 ml-1">
                      ({journeySummary.clicked_users ?? 0})
                    </span>
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">{card7.label}</div>
                  <div className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {card7.value}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50">
                  <div className="text-[10px] font-bold uppercase text-amber-600">{card8.label}</div>
                  <div className="text-xl font-black text-amber-900 dark:text-amber-300 mt-0.5">
                    {card8.value}
                  </div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
                {[
                  { id: 'journey', label: `${isOnboarding ? 'User Journey & Sign-Ups' : isLeadOrVisit ? 'User Journey & Leads' : 'User Journey & Purchases'} (${userJourneys.length})`, icon: FaUsers },
                  { id: 'cta', label: `CTA Button Breakdown (${modalState?.ctaAnalytics?.total_clicks || 0})`, icon: FaMousePointer },
                  { id: 'runs', label: `Run & Edit Trail (${campaign.run_count || runHistory.length || 0}× • ${editHistory.length} edits)`, icon: FaHistory },
                  { id: 'delivery', label: `Delivery Logs (${deliveryLogs.length})`, icon: FaListAlt }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                      activeTab === t.id
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    <t.icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {/* TAB 1: User Journey & Purchase Status */}
              {activeTab === 'journey' && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'all', label: `All (${userJourneys.length})` },
                        { id: 'bought', label: `${convertedLabel} (${userJourneys.filter((u) => u.purchased).length})` },
                        { id: 'clicked_not_bought', label: `${notConvertedLabel} (${userJourneys.filter((u) => u.cta_click_count > 0 && !u.purchased).length})` },
                        { id: 'visited', label: `Visited Site (${userJourneys.filter((u) => u.visit_count > 0).length})` },
                        { id: 'failed', label: `Failed (${userJourneys.filter((u) => u.delivery_status === 'failed').length})` }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setJourneyFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            journeyFilter === f.id
                              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-64">
                      <FaSearch className="w-3 h-3 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search user name, email, phone..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                      />
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold">
                        <tr>
                          <th className="py-2.5 px-3">User / EPC Partner</th>
                          <th className="py-2.5 px-3">Delivery</th>
                          <th className="py-2.5 px-3">CTA Clicks &amp; Buttons</th>
                          <th className="py-2.5 px-3">What They Did (Actions &amp; Pages)</th>
                          <th className="py-2.5 px-3">
                            {isOnboarding ? 'Onboarding Status' : isLeadOrVisit ? 'Lead Status' : 'Purchase Status'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredJourneys.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-slate-400">
                              No matching users found for this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredJourneys.map((u, idx) => (
                            <tr key={u.recipient_id || u.email || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-slate-900 dark:text-white">{u.name}</div>
                                <div className="text-[11px] text-slate-500 font-mono">{u.email || u.phone || '-'}</div>
                                {u.phone && u.email && <div className="text-[10px] text-slate-400 font-mono">{u.phone}</div>}
                              </td>

                              <td className="py-2.5 px-3 max-w-[230px]">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  u.delivery_status === 'failed'
                                    ? 'bg-rose-100 text-rose-700'
                                    : u.delivery_status === 'read' || u.delivery_status === 'delivered'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : u.delivery_status === 'queued'
                                        ? 'bg-slate-100 text-slate-600'
                                        : 'bg-blue-100 text-blue-700'
                                }`}>
                                  {u.delivery_status}
                                </span>
                                {u.error_message && (
                                  <div className="text-[10px] text-rose-600 font-semibold mt-1 break-words">
                                    {u.error_code ? `[${u.error_code}] ` : ''}{u.error_message}
                                  </div>
                                )}
                                {u.delivered_at && <div className="text-[10px] text-emerald-600 mt-0.5">Delivered: {formatDateTime(u.delivered_at)}</div>}
                                {!u.delivered_at && u.sent_at && <div className="text-[10px] text-slate-400 mt-1">{formatDateTime(u.sent_at)}</div>}
                              </td>

                              <td className="py-2.5 px-3">
                                {u.cta_click_count > 0 ? (
                                  <div className="space-y-1">
                                    <div className="font-black text-indigo-700 dark:text-indigo-300">
                                      {u.cta_click_count} click{u.cta_click_count > 1 ? 's' : ''}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {(u.clicked_ctas_summary || []).map((c, ci) => (
                                        <span key={ci} className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                                          {c.cta_label} ×{c.count}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">0 clicks</span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 max-w-[260px]">
                                <div className="flex flex-wrap gap-1">
                                  {(u.actions_taken || []).map((act, ai) => (
                                    <span key={ai} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-semibold">
                                      {act}
                                    </span>
                                  ))}
                                </div>
                                {(u.pages_visited || []).length > 0 && (
                                  <div className="mt-1 space-y-0.5">
                                    {u.pages_visited.slice(0, 2).map((url, ui) => (
                                      <div key={ui} className="text-[10px] text-indigo-600 dark:text-indigo-400 truncate flex items-center gap-1" title={url}>
                                        <FaExternalLinkAlt className="w-2 h-2 shrink-0" />
                                        <span className="truncate">{url}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>

                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {u.purchased ? (
                                  <div className="space-y-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                                      <FaCheckCircle className="w-2.5 h-2.5" /> {isOnboarding ? 'SIGNED UP' : isCoupon ? 'REDEEMED' : isLeadOrVisit ? 'SUBMITTED' : 'BOUGHT'}
                                    </span>
                                    {(u.orders || []).map((o) => (
                                      <div key={o.order_id} className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                        #{o.order_number} • ₹{Number(o.amount_inr || 0).toLocaleString('en-IN')}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                                    <FaClock className="w-2.5 h-2.5" /> {isOnboarding ? 'Not Signed Up' : isLeadOrVisit ? 'Not Submitted' : 'Not Purchased'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 2: CTA Breakdown */}
              {activeTab === 'cta' && (
                <CampaignCtaBreakdownView
                  ctaAnalytics={modalState.ctaAnalytics}
                  conversionRatios={campaign.conversion_ratios || journeySummary.conversion_ratios || null}
                />
              )}

              {/* TAB 3: Run History */}
              {activeTab === 'runs' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-500 uppercase">Total Campaign Runs</div>
                      <div className="text-2xl font-black text-slate-900 dark:text-white">{campaign.run_count || runHistory.length || 0}×</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-500 uppercase">Last Run At</div>
                      <div className="text-sm font-bold text-slate-800 dark:text-slate-200">{formatDateTime(campaign.last_run_at)}</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-500 uppercase">Created At</div>
                      <div className="text-sm font-bold text-slate-800 dark:text-slate-200">{formatDateTime(campaign.created_at)}</div>
                    </div>
                  </div>

                  {runHistory.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                      Run history will be recorded from your next launch or rerun.
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold">
                          <tr>
                            <th className="py-2.5 px-3">Run #</th>
                            <th className="py-2.5 px-3">Type</th>
                            <th className="py-2.5 px-3">Started At</th>
                            <th className="py-2.5 px-3">Target Recipients</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {[...runHistory].reverse().map((rh, i) => (
                            <tr key={i}>
                              <td className="py-2.5 px-3 font-black">Run #{rh.run_number}</td>
                              <td className="py-2.5 px-3 uppercase font-bold text-indigo-600">{rh.run_type}</td>
                              <td className="py-2.5 px-3">{formatDateTime(rh.started_at)}</td>
                              <td className="py-2.5 px-3 font-bold">{rh.recipients_count || 0}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Edit / Mid-Run Audit Trail */}
                  <div className="pt-2 space-y-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Edit / Mid-Run Audit Trail ({editHistory.length})
                    </h4>
                    {editHistory.length === 0 ? (
                      <div className="py-5 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                        No edits recorded yet. Every live/paused edit and resume will appear here.
                      </div>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold">
                            <tr>
                              <th className="py-2.5 px-3">Edited At</th>
                              <th className="py-2.5 px-3">Edited By</th>
                              <th className="py-2.5 px-3">Status Flow</th>
                              <th className="py-2.5 px-3">Changed Fields</th>
                              <th className="py-2.5 px-3">Note</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {[...editHistory].reverse().map((eh, i) => (
                              <tr key={i}>
                                <td className="py-2.5 px-3 whitespace-nowrap">{formatDateTime(eh.edited_at)}</td>
                                <td className="py-2.5 px-3 font-bold">{eh.edited_by_name || 'Admin'}</td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span className="uppercase font-bold text-sky-700 dark:text-sky-300">
                                    {eh.previous_status || '—'} → {eh.new_status || '—'}
                                  </span>
                                  {eh.auto_paused && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">Auto-Paused</span>
                                  )}
                                  {eh.resumed_after_edit && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">Resumed</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                  {Array.isArray(eh.changed_fields) && eh.changed_fields.length > 0 ? eh.changed_fields.join(', ') : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-slate-500">{eh.note || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: Delivery Logs */}
              {activeTab === 'delivery' && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] font-bold">
                      <tr>
                        <th className="py-2.5 px-3">Recipient</th>
                        <th className="py-2.5 px-3">Channel / Provider</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Dispatched At</th>
                        <th className="py-2.5 px-3">Details / Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {deliveryLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-slate-400">
                            No delivery logs recorded yet.
                          </td>
                        </tr>
                      ) : (
                        deliveryLogs.map((log, i) => (
                          <tr key={log._id || i}>
                            <td className="py-2.5 px-3">
                              <div className="font-bold">{log.recipient_name || 'Partner'}</div>
                              <div className="text-[11px] text-slate-500 font-mono">{log.recipient_email || log.recipient_phone || '-'}</div>
                            </td>
                            <td className="py-2.5 px-3 uppercase text-[10px] font-bold">{log.provider || log.channel || '-'}</td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                log.status === 'failed' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {log.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">{formatDateTime(log.dispatched_at || log.created_at)}</td>
                            <td className="py-2.5 px-3 text-[11px] text-rose-600">{log.error_message || '-'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
