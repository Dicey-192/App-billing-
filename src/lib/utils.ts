import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Tenant, Property, BillHistoryEntry, BillingVerificationIssue } from '../types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number) {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

// Formats large summary KPI figures cleanly without trailing ".00" so full values fit without ellipsis
export function formatCompactSummaryCurrency(amount: number) {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const hasCents = Math.abs(safe) < 1000 && Math.abs(safe % 1) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(hasCents ? safe : Math.round(safe));
}

export function formatDate(date: string | Date) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(date));
}

export function generateId() {
  return crypto.randomUUID();
}

export function getTenantBillingDetails(tenant: Tenant, property: Property) {
  const baseRent = tenant.manualOverrides?.baseRent !== undefined ? tenant.manualOverrides.baseRent : tenant.rent;
  
  const elecUnits = Math.max(0, tenant.currElecReading - tenant.prevElecReading);
  const defaultElecCharges = elecUnits * property.electricRate;
  const electricityCharges = tenant.manualOverrides?.electricityCharges !== undefined ? tenant.manualOverrides.electricityCharges : defaultElecCharges;
  
  const waterUnits = Math.max(0, tenant.currWaterReading - tenant.prevWaterReading);
  const defaultWaterCharges = waterUnits * property.waterRate;
  const waterCharges = tenant.manualOverrides?.waterCharges !== undefined ? tenant.manualOverrides.waterCharges : defaultWaterCharges;
  
  const defaultOtherFees = (tenant.expenses || []).reduce((acc, exp) => acc + exp.amount, 0);
  const otherFees = tenant.manualOverrides?.otherFees !== undefined ? tenant.manualOverrides.otherFees : defaultOtherFees;
  
  // 4. + Arrears (money owed from previous months)
  const arrears = tenant.manualOverrides?.openingBalance !== undefined 
    ? tenant.manualOverrides.openingBalance 
    : (Number(tenant.previousDues) || 0);

  // 5. - Advance (money paid extra / prepaid in advance)
  const advance = tenant.manualOverrides?.advanceAmount !== undefined 
    ? tenant.manualOverrides.advanceAmount 
    : (Number(tenant.advancePayment) || 0);

  // Gross Subtotal: Rent + Electricity + Water + Other Fees + Arrears - Advance
  const grossSubtotal = baseRent + electricityCharges + waterCharges + otherFees + arrears - advance;

  // Order 3: Outstanding amount itself includes arrears + current bill – previous advances
  const outstanding = tenant.manualOverrides?.totalDue !== undefined 
    ? tenant.manualOverrides.totalDue 
    : Math.max(0, grossSubtotal);

  // Resolve 6. - Payments Received this cycle
  const paymentsArraySum = (Array.isArray(tenant.payments) && tenant.payments.length > 0)
    ? tenant.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    : 0;
  const directPaid = (typeof tenant.paidAmount === 'number' && !isNaN(tenant.paidAmount)) ? tenant.paidAmount : 0;
  const overridePaid = (tenant.manualOverrides?.paidAmount !== undefined && !isNaN(tenant.manualOverrides.paidAmount)) ? tenant.manualOverrides.paidAmount : 0;

  let paidAmount = Math.max(paymentsArraySum, directPaid, overridePaid);
  if (paidAmount === 0 && tenant.isPaid) {
    paidAmount = Math.max(0, outstanding);
  }

  // Correct formula (Locked): Remaining = Outstanding – Paid
  const netRemaining = outstanding - paidAmount;
  const remaining = Math.max(0, netRemaining);

  // Remaining excess credit/advance if payments exceed total charges
  const excessAdvance = netRemaining < 0 ? Math.abs(netRemaining) : 0;
  const isPaid = remaining <= 0;

  return {
    baseRent,
    electricityCharges,
    waterCharges,
    otherFees,
    openingBalance: arrears,
    arrears,
    advance,
    advancePayment: advance,
    grossSubtotal,
    outstanding,                   // Gross Outstanding (arrears + current bill - previous advances)
    totalDue: outstanding,         // Total Period Billing (Outstanding)
    paidAmount,                    // Total Paid this cycle
    remaining,                     // Locked formula: Remaining = Outstanding - Paid
    outstandingBalance: remaining, // Amount remaining to be settled (Remaining)
    excessAdvance,
    isPaid,
    defaultElecCharges,
    defaultWaterCharges,
    defaultOtherFees,
    elecUnits,
    waterUnits
  };
}

/**
 * Mandatory Previous-Month & Current Billing Cycle Cross-Check System Verification
 * Prevents carrying corrupted or mismatched arrears into next month billing cycles.
 */
