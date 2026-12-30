import React, { useState, useMemo } from 'react';
import { Property, Tenant } from '../types';
import { formatCurrency, formatCompactSummaryCurrency, getTenantBillingDetails } from '../lib/utils';
import {
  Search,
  Download,
  Trash2,
  CreditCard,
  Loader2,
  AlertCircle
} from 'lucide-react';

interface PaymentsViewProps {
  tenants: Tenant[];
  properties: Property[];
  setPaymentModal: (modal: any) => void;
  updateTenant: (id: string, updates: any) => void;
  pushToUndo: () => void;
  activeMonth: string;
  downloadReceipt?: (tenant: any) => Promise<void>;
  processingId?: string | null;
}

export const PaymentsView: React.FC<PaymentsViewProps> = ({
  tenants,
  properties,
  setPaymentModal,
  updateTenant,
  pushToUndo,
  downloadReceipt,
  processingId
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState('all');
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');

  const todayStr = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }, []);

  const allPayments = useMemo(() => {
    const list: Array<{
      id: string;
      tenantId: string;
      tenantName: string;
      propertyName: string;
      roomNumber: string;
      amount: number;
      date: string;
      localDateKey: string;
      paymentMethod: string;
      notes?: string;
      rawTenant: Tenant;
    }> = [];

    tenants.forEach(t => {
      const payments = t.payments || [];
      const prop = properties.find(p => p.id === t.propertyId);
      const propName = prop ? prop.name : 'Unknown';

      payments.forEach(p => {
        const timestamp = p.date || Date.now();
        let dateObj = new Date(timestamp);
        if (isNaN(dateObj.getTime())) {
          dateObj = new Date();
        }
        const dateStr = dateObj.toISOString();
        const localDateKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;

        list.push({
          id: p.id,
          tenantId: t.id,
          tenantName: t.name,
          propertyName: propName,
          roomNumber: t.roomNumber,
          amount: p.amount,
          date: dateStr,
          localDateKey,
          paymentMethod: p.paymentMethod || 'Cash',
          notes: p.note || p.notes,
          rawTenant: t
        });
      });
    });

    return list.sort((a, b) => {
      if (sortBy === 'amount') {
        return b.amount - a.amount;
      }
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });
  }, [tenants, properties, sortBy]);

  const stats = useMemo(() => {
    let todayCollection = 0;
    let pendingPayments = 0;
    let totalCollectedThisMonth = 0;

    allPayments.forEach(p => {
      if (p.localDateKey === todayStr) {
        todayCollection += p.amount;
      }
    });

    tenants.forEach(t => {
      const p = properties.find(prop => prop.id === t.propertyId);
      if (p) {
        const billing = getTenantBillingDetails(t, p);
        totalCollectedThisMonth += billing.paidAmount;
        pendingPayments += billing.remaining;
      } else {
        const paymentsSum = (t.payments || []).reduce((sum, pay) => sum + (Number(pay.amount) || 0), 0);
        const paid = Math.max(paymentsSum, t.paidAmount || 0, t.manualOverrides?.paidAmount || 0);
        const due = t.manualOverrides?.totalDue ?? Math.max(0, (t.rent || 0) + (t.previousDues || 0) - (t.advancePayment || 0));
        totalCollectedThisMonth += paid;
        pendingPayments += Math.max(0, due - paid);
      }
    });

    const collectionRatio = (totalCollectedThisMonth + pendingPayments) > 0
      ? Math.round((totalCollectedThisMonth / (totalCollectedThisMonth + pendingPayments)) * 100)
      : 0;

    return {
      todayCollection,
      pendingPayments,
      totalCollectedThisMonth,
      collectionRatio
    };
  }, [allPayments, tenants, properties, todayStr]);

  const filteredPayments = useMemo(() => {
    return allPayments.filter(p => {
      const matchSearch = p.tenantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          p.roomNumber.toLowerCase().includes(searchQuery.toLowerCase());
      const matchProperty = selectedPropertyId === 'all' || p.rawTenant.propertyId === selectedPropertyId;
      return matchSearch && matchProperty;
    });
  }, [allPayments, searchQuery, selectedPropertyId]);

  const handleRefund = (paymentId: string, tenantId: string, tenantName: string, amount: number) => {
    if (confirm(`Are you sure you want to refund ${formatCurrency(amount)} to ${tenantName}? This will update outstanding dues.`)) {
      pushToUndo();

      const tenant = tenants.find(t => t.id === tenantId);
      if (!tenant) return;

      const currentPayments = tenant.payments || [];
      const updatedPayments = currentPayments.filter(p => p.id !== paymentId);

      const nextPaidAmount = updatedPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const prop = properties.find(pr => pr.id === tenant.propertyId);
      const nextTenantDraft: Tenant = {
        ...tenant,
        payments: updatedPayments,
        paidAmount: nextPaidAmount,
        isPaid: false,
        manualOverrides: tenant.manualOverrides
          ? { ...tenant.manualOverrides, paidAmount: nextPaidAmount, isPaid: undefined }
          : undefined
      };
      const billing = prop ? getTenantBillingDetails(nextTenantDraft, prop) : null;
      const nextRemaining = billing ? billing.remaining : Math.max(0, (tenant.manualOverrides?.totalDue ?? tenant.rent) - nextPaidAmount);
      const nextIsPaid = nextRemaining <= 0;

      updateTenant(tenantId, {
        payments: updatedPayments,
        paidAmount: nextPaidAmount,
        isPaid: nextIsPaid,
        ...(tenant.manualOverrides ? {
          manualOverrides: {
            ...tenant.manualOverrides,
            paidAmount: nextPaidAmount,
            isPaid: nextIsPaid
          }
        } : {})
      });
    }
  };

  return (
    <div className="space-y-4 text-left pb-[110px]">
      {/* Primary CTA at top (no duplicate heading since top bar displays Payments Ledger) */}
      <div className="flex justify-end">
        <button
          onClick={() => setPaymentModal({ open: true })}
          className="w-full sm:w-auto h-10 px-4 bg-white hover:bg-neutral-200 text-[#0A0A0A] font-bold text-xs tracking-wide rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <CreditCard className="w-4 h-4" />
          <span>Collect New Payment</span>
        </button>
      </div>

      {/* Compact 2x2 Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#141414] p-3.5 rounded-xl border border-white/[0.08] min-w-0">
          <span className="text-xs text-[#A1A1AA] font-medium block">Today's Collection</span>
          <p className="text-[clamp(15px,4.2vw,20px)] font-bold text-[#FAFAFA] font-mono tabular-nums mt-1 whitespace-nowrap">
            {formatCompactSummaryCurrency(stats.todayCollection)}
          </p>
        </div>

        <div className="bg-[#141414] p-3.5 rounded-xl border border-white/[0.08] min-w-0">
          <span className="text-xs text-[#A1A1AA] font-medium block">Pending Payments</span>
          <p className="text-[clamp(15px,4.2vw,20px)] font-bold text-[#FAFAFA] font-mono tabular-nums mt-1 whitespace-nowrap">
            {formatCompactSummaryCurrency(stats.pendingPayments)}
          </p>
        </div>

        <div className="bg-[#141414] p-3.5 rounded-xl border border-white/[0.08] min-w-0">
          <span className="text-xs text-[#A1A1AA] font-medium block">Monthly Collection</span>
          <p className="text-[clamp(15px,4.2vw,20px)] font-bold text-[#FAFAFA] font-mono tabular-nums mt-1 whitespace-nowrap">
            {formatCompactSummaryCurrency(stats.totalCollectedThisMonth)}
          </p>
        </div>

        <div className="bg-[#141414] p-3.5 rounded-xl border border-white/[0.08] flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#A1A1AA] font-medium whitespace-nowrap">Efficiency</span>
            <span className="font-mono font-bold text-[#FAFAFA] tabular-nums shrink-0">{stats.collectionRatio}%</span>
          </div>
          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2.5">
            <div
              className="h-full bg-white rounded-full transition-all duration-300"
              style={{ width: `${stats.collectionRatio}%` }}
            />
          </div>
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A1A1AA]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tenant or room number in ledger..."
            className="w-full h-10 bg-[#141414] border border-white/[0.08] focus:border-white/30 rounded-xl pl-10 pr-3 text-xs text-[#FAFAFA] placeholder-[#71717A] focus:outline-none transition-colors"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedPropertyId}
            onChange={(e) => setSelectedPropertyId(e.target.value)}
            className="h-10 bg-[#141414] border border-white/[0.08] rounded-xl px-3 text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 cursor-pointer flex-1 sm:flex-none"
          >
            <option value="all">All Properties</option>
            {properties.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'amount')}
            className="h-10 bg-[#141414] border border-white/[0.08] rounded-xl px-3 text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 cursor-pointer flex-1 sm:flex-none"
          >
            <option value="date">Sort by Date</option>
            <option value="amount">Sort by Amount</option>
          </select>
        </div>
      </div>

      {/* Transaction List */}
      <div className="bg-[#141414] rounded-xl border border-white/[0.08] overflow-hidden">
        {filteredPayments.length === 0 ? (
          <div className="text-center py-10 px-4 text-[#A1A1AA]">
            <AlertCircle className="w-6 h-6 mx-auto opacity-40 mb-2" />
            <p className="text-sm font-medium text-[#FAFAFA]">No payments recorded</p>
            <p className="text-xs text-[#71717A] mt-0.5">Collect a payment to see it here.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.08]">
            {filteredPayments.map((p) => (
              <div
                key={p.id}
                className="px-3.5 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 hover:bg-white/[0.02] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm text-[#FAFAFA] leading-snug break-words">{p.tenantName}</p>
                  <p className="text-xs text-[#A1A1AA] leading-snug mt-0.5 break-words">
                    R{p.roomNumber} · {p.propertyName} · {p.paymentMethod}
                    {p.notes ? ` · ${p.notes}` : ''}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                  <div className="sm:text-right">
                    <span className="font-mono tabular-nums text-sm font-bold text-white block whitespace-nowrap">
                      +{formatCurrency(p.amount)}
                    </span>
                    <span className="text-[11px] font-mono text-[#A1A1AA] block whitespace-nowrap">
                      {new Date(p.date).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5">
                    {downloadReceipt && (
                      <button
                        onClick={() => downloadReceipt(p.rawTenant)}
                        disabled={processingId === p.rawTenant?.id}
                        className="w-7 h-7 hover:bg-white/10 rounded-lg text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                        title="Download Receipt"
                        aria-label="Download Receipt"
                      >
                        {processingId === p.rawTenant?.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => handleRefund(p.id, p.tenantId, p.tenantName, p.amount)}
                      className="w-7 h-7 hover:bg-[#F87171]/15 text-[#A1A1AA] hover:text-[#F87171] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                      title="Refund / Void Payment"
                      aria-label="Refund / Void Payment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
