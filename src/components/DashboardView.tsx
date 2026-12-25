import React, { useMemo, useState } from 'react';
import { Property, Tenant, BillHistoryEntry } from '../types';
import { formatMonthStr, formatCompactSummaryCurrency, getTenantBillingDetails } from '../lib/utils';
import {
  Users,
  DollarSign,
  Calendar,
  Zap,
  ChevronRight,
  CheckCircle2,
  X,
  FileSpreadsheet,
  MessageCircle,
  RotateCw
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface DashboardViewProps {
  properties: Property[];
  tenants: Tenant[];
  history: BillHistoryEntry[];
  formatCurrency: (amount: number) => string;
  setView: (view: any) => void;
  activeMonth: string;
  calendarSystem?: 'AD' | 'BS';
  onOpenQuickActions?: () => void;
  downloadSummaryCSV?: () => void;
  isRolloverPending?: boolean;
  pendingRolloverMonth?: string;
  onStartRollover?: () => void;
  onDismissRollover?: () => void;
  onRemindTenant?: (tenant: Tenant) => void;
  onOpenTenant?: (tenantId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  properties,
  tenants,
  history,
  formatCurrency: rawFormatCurrency,
  setView,
  activeMonth,
  downloadSummaryCSV,
  isRolloverPending = false,
  pendingRolloverMonth = '',
  onStartRollover,
  onDismissRollover,
  onRemindTenant,
  onOpenTenant
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'analytics'>('overview');

  const currencyFormatter = (val: number) => {
    return rawFormatCurrency ? rawFormatCurrency(val) : `₹${val.toLocaleString('en-IN')}`;
  };

  // Core KPI Calculations using centralized billing engine (unchanged math)
  const stats = useMemo(() => {
    let totalRevenue = 0;
    let outstandingDue = 0;
    let paidCurrentBills = 0;
    const roomKeys = new Set<string>();

    tenants.forEach(t => {
      roomKeys.add(`${t.propertyId}:${t.roomNumber}`);
      const prop = properties.find(p => p.id === t.propertyId);
      if (prop) {
        const b = getTenantBillingDetails(t, prop);
        totalRevenue += b.paidAmount;
        outstandingDue += b.remaining;
        if (b.isPaid) paidCurrentBills++;
      } else {
        const paymentsSum = (t.payments || []).reduce((s, pay) => s + (Number(pay.amount) || 0), 0);
        const paid = Math.max(paymentsSum, t.paidAmount || 0, t.manualOverrides?.paidAmount || 0);
        const due = t.manualOverrides?.totalDue ?? Math.max(0, (t.rent || 0) + (t.previousDues || 0) - (t.advancePayment || 0));
        const remaining = Math.max(0, due - paid);
        totalRevenue += paid;
        outstandingDue += remaining;
        if (remaining <= 0) paidCurrentBills++;
      }
    });

    const occupiedCount = tenants.length;
    const distinctRooms = roomKeys.size;
    // Schema only tracks active tenants (no vacant room inventory), so avoid contradictory denominators like "18 / 12"
    const occupancyRate = occupiedCount > 0 ? 100 : 0;

    const totalCurrentBills = tenants.length;
    const collectionRate = totalCurrentBills > 0 ? Math.round((paidCurrentBills / totalCurrentBills) * 100) : 0;

    return {
      totalRevenue,
      outstandingDue,
      occupancyRate,
      collectionRate,
      occupiedCount,
      distinctRooms,
      paidCurrentBills,
      totalCurrentBills
    };
  }, [tenants, properties]);

  // Only expose Analytics toggle when real billing/history data exists
  const hasRealAnalyticsData = useMemo(() => {
    return (history && history.length > 0) || stats.totalRevenue > 0 || stats.outstandingDue > 0;
  }, [history, stats.totalRevenue, stats.outstandingDue]);

  // Top Outstanding Tenants (max 4, compact rows)
  const topOutstandingTenants = useMemo(() => {
    return tenants
      .map(t => {
        const prop = properties.find(p => p.id === t.propertyId);
        const b = prop ? getTenantBillingDetails(t, prop) : null;
        const outstanding = b ? (b.outstanding || b.totalDue) : t.rent;
        const paid = b ? b.paidAmount : (t.paidAmount || 0);
        const remaining = Math.max(0, outstanding - paid);

        return {
          ...t,
          outstanding: remaining,
          room: t.roomNumber,
          propertyName: prop?.name || 'Property'
        };
      })
      .filter(t => t.outstanding > 0)
      .sort((a, b) => b.outstanding - a.outstanding)
      .slice(0, 4);
  }, [tenants, properties]);

  // Real Property Performance for Analytics tab
  const propertyPerformance = useMemo(() => {
    return properties.map(p => {
      let collected = 0;
      let totalDue = 0;
      const propTenants = tenants.filter(t => t.propertyId === p.id);

      propTenants.forEach(t => {
        const b = getTenantBillingDetails(t, p);
        collected += b.paidAmount;
        totalDue += b.outstanding;
      });

      const rate = totalDue > 0 ? Math.min(100, Math.round((collected / totalDue) * 100)) : 0;

      return {
        id: p.id,
        name: p.name,
        collected,
        totalDue,
        collectionRate: rate,
        roomsOccupied: propTenants.length
      };
    });
  }, [properties, tenants]);

  const effectiveTab = hasRealAnalyticsData ? activeTab : 'overview';

  return (
    <div id="dashboard-view-wrapper" className="space-y-4 pb-8 text-left">
      {/* Compact single-line dismissible rollover warning bar (Home only, when pending) */}
      {isRolloverPending && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <RotateCw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-amber-200 font-medium truncate">
              Rollover pending for {formatMonthStr(pendingRolloverMonth) || pendingRolloverMonth}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => (onStartRollover ? onStartRollover() : setView('bulk-readings'))}
              className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Roll over
            </button>
            {onDismissRollover && (
              <button
                onClick={onDismissRollover}
                className="p-1 text-amber-300/80 hover:text-white rounded-md cursor-pointer"
                aria-label="Dismiss rollover reminder"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Row: Billing Month badge + Primary CTA + optional Overview/Analytics toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#161618] border border-[#2C2C2E] rounded-lg text-xs text-white font-semibold">
            <Calendar className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
            <span className="whitespace-nowrap">{formatMonthStr(activeMonth) || 'Current Cycle'}</span>
          </div>

          {hasRealAnalyticsData && (
            <div className="flex items-center gap-0.5 p-0.5 bg-[#161618] border border-[#2C2C2E] rounded-lg shrink-0">
              <button
                onClick={() => setActiveTab('overview')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveTab === 'overview'
                    ? 'bg-white/15 text-white'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Overview
              </button>
              <button
                onClick={() => setActiveTab('analytics')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveTab === 'analytics'
                    ? 'bg-white/15 text-white'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Analytics
              </button>
            </div>
          )}
        </div>

        {/* Single dominant primary CTA */}
        <button
          onClick={() => setView('bulk-readings')}
          className="w-full sm:w-auto h-10 px-4 bg-white hover:bg-neutral-200 text-[#050505] font-bold text-xs tracking-wide rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Zap className="w-4 h-4 fill-[#050505]" />
          <span>Enter Readings / Generate Bills</span>
        </button>
      </div>

      <AnimatePresence mode="wait">
        {effectiveTab === 'overview' ? (
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="space-y-4"
          >
            {/* Compact 2x2 Summary Grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#161618] p-3.5 sm:p-4 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Revenue Collected</span>
                <p className="text-[clamp(15px,4.5vw,24px)] font-bold text-white font-mono tabular-nums tracking-tight mt-1 whitespace-nowrap">
                  {formatCompactSummaryCurrency(stats.totalRevenue)}
                </p>
              </div>

              <div className="bg-[#161618] p-3.5 sm:p-4 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Outstanding Dues</span>
                <p className={`text-[clamp(15px,4.5vw,24px)] font-bold font-mono tabular-nums tracking-tight mt-1 whitespace-nowrap ${stats.outstandingDue > 0 ? 'text-rose-400' : 'text-white'}`}>
                  {formatCompactSummaryCurrency(stats.outstandingDue)}
                </p>
              </div>

              <div className="bg-[#161618] p-3.5 sm:p-4 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Occupancy Rate</span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                  <p className="text-[clamp(15px,4.5vw,24px)] font-bold text-white font-mono tabular-nums tracking-tight">
                    {stats.occupancyRate}%
                  </p>
                  <span className="text-[11px] text-[#A1A1AA] leading-tight whitespace-nowrap">
                    {stats.occupiedCount} active / {stats.distinctRooms} {stats.distinctRooms === 1 ? 'room' : 'rooms'}
                  </span>
                </div>
              </div>

              <div className="bg-[#161618] p-3.5 sm:p-4 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Collection Rate</span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                  <p className="text-[clamp(15px,4.5vw,24px)] font-bold text-white font-mono tabular-nums tracking-tight">
                    {stats.collectionRate}%
                  </p>
                  <span className="text-[11px] text-[#A1A1AA] leading-tight whitespace-nowrap">
                    {stats.paidCurrentBills}/{stats.totalCurrentBills} paid
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Actions: Core Workflow Only (Tenants, Collect, Meters) */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                onClick={() => setView('tenants')}
                className="h-11 px-3 bg-[#161618] hover:bg-white/[0.06] border border-[#2C2C2E] rounded-xl flex items-center justify-center gap-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                <span className="truncate">Tenants</span>
              </button>

              <button
                onClick={() => setView('payments')}
                className="h-11 px-3 bg-[#161618] hover:bg-white/[0.06] border border-[#2C2C2E] rounded-xl flex items-center justify-center gap-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <DollarSign className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                <span className="truncate">Collect</span>
              </button>

              <button
                onClick={() => setView('bulk-readings')}
                className="h-11 px-3 bg-[#161618] hover:bg-white/[0.06] border border-[#2C2C2E] rounded-xl flex items-center justify-center gap-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Zap className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                <span className="truncate">Meters</span>
              </button>
            </div>

            {/* Top Outstanding Tenants (max 4 compact rows) */}
            <div className="bg-[#161618] rounded-xl border border-[#2C2C2E] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#2C2C2E]">
                <h2 className="text-sm font-semibold text-white">Top Outstanding Tenants</h2>
                {topOutstandingTenants.length > 0 && (
                  <button
                    onClick={() => setView('tenants')}
                    className="text-xs text-[#A1A1AA] hover:text-white flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>View all</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {topOutstandingTenants.length === 0 ? (
                <div className="px-4 py-6 text-center flex items-center justify-center gap-2 text-xs text-[#A1A1AA]">
                  <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
                  <span>All balances settled</span>
                </div>
              ) : (
                <div className="divide-y divide-[#2C2C2E]">
                  {topOutstandingTenants.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => (onOpenTenant ? onOpenTenant(t.id) : setView('tenants'))}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{t.name}</p>
                        <p className="text-xs text-[#A1A1AA] truncate">
                          Room {t.room} · {t.propertyName}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-bold text-rose-400 font-mono tabular-nums">
                          {currencyFormatter(t.outstanding)}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onRemindTenant) {
                              onRemindTenant(t);
                            } else {
                              setView('tenants');
                            }
                          }}
                          className="h-8 px-2.5 bg-white/5 hover:bg-white/20 border border-[#2C2C2E] hover:border-white/35 text-xs font-medium text-[#E4E4E7] hover:text-white rounded-lg flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                          title={`Remind ${t.name}`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Remind</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="analytics"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="space-y-4"
          >
            {/* Real Recovery Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-[#161618] p-3.5 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Total Billed</span>
                <p className="text-[clamp(15px,4.2vw,20px)] font-bold text-white font-mono tabular-nums mt-1 whitespace-nowrap">
                  {formatCompactSummaryCurrency(stats.totalRevenue + stats.outstandingDue)}
                </p>
              </div>
              <div className="bg-[#161618] p-3.5 rounded-xl border border-[#2C2C2E] min-w-0">
                <span className="text-xs text-[#A1A1AA] font-medium block">Collected</span>
                <p className="text-[clamp(15px,4.2vw,20px)] font-bold text-white font-mono tabular-nums mt-1 whitespace-nowrap">
                  {formatCompactSummaryCurrency(stats.totalRevenue)}
                </p>
              </div>
              <div className="bg-[#161618] p-3.5 rounded-xl border border-[#2C2C2E] col-span-2 sm:col-span-1">
                <span className="text-xs text-[#A1A1AA] font-medium block">Collection Recovery</span>
                <p className="text-lg font-bold text-white font-mono tabular-nums mt-1">
                  {(() => {
                    const totalBilled = stats.totalRevenue + stats.outstandingDue;
                    if (totalBilled <= 0) return '0.0%';
                    return `${((stats.totalRevenue / totalBilled) * 100).toFixed(1)}%`;
                  })()}
                </p>
              </div>
            </div>

            {/* Property Performance */}
            <div className="bg-[#161618] rounded-xl border border-[#2C2C2E] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#2C2C2E]">
                <h2 className="text-sm font-semibold text-white">Property Performance</h2>
                {downloadSummaryCSV && (
                  <button
                    onClick={downloadSummaryCSV}
                    className="h-8 px-3 bg-white/5 hover:bg-white/10 border border-[#2C2C2E] text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#2C2C2E]">
                {propertyPerformance.length === 0 ? (
                  <p className="text-xs text-[#A1A1AA] text-center py-6">No properties registered.</p>
                ) : (
                  propertyPerformance.map(p => (
                    <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{p.name}</p>
                        <p className="text-xs text-[#A1A1AA]">
                          {p.roomsOccupied} {p.roomsOccupied === 1 ? 'tenant' : 'tenants'} · {p.collectionRate}% cleared
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-white font-mono tabular-nums">
                          {currencyFormatter(p.collected)}
                        </p>
                        <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                          of {currencyFormatter(p.totalDue)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
