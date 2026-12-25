import React, { useState, useMemo } from 'react';
import { Property, Tenant, PaymentRecord } from '../types';
import { formatCurrency, getTenantBillingDetails, generateId, cn } from '../lib/utils';
import { 
  Plus, Search, Filter, Download, MoreVertical, Trash2, Edit2, 
  AlertCircle, FileText, CheckCircle2, List, Home, History, 
  Upload, Users, Undo2, Redo2, Database, Calendar, CreditCard, 
  MessageCircle, Send, ArrowDownUp, Clipboard, ChevronRight, X, 
  Check, Bell, ShieldAlert, Sparkles, SlidersHorizontal, Info, Zap, RotateCw, ArrowLeft, Loader2,
  HelpCircle, Archive
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { EditTenantDetailsModal, EditTenantContractModal } from './Modals';
import { getNextNepaliMonth, getCurrentCycleMonth } from './GuidedBillingFlow';

interface TenantsViewProps {
  tenants: Tenant[];
  allTenants?: Tenant[];
  properties: Property[];
  selectedPropertyId: string;
  setSelectedPropertyId: (id: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  updateTenant: (id: string, updates: any) => void;
  updateTenants?: (updates: { id: string; updates: Partial<Tenant> }[]) => void;
  deleteTenant: (id: string) => void;
  setTenantModal: (modal: any) => void;
  downloadSummaryCSV: () => void;
  setBatchModal: (modal: any) => void;
  setBulkTableModal: (modal: any) => void;
  rolloverPrompt?: { open: boolean; month: string };
  setRolloverPrompt?: (p: { open: boolean; month: string }) => void;
  setPaymentModal: (modal: any) => void;
  selectedTenantIds: Set<string>;
  setSelectedTenantIds: (ids: Set<string>) => void;
  shareViaWhatsApp: (tenant: any) => void;
  handleBulkWhatsApp: () => void;
  isBulkSending: boolean;
  bulkProgress: { current: number; total: number };
  processingId: string | null;
  setProcessingId: (id: string | null) => void;
  onOpenProfile: (tenant: any, property: any) => void;
  activeMonth: string;
  recalculateBalances?: () => void;
  downloadReceipt?: (tenant: any) => Promise<void>;
  handleBulkDownload?: () => Promise<void>;
  printAllReceipts?: () => void;
  addAuditLog?: (tenantId: string, tenantName: string, month: string, fieldName: string, oldValue: string, newValue: string) => void;
  showToast?: (msg: string, type?: any) => void;
  onNavigateToBulkReadings?: () => void;
  viewingTenantId?: string | null;
  setViewingTenantId?: (id: string | null) => void;
  onBack?: () => void;
  calendarSystem?: string;
  pushToUndo?: () => void;
}

export const TenantsView: React.FC<TenantsViewProps> = ({
  tenants,
  allTenants,
  properties,
  selectedPropertyId,
  setSelectedPropertyId,
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  updateTenant,
  updateTenants,
  deleteTenant,
  setTenantModal,
  downloadSummaryCSV,
  setBatchModal,
  setBulkTableModal,
  setPaymentModal,
  selectedTenantIds,
  setSelectedTenantIds,
  shareViaWhatsApp,
  handleBulkWhatsApp,
  isBulkSending,
  bulkProgress,
  processingId,
  setProcessingId,
  onOpenProfile,
  activeMonth,
  recalculateBalances,
  downloadReceipt,
  handleBulkDownload,
  printAllReceipts,
  addAuditLog,
  showToast,
  onNavigateToBulkReadings,
  viewingTenantId: controlledViewingTenantId,
  setViewingTenantId: controlledSetViewingTenantId,
  onBack,
  calendarSystem,
  rolloverPrompt,
  setRolloverPrompt,
  pushToUndo
}) => {
  const [focusedTenantId, setFocusedTenantId] = useState<string | null>(null);
  const [internalViewingTenantId, setInternalViewingTenantId] = useState<string | null>(null);
  const activeViewingTenantId = controlledViewingTenantId !== undefined ? controlledViewingTenantId : internalViewingTenantId;
  const updateViewingTenantId = (id: string | null) => {
    if (controlledSetViewingTenantId) {
      controlledSetViewingTenantId(id);
    } else {
      setInternalViewingTenantId(id);
    }
  };
  const [showEditDetailsModal, setShowEditDetailsModal] = useState(false);
  const [showEditContractModal, setShowEditContractModal] = useState(false);
  const [quickFilter, setQuickFilter] = useState<'all' | 'overdue' | 'paid' | 'high_arrears'>('all');
  const [settleConfirm, setSettleConfirm] = useState<{
    open: boolean;
    items: { tenant: Tenant; property?: Property; remaining: number; paidAmount: number }[];
    totalAmount: number;
  }>({ open: false, items: [], totalAmount: 0 });

  const requestFullSettlement = (targetTenants: Tenant[]) => {
    const items = targetTenants
      .map(t => {
        const prop = properties.find(p => p.id === t.propertyId);
        const b = prop ? getTenantBillingDetails(t, prop) : null;
        const outstanding = b
          ? (b.outstanding || b.totalDue)
          : (t.manualOverrides?.totalDue !== undefined ? t.manualOverrides.totalDue : t.rent);
        const paidAmount = b
          ? b.paidAmount
          : (t.manualOverrides?.paidAmount !== undefined ? t.manualOverrides.paidAmount : (t.paidAmount || 0));
        const remaining = Math.max(0, outstanding - paidAmount);
        return { tenant: t, property: prop, remaining, paidAmount };
      })
      .filter(item => item.remaining > 0);

    if (items.length === 0) {
      if (showToast) showToast('All selected tenants are already settled.', 'info');
      return;
    }

    const totalAmount = items.reduce((sum, item) => sum + item.remaining, 0);
    setSettleConfirm({ open: true, items, totalAmount });
  };

  const executeFullSettlement = () => {
    if (!settleConfirm.open || settleConfirm.items.length === 0) return;

    const now = Date.now();
    const updates: { id: string; updates: Partial<Tenant> }[] = [];

    if (pushToUndo) pushToUndo();

    settleConfirm.items.forEach(({ tenant: t, remaining, paidAmount }) => {
      const existingPayments = Array.isArray(t.payments) ? [...t.payments] : [];
      const priorSum = existingPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

      // Reconcile any legacy paidAmount without matching payment records so verification passes cleanly
      if (paidAmount > priorSum + 0.01) {
        existingPayments.push({
          id: generateId(),
          amount: Math.round((paidAmount - priorSum) * 100) / 100,
          date: now,
          note: 'Prior Payment Sync',
          remainingBalance: remaining
        });
      }

      const settledAmount = Math.round(remaining * 100) / 100;
      const nextPaid = Math.round((paidAmount + settledAmount) * 100) / 100;

      existingPayments.push({
        id: generateId(),
        amount: settledAmount,
        date: now,
        note: 'Full Settlement',
        remainingBalance: 0
      });

      const tenantUpdates: Partial<Tenant> = {
        payments: existingPayments,
        paidAmount: nextPaid,
        isPaid: true
      };

      if (t.manualOverrides) {
        tenantUpdates.manualOverrides = {
          ...t.manualOverrides,
          paidAmount: nextPaid,
          isPaid: true
        };
      }

      updates.push({ id: t.id, updates: tenantUpdates });

      if (addAuditLog) {
        addAuditLog(
          t.id,
          t.name,
          activeMonth || 'Current',
          'Full Settlement',
          formatCurrency(remaining),
          formatCurrency(0)
        );
      }
    });

    if (updateTenants) {
      updateTenants(updates);
    } else {
      updates.forEach(u => updateTenant(u.id, u.updates));
    }

    const settledCount = updates.length;
    const settledTotal = settleConfirm.totalAmount;

    setSettleConfirm({ open: false, items: [], totalAmount: 0 });
    setSelectedTenantIds(new Set());

    if (showToast) {
      showToast(
        `${settledCount} tenant${settledCount === 1 ? '' : 's'} settled for ${formatCurrency(settledTotal)}`,
        'success'
      );
    }
  };

  // Export CSV Handler
  const handleExportCSV = () => {
    const targetList = selectedTenantIds.size > 0 
      ? filteredTenants.filter(t => selectedTenantIds.has(t.id))
      : filteredTenants;

    if (targetList.length === 0) {
      if (showToast) showToast("No tenants available to export.", "error");
      return;
    }

    const headers = [
      "Property",
      "Tenant Name",
      "Phone",
      "Room",
      "Base Rent",
      "Elec Prev Reading",
      "Elec Curr Reading",
      "Elec Units",
      "Elec Charges",
      "Water Prev Reading",
      "Water Curr Reading",
      "Water Units",
      "Water Charges",
      "Other Fees",
      "Opening Balance / Arrears",
      "Total Due",
      "Paid Amount",
      "Outstanding Balance",
      "Status"
    ];

    const escapeCSV = (val: any) => {
      if (val === undefined || val === null) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    let csvContent = headers.map(escapeCSV).join(",") + "\n";

    targetList.forEach(t => {
      const prop = properties.find(p => p.id === t.propertyId);
      const b = prop ? getTenantBillingDetails(t, prop) : {
        baseRent: t.rent,
        elecUnits: Math.max(0, t.currElecReading - t.prevElecReading),
        electricityCharges: 0,
        waterUnits: Math.max(0, t.currWaterReading - t.prevWaterReading),
        waterCharges: 0,
        otherFees: 0,
        openingBalance: t.previousDues || 0,
        totalDue: 0,
        paidAmount: t.paidAmount || 0,
        outstandingBalance: 0
      };

      const status = b.outstandingBalance <= 0 ? "Paid" : b.paidAmount > 0 ? "Partial" : "Unpaid";

      const row = [
        prop?.name || "N/A",
        t.name,
        t.whatsappNumber || (t as any).phone || "",
        t.roomNumber,
        b.baseRent,
        t.prevElecReading,
        t.currElecReading,
        b.elecUnits,
        b.electricityCharges,
        t.prevWaterReading,
        t.currWaterReading,
        b.waterUnits,
        b.waterCharges,
        b.otherFees,
        b.openingBalance,
        b.totalDue,
        b.paidAmount,
        b.outstandingBalance,
        status
      ];

      csvContent += row.map(escapeCSV).join(",") + "\n";
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateStr = new Date().toISOString().split('T')[0];
    link.download = `tenants_ledger_${dateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (showToast) {
      showToast(`Exported CSV for ${targetList.length} tenant(s)`, "success");
    }
  };

  // Filter calculation count
  const filterCount = useMemo(() => {
    let count = 0;
    if (selectedPropertyId && selectedPropertyId !== 'all') count++;
    if (statusFilter && statusFilter !== 'all') count++;
    return count;
  }, [selectedPropertyId, statusFilter]);

  // Multiselect toggle helper
  const toggleSelection = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(selectedTenantIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedTenantIds(next);
  };

  // Quick chips count computation
  const quickChipCounts = useMemo(() => {
    let overdueCount = 0;
    let paidCount = 0;
    let highArrearsCount = 0;

    tenants.forEach(t => {
      const p = properties.find(prop => prop.id === t.propertyId);
      const b = p ? getTenantBillingDetails(t, p) : null;
      const outstanding = b ? (b.outstanding || b.totalDue) : t.rent;
      const paidAmt = b ? b.paidAmount : (t.paidAmount || 0);
      const remaining = Math.max(0, outstanding - paidAmt);
      if (remaining > 0) overdueCount++;
      if (remaining <= 0) paidCount++;
      if (remaining >= 5000 || (t.rent > 0 && remaining > t.rent)) highArrearsCount++;
    });

    return {
      all: tenants.length,
      overdue: overdueCount,
      paid: paidCount,
      highArrears: highArrearsCount
    };
  }, [tenants, properties]);

  const quickChips: { id: 'all' | 'overdue' | 'paid' | 'high_arrears'; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: quickChipCounts.all },
    { id: 'overdue', label: 'Overdue', count: quickChipCounts.overdue },
    { id: 'paid', label: 'Paid', count: quickChipCounts.paid },
    { id: 'high_arrears', label: 'High Arrears', count: quickChipCounts.highArrears },
  ];

  // Filter & Search computation
  const filteredTenants = useMemo(() => {
    return tenants.filter(t => {
      const matchSearch = t.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          t.roomNumber.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchProperty = selectedPropertyId === 'all' || !selectedPropertyId || t.propertyId === selectedPropertyId;
      
      // Order 1 & 3: Compute Outstanding and Remaining (Remaining = Outstanding - Paid)
      const p = properties.find(prop => prop.id === t.propertyId);
      const b = p ? getTenantBillingDetails(t, p) : null;
      const outstanding = b ? (b.outstanding || b.totalDue) : (t.manualOverrides?.totalDue !== undefined ? t.manualOverrides.totalDue : t.rent);
      const paid = b ? b.paidAmount : (t.manualOverrides?.paidAmount !== undefined ? t.manualOverrides.paidAmount : (t.paidAmount || 0));
      const remaining = Math.max(0, outstanding - paid);
      
      const isOverdue = remaining > 0;
      const isHighArrears = remaining >= 5000 || (t.rent > 0 && remaining > t.rent);

      let matchesStatus = true;
      if (statusFilter === 'paid') {
        matchesStatus = !isOverdue;
      } else if (statusFilter === 'unpaid') {
        matchesStatus = isOverdue;
      }

      let matchesQuick = true;
      if (quickFilter === 'overdue') {
        matchesQuick = isOverdue;
      } else if (quickFilter === 'paid') {
        matchesQuick = !isOverdue;
      } else if (quickFilter === 'high_arrears') {
        matchesQuick = isHighArrears;
      }

      return matchSearch && matchProperty && matchesStatus && matchesQuick;
    });
  }, [tenants, properties, searchQuery, selectedPropertyId, statusFilter, quickFilter]);

  const allVisibleSelected = useMemo(
    () => filteredTenants.length > 0 && filteredTenants.every(t => selectedTenantIds.has(t.id)),
    [filteredTenants, selectedTenantIds]
  );

  const toggleAll = () => {
    if (allVisibleSelected) {
      setSelectedTenantIds(new Set());
    } else {
      setSelectedTenantIds(new Set(filteredTenants.map(t => t.id)));
    }
  };

  // Active viewing tenant calculations
  const viewingTenant = useMemo(() => {
    if (!activeViewingTenantId) return null;
    return tenants.find(t => t.id === activeViewingTenantId) || null;
  }, [activeViewingTenantId, tenants]);

  const viewingProperty = useMemo(() => {
    if (!viewingTenant) return null;
    return properties.find(p => p.id === viewingTenant.propertyId) || null;
  }, [viewingTenant, properties]);

  const viewingBilling = useMemo(() => {
    if (!viewingTenant || !viewingProperty) return null;
    return getTenantBillingDetails(viewingTenant, viewingProperty);
  }, [viewingTenant, viewingProperty]);

  if (viewingTenant && viewingBilling && viewingProperty) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        className="space-y-6 text-left max-w-6xl mx-auto pb-12"
      >
        {/* Top Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111111] px-4 py-3.5 rounded-2xl border border-white/10">
          <button
            onClick={() => onBack ? onBack() : updateViewingTenantId(null)}
            className="px-3.5 py-2 bg-[#181818] hover:bg-white/10 border border-white/10 text-white rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer w-fit"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-white" />
            Back to Tenants
          </button>

          <div className="flex items-center gap-3">
            <span className="text-[11px] font-mono uppercase text-[#A1A1AA] tracking-wider hidden sm:inline">
              Tenant Details
            </span>
            <button
              onClick={() => setShowEditDetailsModal(true)}
              className="px-3.5 py-2 bg-[#181818] hover:bg-white/10 border border-white/20 text-white rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              Edit Details
            </button>
          </div>
        </div>

        {/* Tenant Profile Hero Card */}
        <div className="bg-[#111111] p-5 sm:p-7 rounded-2xl border border-white/10 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-14 h-14 rounded-2xl bg-white/10 border border-white/15 text-white font-bold text-lg uppercase flex items-center justify-center shrink-0">
                {viewingTenant.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight break-words">{viewingTenant.name}</h2>
                  <span className="px-2.5 py-0.5 bg-white/5 border border-white/10 rounded-lg text-xs font-mono font-semibold text-[#D4D4D8] whitespace-nowrap">
                    RM {viewingTenant.roomNumber}
                  </span>
                </div>
                <p className="text-xs text-[#A1A1AA] font-medium mt-1">
                  Property: <span className="text-white font-semibold">{viewingProperty.name}</span>
                </p>
                {(viewingTenant.whatsappNumber || (viewingTenant as any).phone) && (
                  <p className="text-xs text-[#D4D4D8] font-mono font-medium mt-0.5">
                    Phone / WhatsApp: {viewingTenant.whatsappNumber || (viewingTenant as any).phone}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col items-start md:items-end justify-center shrink-0">
              <span className="text-[10px] font-mono uppercase text-[#A1A1AA] tracking-widest mb-1">Payment Status</span>
              <span className={cn(
                "px-3.5 py-1 rounded-xl text-xs font-bold uppercase tracking-wider border",
                viewingBilling.outstandingBalance <= 0
                  ? "bg-white/12 border-white/25 text-white"
                  : viewingBilling.paidAmount > 0
                  ? "bg-white/8 border-white/15 text-[#E4E4E7]"
                  : "bg-rose-500/10 border-rose-500/20 text-rose-400"
              )}>
                {viewingBilling.outstandingBalance <= 0 ? 'Fully Settled' : viewingBilling.paidAmount > 0 ? 'Partial Payment' : 'Unpaid / Arrears'}
              </span>
            </div>
          </div>

          {/* Active Balance Overview Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#181818] p-6 rounded-2xl border border-white/5">
            <div className="space-y-1">
              <p className="text-[10px] font-mono uppercase text-[#A3A3A3] tracking-widest">Active Outstanding Balance</p>
              <h3 className={cn(
                "text-3xl font-black font-mono tracking-tight",
                viewingBilling.outstandingBalance <= 0 ? "text-white" : "text-rose-400"
              )}>
                {formatCurrency(viewingBilling.outstandingBalance)}
              </h3>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-mono uppercase text-[#A3A3A3] tracking-widest">Total Period Billing</p>
              <h3 className="text-2xl font-black font-mono text-white tracking-tight">
                {formatCurrency(viewingBilling.totalDue)}
              </h3>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-mono uppercase text-[#A3A3A3] tracking-widest">Total Amount Paid</p>
              <h3 className="text-2xl font-black font-mono text-white tracking-tight">
                {formatCurrency(viewingBilling.paidAmount)}
              </h3>
            </div>
          </div>

          {/* Quick Action Buttons Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={() => setPaymentModal({ open: true, tenant: viewingTenant, property: viewingProperty })}
              className="py-3 px-4 bg-white hover:bg-neutral-100 text-[#050505] font-black text-xs tracking-wider uppercase rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              Record Payment
            </button>

            <button
              onClick={() => shareViaWhatsApp(viewingTenant)}
              className="py-3 px-4 bg-[#181818] hover:bg-white/10 border border-white/10 text-white font-black text-xs tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 text-white" />
              Send Bill (WhatsApp)
            </button>

            {downloadReceipt && (
              <button
                onClick={() => downloadReceipt(viewingTenant)}
                disabled={processingId === viewingTenant.id}
                className="py-3 px-4 bg-[#181818] hover:bg-white/10 border border-white/10 text-white font-black text-xs tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {processingId === viewingTenant.id ? (
                  <>
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                    Preparing...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 text-[#D4D4D8]" />
                    Download Receipt
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Itemized Breakdown & Utility Analytics */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Itemized Billing Breakdown */}
          <div className="lg:col-span-7 bg-[#111111] p-6 rounded-3xl border border-white/5 space-y-4">
            <div className="border-b border-white/10 pb-3">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">Itemized Financial Breakdown</h3>
              <p className="text-[10px] text-[#A3A3A3] mt-0.5">Complete breakdown of charges, utilities, and previous arrears</p>
            </div>

            <div className="space-y-3">
              <div className="flex justify-between items-baseline gap-3 text-xs p-3 bg-[#181818] rounded-xl border border-white/5">
                <span className="text-[#D4D4D8] font-medium">Contract Base Rent</span>
                <span className="font-mono text-white font-bold tabular-nums whitespace-nowrap shrink-0">{formatCurrency(viewingBilling.baseRent)}</span>
              </div>

              <div className="p-3 bg-[#181818] rounded-xl border border-white/5 space-y-1">
                <div className="flex justify-between items-baseline gap-3 text-xs">
                  <span className="text-[#D4D4D8] font-semibold">Electricity Charges</span>
                  <span className="font-mono text-white font-bold tabular-nums whitespace-nowrap shrink-0">{formatCurrency(viewingBilling.electricityCharges)}</span>
                </div>
                <p className="text-[11px] font-mono text-[#A1A1AA] leading-relaxed break-words tabular-nums">
                  {viewingTenant.prevElecReading > 0 && viewingTenant.currElecReading < viewingTenant.prevElecReading
                    ? `Prev: ${viewingTenant.prevElecReading} → Curr: ${viewingTenant.prevElecReading} (${viewingBilling.elecUnits} Units @ ${formatCurrency(viewingProperty.electricRate)}/unit)`
                    : `Prev: ${viewingTenant.prevElecReading} → Curr: ${viewingTenant.currElecReading} (${viewingBilling.elecUnits} Units @ ${formatCurrency(viewingProperty.electricRate)}/unit)`}
                </p>
              </div>

              <div className="p-3 bg-[#181818] rounded-xl border border-white/5 space-y-1">
                <div className="flex justify-between items-baseline gap-3 text-xs">
                  <span className="text-[#D4D4D8] font-semibold">Water Charges</span>
                  <span className="font-mono text-white font-bold tabular-nums whitespace-nowrap shrink-0">{formatCurrency(viewingBilling.waterCharges)}</span>
                </div>
                <p className="text-[11px] font-mono text-[#A1A1AA] leading-relaxed break-words tabular-nums">
                  {viewingTenant.prevWaterReading > 0 && viewingTenant.currWaterReading < viewingTenant.prevWaterReading
                    ? `Prev: ${viewingTenant.prevWaterReading} → Curr: ${viewingTenant.prevWaterReading} (${viewingBilling.waterUnits} Units @ ${formatCurrency(viewingProperty.waterRate)}/unit)`
                    : `Prev: ${viewingTenant.prevWaterReading} → Curr: ${viewingTenant.currWaterReading} (${viewingBilling.waterUnits} Units @ ${formatCurrency(viewingProperty.waterRate)}/unit)`}
                </p>
              </div>

              {viewingBilling.otherFees > 0 && (
                <div className="flex justify-between items-baseline gap-3 text-xs p-3 bg-[#181818] rounded-xl border border-white/5">
                  <span className="text-[#D4D4D8] font-medium">Other Fees & Maintenance</span>
                  <span className="font-mono text-white font-bold tabular-nums whitespace-nowrap shrink-0">{formatCurrency(viewingBilling.otherFees)}</span>
                </div>
              )}

              {viewingBilling.openingBalance > 0 && (
                <div className="flex justify-between items-baseline gap-3 text-xs p-3 bg-white/5 rounded-xl border border-white/15 font-semibold">
                  <span className="text-[#E4E4E7]">Opening Arrears (Previous Dues)</span>
                  <span className="font-mono text-white tabular-nums whitespace-nowrap shrink-0">+{formatCurrency(viewingBilling.openingBalance)}</span>
                </div>
              )}

              {viewingBilling.advance > 0 && (
                <div className="flex justify-between items-center text-xs p-3 bg-white/10 rounded-xl border border-white/25 font-bold">
                  <span className="text-white">Advance / Prepaid Amount (Deducted)</span>
                  <span className="font-mono text-white">-{formatCurrency(viewingBilling.advance)}</span>
                </div>
              )}

              <div className="pt-3 border-t border-dashed border-white/10 space-y-2">
                <div className="flex justify-between items-center text-xs font-black">
                  <span className="text-white uppercase">Total Period Billing</span>
                  <span className="font-mono text-white text-sm">{formatCurrency(viewingBilling.totalDue)}</span>
                </div>
                <div className="flex justify-between items-center text-xs font-black text-white">
                  <span className="uppercase">Total Amount Paid</span>
                  <span className="font-mono text-sm">{formatCurrency(viewingBilling.paidAmount)}</span>
                </div>
                <div className={cn("flex justify-between items-center text-xs font-black pt-2 border-t border-white/5", viewingBilling.outstandingBalance <= 0 ? "text-white" : "text-rose-400")}>
                  <span className="uppercase">Remaining Outstanding Balance</span>
                  <span className="font-mono text-base">{formatCurrency(viewingBilling.outstandingBalance)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Utility Analytics & Billing Timeline */}
          <div className="lg:col-span-5 space-y-6">
            
            {/* Utility Usage Meter Analytics */}
            <div className="bg-[#111111] p-6 rounded-3xl border border-white/5 space-y-4">
              <div className="border-b border-white/10 pb-3">
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Utility Meter Analytics</h3>
                <p className="text-[10px] text-[#A3A3A3] mt-0.5">Usage efficiency tracking for active billing cycle</p>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs text-[#A3A3A3] mb-1.5 font-medium">
                    <span>Electricity Consumption</span>
                    <span className="font-mono text-white font-bold">{viewingBilling.elecUnits} Units</span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden p-0.5 border border-white/5">
                    <div 
                      className="h-full bg-white rounded-full transition-all" 
                      style={{ width: `${Math.min(100, (viewingBilling.elecUnits / 200) * 100)}%` }} 
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs text-[#A3A3A3] mb-1.5 font-medium">
                    <span>Water Consumption Volume</span>
                    <span className="font-mono text-white font-bold tabular-nums">{viewingBilling.waterUnits} Units</span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden p-0.5 border border-white/5">
                    <div 
                      className="h-full bg-[#A1A1AA] rounded-full transition-all" 
                      style={{ width: `${Math.min(100, (viewingBilling.waterUnits / 40) * 100)}%` }} 
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Billing & Payment Timeline */}
            <div className="bg-[#111111] p-6 rounded-3xl border border-white/5 space-y-4">
              <div className="border-b border-white/10 pb-3">
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Payment & Billing Timeline</h3>
                <p className="text-[10px] text-[#A3A3A3] mt-0.5">Recorded transaction deposits and cash receipts</p>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {viewingTenant.payments && viewingTenant.payments.length > 0 ? (
                  viewingTenant.payments.map((pm: PaymentRecord) => (
                    <div key={pm.id} className="p-3 bg-[#181818] rounded-xl border border-white/5 flex justify-between items-center text-xs">
                      <span className="flex items-center gap-1.5 text-white font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5 text-white" /> Settled Payment
                      </span>
                      <span className="font-mono text-white font-bold">{formatCurrency(pm.amount)}</span>
                    </div>
                  ))
                ) : (
                  <div className="p-4 bg-[#181818] rounded-2xl text-center text-[#A3A3A3] text-xs italic">
                    No payment deposits recorded for this cycle yet.
                  </div>
                )}
              </div>
            </div>

            {/* Contract Options / Delete */}
            <div className="bg-[#111111] p-6 rounded-3xl border border-white/5 space-y-3">
              <button
                onClick={() => setShowEditContractModal(true)}
                className="w-full py-3 bg-[#181818] hover:bg-white/10 border border-white/10 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-[#A1A1AA]" />
                Edit Tenant Contract
              </button>

              <button
                onClick={() => {
                  if (confirm(`Are you sure you want to delete ${viewingTenant.name}'s record? This cannot be undone.`)) {
                    deleteTenant(viewingTenant.id);
                    updateViewingTenantId(null);
                  }
                }}
                className="w-full py-3 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-rose-400 font-bold text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-rose-400" />
                Purge / Delete Tenant
              </button>
            </div>

          </div>

        </div>

        <EditTenantDetailsModal
          isOpen={showEditDetailsModal}
          onClose={() => setShowEditDetailsModal(false)}
          tenant={viewingTenant}
          onUpdateTenant={(tid, updates) => {
            updateTenant(tid, updates);
            if (showToast) showToast('Tenant details updated successfully');
          }}
          showToast={showToast}
        />

        <EditTenantContractModal
          isOpen={showEditContractModal}
          onClose={() => setShowEditContractModal(false)}
          tenant={viewingTenant}
          property={viewingProperty}
          onUpdateTenant={(tid, updates) => {
            updateTenant(tid, updates);
            if (recalculateBalances) recalculateBalances();
            if (showToast) showToast('Tenant contract & billing updated successfully');
          }}
          showToast={showToast}
        />
      </motion.div>
    );
  }

  return (
    <div className="space-y-3.5 text-left pb-8">
      {/* Search & Compact Secondary Controls (no duplicate page title or notification bell) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A1A1AA]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tenant name or room number..."
            className="w-full h-10 bg-[#161618] border border-[#2C2C2E] focus:border-white/30 rounded-xl pl-10 pr-9 text-xs font-sans text-white placeholder-[#A1A1AA] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A1A1AA] hover:text-white p-1 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setTenantModal({ open: true, propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : properties[0]?.id })}
          className="h-10 w-10 bg-[#161618] hover:bg-white/10 border border-[#2C2C2E] text-white rounded-xl transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          title="Add Tenant"
          aria-label="Add Tenant"
        >
          <Plus className="w-4 h-4" />
        </button>

        <button
          onClick={() => {
            if (setRolloverPrompt) {
              const effectiveSys: 'AD' | 'BS' = calendarSystem === 'BS' || activeMonth?.startsWith('BS-') ? 'BS' : 'AD';
              const nextCycle = activeMonth ? getNextNepaliMonth(activeMonth) : getCurrentCycleMonth(effectiveSys);
              setRolloverPrompt({ open: true, month: nextCycle });
            } else if (onNavigateToBulkReadings) {
              onNavigateToBulkReadings();
            } else if (setBulkTableModal) {
              setBulkTableModal({ open: true });
            }
          }}
          className="h-10 w-10 bg-[#161618] hover:bg-white/10 border border-[#2C2C2E] text-[#A1A1AA] hover:text-white rounded-xl transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          title="Roll Over Billing Month"
          aria-label="Roll Over Billing Month"
        >
          <RotateCw className="w-4 h-4" />
        </button>
      </div>

      {/* Filter Pills + Optional Property Filter + Pinned Minimal Select All */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar min-w-0 flex-1">
          {quickChips.map((chip) => {
            const isActive = quickFilter === chip.id;
            return (
              <button
                key={chip.id}
                onClick={() => setQuickFilter(chip.id)}
                className={cn(
                  "h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 border",
                  isActive
                    ? "bg-white text-slate-950 border-white font-semibold"
                    : "bg-[#161618] border-[#2C2C2E] text-[#A1A1AA] hover:text-white hover:border-white/20"
                )}
              >
                <span>{chip.label}</span>
                <span className={cn("font-mono text-[11px] tabular-nums", isActive ? "text-slate-700" : "text-[#71717A]")}>
                  {chip.count}
                </span>
              </button>
            );
          })}

          {properties.length > 1 && (
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="h-8 px-2.5 rounded-lg text-xs font-medium bg-[#161618] border border-[#2C2C2E] text-[#E4E4E7] hover:border-white/20 focus:outline-none cursor-pointer shrink-0"
            >
              <option value="all">All Properties</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          )}
        </div>

        {filteredTenants.length > 0 && (
          <button
            type="button"
            onClick={toggleAll}
            className={cn(
              "h-8 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 flex items-center gap-1.5 transition-colors",
              allVisibleSelected
                ? "bg-white/15 border-white/40 text-white hover:bg-white/25"
                : "bg-[#161618] border-[#2C2C2E] text-[#E4E4E7] hover:border-white/20 hover:text-white"
            )}
          >
            <span className={cn(
              "w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors",
              allVisibleSelected
                ? "bg-white border-white text-[#050505]"
                : "border-white/30 bg-[#111113]"
            )}>
              {allVisibleSelected && (
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              )}
            </span>
            <span>{allVisibleSelected ? 'Deselect All' : 'Select All'}</span>
          </button>
        )}
      </div>

      {/* Contextual Batch Action Bar — appears ONLY after user selects tenants */}
      {selectedTenantIds.size > 0 && (
        <div className="px-3 py-2 bg-[#1C1C20] border border-white/30 rounded-xl flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white tabular-nums">
              {selectedTenantIds.size} selected
            </span>
            <button
              onClick={() => setSelectedTenantIds(new Set())}
              className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              aria-label="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const targets = filteredTenants.filter(t => selectedTenantIds.has(t.id));
                requestFullSettlement(targets);
              }}
              className="h-8 px-2.5 bg-white hover:bg-neutral-200 text-[#050505] rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Full Settlement</span>
            </button>
            <button
              onClick={handleBulkWhatsApp}
              disabled={isBulkSending}
              className="h-8 px-2.5 bg-white/15 hover:bg-white/25 border border-white/35 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3 h-3" />
              <span>WhatsApp</span>
            </button>
            {handleBulkDownload && (
              <button
                onClick={handleBulkDownload}
                className="h-8 px-2.5 bg-white/10 hover:bg-white/15 border border-white/20 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>PNG Receipts</span>
              </button>
            )}
            {printAllReceipts && (
              <button
                onClick={printAllReceipts}
                className="h-8 px-2.5 bg-white/5 hover:bg-white/10 border border-[#2C2C2E] rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                <span>Print</span>
              </button>
            )}
            <button
              onClick={handleExportCSV}
              className="h-8 px-2.5 bg-white/5 hover:bg-white/10 border border-[#2C2C2E] rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      )}

      {/* Single-Column Compact Tenant List */}
      <div className="bg-[#161618] rounded-xl border border-[#2C2C2E] overflow-hidden">
        {filteredTenants.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-[#A1A1AA] mx-auto opacity-30" />
            <p className="text-sm font-medium text-white">No tenants match your filters</p>
            <p className="text-xs text-[#A1A1AA]">Try a different search or filter tab.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#2C2C2E]">
            {filteredTenants.map((t) => {
              const isSelected = selectedTenantIds.has(t.id);
              const prop = properties.find(p => p.id === t.propertyId);
              const b = prop ? getTenantBillingDetails(t, prop) : null;

              // Locked billing formula: Remaining = Outstanding - Paid
              const outstanding = b
                ? (b.outstanding || b.totalDue)
                : (t.manualOverrides?.totalDue !== undefined ? t.manualOverrides.totalDue : t.rent);
              const paidAmount = b
                ? b.paidAmount
                : (t.manualOverrides?.paidAmount !== undefined ? t.manualOverrides.paidAmount : (t.paidAmount || 0));
              const remaining = Math.max(0, outstanding - paidAmount);

              const isPaid = remaining <= 0;
              const isPartial = !isPaid && paidAmount > 0;
              const isHighArrears = !isPaid && (remaining >= 5000 || (t.rent > 0 && remaining > t.rent));
              const initials = t.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase();
              const refLabel = t.whatsappNumber || (t as any).phone || prop?.name || '';

              return (
                <div
                  key={t.id}
                  onClick={() => updateViewingTenantId(t.id)}
                  className={cn(
                    "px-3.5 py-3 flex items-start sm:items-center gap-2.5 sm:gap-3 transition-colors cursor-pointer hover:bg-white/[0.03]",
                    isSelected && "bg-white/[0.05]"
                  )}
                >
                  {/* Selection Checkbox */}
                  <button
                    type="button"
                    onClick={(e) => toggleSelection(t.id, e)}
                    className="p-1 -m-1 mt-2 sm:mt-0 shrink-0 cursor-pointer"
                    aria-label={`Select ${t.name}`}
                  >
                    <div className={cn(
                      "w-4 h-4 rounded border flex items-center justify-center transition-colors",
                      isSelected ? "bg-white border-white text-slate-950" : "border-white/25 bg-[#111113]"
                    )}>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </button>

                  {/* Compact Initials Avatar (36px) */}
                  <div className="w-9 h-9 rounded-full bg-white/10 text-white font-semibold text-xs uppercase flex items-center justify-center shrink-0">
                    {initials}
                  </div>

                  {/* Two-row compact layout on mobile so tenant name is NEVER crushed to one letter */}
                  <div className="min-w-0 flex-1 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    {/* Name + Room/Ref + Status */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full shrink-0",
                            isPaid
                              ? "bg-white"
                              : isPartial
                                ? "bg-[#A1A1AA]"
                                : "bg-rose-500"
                          )}
                          aria-hidden="true"
                        />
                        <h4 className="font-semibold text-[14px] text-white leading-snug break-words">
                          {t.name}
                        </h4>
                      </div>
                      <p className="text-xs text-[#A1A1AA] leading-snug mt-0.5 break-words">
                        Room {t.roomNumber}
                        {refLabel ? ` • ${refLabel}` : ''}
                        {' • '}
                        <span className={cn(
                          isPaid
                            ? "text-white font-medium"
                            : isPartial
                              ? "text-[#D4D4D8]"
                              : "text-rose-400"
                        )}>
                          {isPaid ? 'PAID' : isHighArrears ? 'High arrears' : isPartial ? 'Partial' : 'Overdue'}
                        </span>
                      </p>
                    </div>

                    {/* Balance + Compact Row Actions */}
                    <div className="flex items-center justify-between gap-2 sm:justify-end sm:gap-3 shrink-0">
                      <div className="flex items-center gap-2 sm:flex-col sm:items-end sm:gap-0.5">
                        <span className={cn(
                          "text-sm sm:text-base font-bold font-mono tabular-nums leading-tight whitespace-nowrap",
                          remaining <= 0 ? "text-white" : "text-red-500"
                        )}>
                          {formatCurrency(remaining)}
                        </span>
                        {paidAmount > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-[#A1A1AA] leading-tight whitespace-nowrap">
                            Paid {formatCurrency(paidAmount)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {!isPaid && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestFullSettlement([t]);
                            }}
                            className="mr-1 px-2 py-1 bg-white/10 hover:bg-white/20 border border-white/25 rounded-md text-[10px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                            title={`Full Settlement for ${t.name}`}
                          >
                            Full Settlement
                          </button>
                        )}
                        {downloadReceipt && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              downloadReceipt(t);
                            }}
                            disabled={processingId === t.id}
                            className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                            title="Download Receipt"
                            aria-label="Download Receipt"
                          >
                            {processingId === t.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                            ) : (
                              <FileText className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            shareViaWhatsApp(t);
                          }}
                          className="w-7 h-7 rounded-lg hover:bg-white/15 text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          title="WhatsApp Reminder"
                          aria-label="WhatsApp Reminder"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateViewingTenantId(t.id);
                          }}
                          className="w-6 h-7 rounded-lg hover:bg-white/10 text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          title="Open Tenant"
                          aria-label="Open Tenant"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Bottom Button for All Receipts Backup */}
      <button
        onClick={handleBulkDownload}
        disabled={!handleBulkDownload}
        className="w-full h-11 px-4 bg-[#161618] hover:bg-white/[0.06] border border-[#2C2C2E] text-white text-xs font-semibold rounded-xl transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50"
      >
        <span className="flex items-center gap-2 text-[#E4E4E7] whitespace-nowrap">
          <Archive className="w-4 h-4 text-[#A1A1AA] shrink-0" />
          <span>All Receipts Backup</span>
        </span>
        <span className="flex items-center gap-1.5 text-white font-bold uppercase tracking-wide text-[11px] shrink-0">
          <Download className="w-3.5 h-3.5" />
          <span>Download All</span>
        </span>
      </button>

      {/* Single Confirmation Modal for Full Settlement */}
      <AnimatePresence>
        {settleConfirm.open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-[#161618] border border-white/30 rounded-2xl p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/30 text-white flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white">Full Settlement</h3>
                  <p className="text-sm text-[#A1A1AA] mt-1 leading-relaxed">
                    Settle full balances for{' '}
                    <span className="text-white font-semibold">
                      {settleConfirm.items.length} tenant{settleConfirm.items.length === 1 ? '' : 's'}
                    </span>{' '}
                    totaling{' '}
                    <span className="text-white font-mono font-bold">
                      {formatCurrency(settleConfirm.totalAmount)}
                    </span>
                    ?
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSettleConfirm({ open: false, items: [], totalAmount: 0 })}
                  className="h-9 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-[#2C2C2E] text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeFullSettlement}
                  className="h-9 px-4 rounded-xl bg-white hover:bg-neutral-200 text-[#050505] text-xs font-bold cursor-pointer transition-colors"
                >
                  Confirm
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