export function verifyPreviousBillingCycle(
  tenants: Tenant[],
  properties: Property[],
  history: BillHistoryEntry[]
): { valid: boolean; errors: BillingVerificationIssue[] } {
  const errors: BillingVerificationIssue[] = [];

  for (const t of tenants) {
    const prop = properties.find(p => p.id === t.propertyId);
    if (!prop) continue;

    const billing = getTenantBillingDetails(t, prop);
    const recordedPaymentsSum = (t.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
    const actualPaid = billing.paidAmount;

    // 1. Check payment sum mismatch
    if (t.payments && t.payments.length > 0 && Math.abs(recordedPaymentsSum - actualPaid) > 0.01) {
      errors.push({
        tenantId: t.id,
        tenantName: t.name,
        roomNumber: t.roomNumber,
        propertyName: prop.name,
        issue: `Payment Sum Discrepancy: Sum of payment receipts (${formatCurrency(recordedPaymentsSum)}) does not match recorded paid total (${formatCurrency(actualPaid)}).`,
        expectedArrears: Math.max(0, billing.totalDue - recordedPaymentsSum),
        actualArrears: billing.outstandingBalance
      });
      continue;
    }

    // 2. Check arrears math integrity (outstandingBalance must equal totalDue - paidAmount)
    const expectedOutstanding = Math.max(0, billing.totalDue - actualPaid);
    if (Math.abs(billing.outstandingBalance - expectedOutstanding) > 0.01) {
      errors.push({
        tenantId: t.id,
        tenantName: t.name,
        roomNumber: t.roomNumber,
        propertyName: prop.name,
        issue: `Outstanding Balance Math Mismatch: Outstanding balance (${formatCurrency(billing.outstandingBalance)}) does not equal Total Due (${formatCurrency(billing.totalDue)}) minus Paid Amount (${formatCurrency(actualPaid)}).`,
        expectedArrears: expectedOutstanding,
        actualArrears: billing.outstandingBalance
      });
      continue;
    }

    // 3. Check historical opening balance continuity if prior rollover history exists
    if (history && history.length > 0) {
      const propertyHistory = history.filter(
        h => h.propertyId === t.propertyId && !String(h.id || '').startsWith('bill_')
      );
      if (propertyHistory.length > 0 && t.manualOverrides?.openingBalance === undefined) {
        const lastEntry = propertyHistory[0]; // newest finalized rollover record
        let expectedOpening: number | null = null;

        if (lastEntry.snapshot && Array.isArray(lastEntry.snapshot.tenants)) {
          const histTenant = lastEntry.snapshot.tenants.find((ht: any) => ht.id === t.id);
          if (histTenant) {
            const histBilling = getTenantBillingDetails(histTenant, lastEntry.snapshot.property);
            expectedOpening = histBilling.outstandingBalance;
          }
        } else if (Array.isArray(lastEntry.rows)) {
          const flatRow = lastEntry.rows.find(r => r.tenantId === t.id);
          if (flatRow) expectedOpening = flatRow.outstandingBalance;
        } else if (typeof lastEntry.csv === 'string' && lastEntry.csv.length > 0) {
          const lines = lastEntry.csv.split(/\r?\n/);
          for (let i = 1; i < lines.length; i++) {
            const line = lines[i];
            if (!line || !line.endsWith(`,${t.id}`)) continue;
            // Parse lightweight CSV line safely without circular import
            const cells: string[] = [];
            let cur = '';
            let inQ = false;
            for (let j = 0; j < line.length; j++) {
              const ch = line[j];
              if (inQ) {
                if (ch === '"' && line[j + 1] === '"') { cur += '"'; j++; }
                else if (ch === '"') inQ = false;
                else cur += ch;
              } else if (ch === '"') inQ = true;
              else if (ch === ',') { cells.push(cur); cur = ''; }
              else cur += ch;
            }
            cells.push(cur);
            if (cells.length >= 27 && cells[26] === t.id) {
              expectedOpening = Number(cells[21]) || 0;
              break;
            }
          }
        }

        if (expectedOpening !== null && Math.abs((t.previousDues ?? 0) - expectedOpening) > 0.01) {
          errors.push({
            tenantId: t.id,
            tenantName: t.name,
            roomNumber: t.roomNumber,
            propertyName: prop.name,
            issue: `Historical Arrears Carry-over Corruption: Current opening arrears (${formatCurrency(t.previousDues ?? 0)}) does not match previous cycle ending balance (${formatCurrency(expectedOpening)}).`,
            expectedArrears: expectedOpening,
            actualArrears: t.previousDues ?? 0
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export function formatMonthStr(ymStr: string) {
  if (!ymStr) return '';
  const parts = ymStr.split('-');
  if (parts[0] === 'BS') {
    const NEPALI_MONTHS = [
      'Baisakh', 'Jetha', 'Asar', 'Saun', 'Bhadau', 'Asoj',
      'Kattik', 'Mangsir', 'Pus', 'Magh', 'Phagun', 'Chait'
    ];
    const year = parts[1] || '';
    const monthIdx = parseInt(parts[2] || '1', 10) - 1;
    const monthName = NEPALI_MONTHS[monthIdx] || '';
    return `${monthName} ${year} (B.S.)`;
  }
  if (parts.length < 2) return ymStr;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const d = new Date(parseInt(year, 10), monthIdx, 1);
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}
