import * as XLSX from 'xlsx';
import { BillHistoryEntry, FlatHistoryRow, Property, Tenant } from '../types';
import { getTenantBillingDetails } from './utils';

export const HISTORY_CSV_HEADERS = [
  'Billing Cycle (BS)',
  'Property',
  'Room',
  'Tenant Name',
  'Phone',
  'Base Rent',
  'Prev Electricity',
  'Curr Electricity',
  'Elec Units',
  'Elec Rate',
  'Electricity Charge',
  'Prev Water',
  'Curr Water',
  'Water Units',
  'Water Rate',
  'Water Charge',
  'Opening Arrears',
  'Additional Charges',
  'Advance / Prepaid',
  'Total Period Billing',
  'Total Amount Paid',
  'Outstanding Balance',
  'Status',
  'Payment Date',
  'Receipt ID',
  // Trailing internal IDs for lossless continuity/deduplication (excluded from Excel sheet)
  '__propertyId',
  '__tenantId'
] as const;

const EXCEL_HEADERS = HISTORY_CSV_HEADERS.slice(0, 25);

const NUMERIC_COLUMNS = new Set([
  5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21
]);

const CURRENCY_COLUMNS = new Set([
  5, 9, 10, 14, 15, 16, 17, 18, 19, 20, 21
]);

export function computeReceiptId(tenantId: string, cycle: string): string {
  if (!tenantId || tenantId === 'sample') return '83329';
  let hash = 0;
  const str = `${tenantId}${cycle || 'cycle'}`;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return String(Math.abs(hash % 90000) + 10000);
}

function escapeCsvCell(val: string | number | undefined | null): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvLines(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csv[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some(c => c !== '')) rows.push(row);
  }
  return rows;
}

function toNum(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function formatPaymentDate(payments?: { date?: number }[]): string {
  if (!Array.isArray(payments) || payments.length === 0) return '';
  const latest = payments.reduce((max, p) => (p.date && p.date > max ? p.date : max), 0);
  if (!latest) return '';
  const d = new Date(latest);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

export function buildFlatHistoryRow(
  tenant: Partial<Tenant> & { id: string },
  property: Partial<Property> & { id: string },
  billingCycle: string
): FlatHistoryRow {
  const safeProp: Property = {
    id: property.id,
    name: property.name || property.id,
    address: property.address || '',
    electricRate: Number(property.electricRate) || 0,
    waterRate: Number(property.waterRate) || 0,
    createdAt: property.createdAt || 0,
    updatedAt: property.updatedAt || 0,
    defaultExpenses: Array.isArray(property.defaultExpenses) ? property.defaultExpenses : []
  };

  const safeTenant: Tenant = {
    id: tenant.id,
    propertyId: tenant.propertyId || safeProp.id,
    name: tenant.name || 'Tenant',
    roomNumber: tenant.roomNumber || '',
    rent: Number(tenant.rent) || 0,
    previousDues: Number(tenant.previousDues) || 0,
    advancePayment: Number(tenant.advancePayment) || 0,
    prevElecReading: Number(tenant.prevElecReading) || 0,
    currElecReading: Number(tenant.currElecReading) || 0,
    prevWaterReading: Number(tenant.prevWaterReading) || 0,
    currWaterReading: Number(tenant.currWaterReading) || 0,
    whatsappNumber: tenant.whatsappNumber || (tenant as any).phone || '',
    isPaid: Boolean(tenant.isPaid),
    paidAmount: Number(tenant.paidAmount) || 0,
    payments: Array.isArray(tenant.payments) ? tenant.payments : [],
    expenses: Array.isArray(tenant.expenses) ? tenant.expenses : [],
    updatedAt: tenant.updatedAt || 0,
    manualOverrides: tenant.manualOverrides
  };

  const billing = getTenantBillingDetails(safeTenant, safeProp);
  const status: 'Paid' | 'Partial' | 'Unpaid' =
    billing.outstandingBalance <= 0 ? 'Paid' : billing.paidAmount > 0 ? 'Partial' : 'Unpaid';

  return {
    billingCycle: billingCycle || 'Cycle',
    propertyId: safeProp.id,
    propertyName: safeProp.name || safeProp.id,
    room: safeTenant.roomNumber || '',
    tenantId: safeTenant.id,
    tenantName: safeTenant.name || 'Tenant',
    phone: safeTenant.whatsappNumber || '',
    baseRent: toNum(billing.baseRent),
    prevElec: toNum(safeTenant.prevElecReading),
    currElec: toNum(safeTenant.currElecReading),
    elecUnits: toNum(billing.elecUnits),
    elecRate: toNum(safeProp.electricRate),
    elecCharge: toNum(billing.electricityCharges),
    prevWater: toNum(safeTenant.prevWaterReading),
    currWater: toNum(safeTenant.currWaterReading),
    waterUnits: toNum(billing.waterUnits),
    waterRate: toNum(safeProp.waterRate),
    waterCharge: toNum(billing.waterCharges),
    openingArrears: toNum(billing.openingBalance),
    additionalCharges: toNum(billing.otherFees),
    advancePrepaid: toNum(billing.advance),
    totalPeriodBilling: toNum(billing.totalDue),
    totalAmountPaid: toNum(billing.paidAmount),
    outstandingBalance: toNum(billing.outstandingBalance),
    status,
    paymentDate: formatPaymentDate(safeTenant.payments),
    receiptId: computeReceiptId(safeTenant.id, billingCycle)
  };
}

export function flatRowsToCsv(rows: FlatHistoryRow[]): string {
  const headerLine = HISTORY_CSV_HEADERS.map(escapeCsvCell).join(',');
  const dataLines = rows.map(r =>
    [
      r.billingCycle,
      r.propertyName,
      r.room,
      r.tenantName,
      r.phone,
      r.baseRent,
      r.prevElec,
      r.currElec,
      r.elecUnits,
      r.elecRate,
      r.elecCharge,
      r.prevWater,
      r.currWater,
      r.waterUnits,
      r.waterRate,
      r.waterCharge,
      r.openingArrears,
      r.additionalCharges,
      r.advancePrepaid,
      r.totalPeriodBilling,
      r.totalAmountPaid,
      r.outstandingBalance,
      r.status,
      r.paymentDate,
      r.receiptId,
      r.propertyId,
      r.tenantId
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headerLine, ...dataLines].join('\n');
}

export function csvToFlatRows(csv: string): FlatHistoryRow[] {
  if (!csv || typeof csv !== 'string') return [];
  const lines = parseCsvLines(csv);
  if (lines.length === 0) return [];
  // Skip header row if first cell matches header
  const startIdx = lines[0][0] === HISTORY_CSV_HEADERS[0] ? 1 : 0;
  const rows: FlatHistoryRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const c = lines[i];
    if (c.length < 22) continue;
    const rawStatus = c[22] || 'Unpaid';
    const status: 'Paid' | 'Partial' | 'Unpaid' =
      rawStatus === 'Paid' ? 'Paid' : rawStatus === 'Partial' ? 'Partial' : 'Unpaid';
    rows.push({
      billingCycle: c[0] || '',
      propertyName: c[1] || '',
      room: c[2] || '',
      tenantName: c[3] || '',
      phone: c[4] || '',
      baseRent: toNum(c[5]),
      prevElec: toNum(c[6]),
      currElec: toNum(c[7]),
      elecUnits: toNum(c[8]),
      elecRate: toNum(c[9]),
      elecCharge: toNum(c[10]),
      prevWater: toNum(c[11]),
      currWater: toNum(c[12]),
      waterUnits: toNum(c[13]),
      waterRate: toNum(c[14]),
      waterCharge: toNum(c[15]),
      openingArrears: toNum(c[16]),
      additionalCharges: toNum(c[17]),
      advancePrepaid: toNum(c[18]),
      totalPeriodBilling: toNum(c[19]),
      totalAmountPaid: toNum(c[20]),
      outstandingBalance: toNum(c[21]),
      status,
      paymentDate: c[23] || '',
      receiptId: c[24] || '',
      propertyId: c[25] || '',
      tenantId: c[26] || ''
    });
  }
  return rows;
}

/**
 * Safely extracts flat tabular rows from either a lightweight flat CSV entry
 * OR a legacy heavy snapshot entry without losing any data.
 */
export function getHistoryEntryRows(
  entry: BillHistoryEntry,
  fallbackProperties?: Property[]
): FlatHistoryRow[] {
  if (!entry) return [];

  if (typeof entry.csv === 'string' && entry.csv.trim().length > 0) {
    return csvToFlatRows(entry.csv).map(r => ({
      ...r,
      propertyId: r.propertyId || entry.propertyId || '',
      propertyName: r.propertyName || entry.propertyName || entry.propertyId || '',
      billingCycle: r.billingCycle || entry.month || ''
    }));
  }

  if (Array.isArray(entry.rows) && entry.rows.length > 0) {
    return entry.rows;
  }

  if (entry.snapshot && Array.isArray(entry.snapshot.tenants)) {
    const snapProp =
      entry.snapshot.property ||
      fallbackProperties?.find(p => p.id === entry.propertyId) ||
      ({
        id: entry.propertyId,
        name: entry.propertyName || entry.propertyId,
        address: '',
        electricRate: 0,
        waterRate: 0,
        createdAt: 0,
        updatedAt: 0,
        defaultExpenses: []
      } as Property);

    return entry.snapshot.tenants.map(t =>
      buildFlatHistoryRow(t, snapProp, entry.month || 'Previous Cycle')
    );
  }

  return [];
}

/**
 * Builds a lightweight flat CSV BillHistoryEntry (zero heavy snapshot JSON).
 */
export function createFlatHistoryEntry(
  id: string,
  property: Partial<Property> & { id: string },
  tenants: (Partial<Tenant> & { id: string })[],
  month: string,
  createdAt: number = Date.now()
): BillHistoryEntry {
  const flatRows = tenants.map(t => buildFlatHistoryRow(t, property, month));
  return {
    id,
    propertyId: property.id,
    propertyName: property.name || property.id,
    month,
    createdAt,
    csv: flatRowsToCsv(flatRows)
  };
}

/**
 * Converts a legacy snapshot entry into a compact flat CSV entry (drops snapshot).
 */
export function compactHistoryEntry(
  entry: BillHistoryEntry,
  fallbackProperties?: Property[]
): BillHistoryEntry {
  if (!entry) return entry;
  if (!entry.snapshot && typeof entry.csv === 'string' && entry.csv.length > 0) {
    return entry;
  }
  const rows = getHistoryEntryRows(entry, fallbackProperties);
  const propName =
    entry.propertyName ||
    entry.snapshot?.property?.name ||
    fallbackProperties?.find(p => p.id === entry.propertyId)?.name ||
    rows[0]?.propertyName ||
    entry.propertyId;

  return {
    id: entry.id,
    propertyId: entry.propertyId,
    propertyName: propName,
    month: entry.month,
    createdAt: entry.createdAt || Date.now(),
    csv: flatRowsToCsv(rows)
  };
}

export interface HistoryCycleGroup {
  month: string;
  rows: FlatHistoryRow[];
  totalBilled: number;
  totalPaid: number;
  totalOutstanding: number;
  latestCreatedAt: number;
}

export interface PropertyHistoryGroup {
  propertyId: string;
  propertyName: string;
  totalRows: number;
  cycles: HistoryCycleGroup[];
}

function compareCyclesDesc(a: string, b: string): number {
  const norm = (s: string) => {
    const m = s.match(/(\d{4})[-/](\d{1,2})/);
    if (m) return Number(m[1]) * 100 + Number(m[2]);
    return 0;
  };
  const na = norm(a);
  const nb = norm(b);
  if (na !== nb) return nb - na;
  return b.localeCompare(a);
}

/**
 * Groups all history entries by Property → Billing Cycle (newest first),
 * deduplicating each tenant within a (property, cycle) so regenerated bills
 * update that tenant row cleanly rather than multiplying rows.
 */
export function groupHistoryByPropertyAndCycle(
  history: BillHistoryEntry[],
  properties: Property[]
): PropertyHistoryGroup[] {
  if (!Array.isArray(history) || history.length === 0) return [];

  const propNameMap = new Map<string, string>();
  properties.forEach(p => propNameMap.set(p.id, p.name || p.id));

  // Process oldest → newest so newer rows overwrite duplicate tenant entries in the same cycle
  const sorted = [...history].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const propMap = new Map<
    string,
    {
      propertyId: string;
      propertyName: string;
      cycles: Map<
        string,
        {
          month: string;
          tenantRows: Map<string, FlatHistoryRow>;
          latestCreatedAt: number;
        }
      >;
    }
  >();

  for (const entry of sorted) {
    const rows = getHistoryEntryRows(entry, properties);
    if (rows.length === 0) continue;

    const pid = entry.propertyId || rows[0].propertyId || 'unknown';
    const pname =
      propNameMap.get(pid) ||
      entry.propertyName ||
      rows[0].propertyName ||
      pid;
    const cycleKey = entry.month || rows[0].billingCycle || 'Cycle';

    if (!propMap.has(pid)) {
      propMap.set(pid, {
        propertyId: pid,
        propertyName: pname,
        cycles: new Map()
      });
    }
    const propGroup = propMap.get(pid)!;
    if (!propGroup.cycles.has(cycleKey)) {
      propGroup.cycles.set(cycleKey, {
        month: cycleKey,
        tenantRows: new Map(),
        latestCreatedAt: 0
      });
    }
    const cycleGroup = propGroup.cycles.get(cycleKey)!;
    cycleGroup.latestCreatedAt = Math.max(cycleGroup.latestCreatedAt, entry.createdAt || 0);

    for (const row of rows) {
      const tKey = row.tenantId || `${row.room}_${row.tenantName}`;
      cycleGroup.tenantRows.set(tKey, {
        ...row,
        propertyId: pid,
        propertyName: pname,
        billingCycle: cycleKey
      });
    }
  }

  const result: PropertyHistoryGroup[] = [];
  for (const propGroup of propMap.values()) {
    const cycles: HistoryCycleGroup[] = [];
    let totalRows = 0;

    for (const cg of propGroup.cycles.values()) {
      const rows = Array.from(cg.tenantRows.values()).sort((a, b) =>
        (a.room || '').localeCompare(b.room || '', undefined, { numeric: true })
      );
      let totalBilled = 0;
      let totalPaid = 0;
      let totalOutstanding = 0;
      for (const r of rows) {
        totalBilled += r.totalPeriodBilling;
        totalPaid += r.totalAmountPaid;
        totalOutstanding += r.outstandingBalance;
      }
      totalRows += rows.length;
      cycles.push({
        month: cg.month,
        rows,
        totalBilled: toNum(totalBilled),
        totalPaid: toNum(totalPaid),
        totalOutstanding: toNum(totalOutstanding),
        latestCreatedAt: cg.latestCreatedAt
      });
    }

    cycles.sort((a, b) => {
      const c = compareCyclesDesc(a.month, b.month);
      return c !== 0 ? c : b.latestCreatedAt - a.latestCreatedAt;
    });

    result.push({
      propertyId: propGroup.propertyId,
      propertyName: propGroup.propertyName,
      totalRows,
      cycles
    });
  }

  result.sort((a, b) => a.propertyName.localeCompare(b.propertyName));
  return result;
}

function sanitizeSheetName(rawName: string, used: Set<string>): string {
  const cleaned = String(rawName || 'Property')
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let base = (cleaned || 'Property').slice(0, 31);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let counter = 2;
  while (counter < 999) {
    const suffix = ` (${counter})`;
    const candidate = base.slice(0, 31 - suffix.length) + suffix;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    counter++;
  }
  const fallback = `Sheet_${Date.now().toString().slice(-6)}`;
  used.add(fallback);
  return fallback;
}

function computeColWidths(aoa: (string | number)[][]): { wch: number }[] {
  const colCount = EXCEL_HEADERS.length;
  const widths = EXCEL_HEADERS.map(h => Math.max(10, h.length + 2));
  for (let r = 0; r < aoa.length; r++) {
    const row = aoa[r];
    if (!row) continue;
    // Skip merged section title rows (only col 0 populated)
    if (row.length === 1) continue;
    for (let c = 0; c < colCount; c++) {
      const v = row[c];
      if (v === undefined || v === null) continue;
      const len = String(v).length + 2;
      if (len > widths[c]) widths[c] = Math.min(34, len);
    }
  }
  return widths.map(wch => ({ wch }));
}

function rowToExcelArray(r: FlatHistoryRow): (string | number)[] {
  return [
    r.billingCycle,
    r.propertyName,
    r.room,
    r.tenantName,
    r.phone,
    r.baseRent,
    r.prevElec,
    r.currElec,
    r.elecUnits,
    r.elecRate,
    r.elecCharge,
    r.prevWater,
    r.currWater,
    r.waterUnits,
    r.waterRate,
    r.waterCharge,
    r.openingArrears,
    r.additionalCharges,
    r.advancePrepaid,
    r.totalPeriodBilling,
    r.totalAmountPaid,
    r.outstandingBalance,
    r.status,
    r.paymentDate,
    r.receiptId
  ];
}

/**
 * Generates an Excel (.xlsx) workbook with ONE sheet per Property,
 * and stacked Monthly / Billing Cycle tables inside each Property sheet.
 * Triggers download via a single Blob + single <a download> click + URL.revokeObjectURL.
 */
export async function exportHistoryToExcel(
  groups: PropertyHistoryGroup[],
  filename: string = 'Rentflo_History.xlsx'
): Promise<{ sheets: number; tables: number; rows: number }> {
  const validGroups = groups.filter(g => g.cycles.length > 0 && g.totalRows > 0);
  if (validGroups.length === 0) {
    throw new Error('No historical billing data available to export.');
  }

  // Brief yield so mobile UI can paint the generating state before building workbook
  await new Promise(resolve => setTimeout(resolve, 20));

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();
  let totalTables = 0;
  let totalRows = 0;

  for (const propGroup of validGroups) {
    const aoa: (string | number)[][] = [];
    const merges: XLSX.Range[] = [];
    const numCols = EXCEL_HEADERS.length;

    propGroup.cycles.forEach((cycle, idx) => {
      if (idx > 0) {
        // 2 blank rows separating each monthly table
        aoa.push([]);
        aoa.push([]);
      }

      // Section title row (merged across all table columns)
      const titleRowIdx = aoa.length;
      aoa.push([`BILLING CYCLE: ${cycle.month} — ${propGroup.propertyName}`]);
      merges.push({ s: { r: titleRowIdx, c: 0 }, e: { r: titleRowIdx, c: numCols - 1 } });

      // Column headers row
      aoa.push([...EXCEL_HEADERS]);

      // Tenant rows
      for (const row of cycle.rows) {
        aoa.push(rowToExcelArray(row));
        totalRows++;
      }

      // Summary total row
      const sumRow: (string | number)[] = Array(numCols).fill('');
      sumRow[0] = 'TOTAL';
      sumRow[3] = `${cycle.rows.length} Tenant${cycle.rows.length === 1 ? '' : 's'}`;
      sumRow[19] = cycle.totalBilled;
      sumRow[20] = cycle.totalPaid;
      sumRow[21] = cycle.totalOutstanding;
      aoa.push(sumRow);

      totalTables++;
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = merges;
    ws['!cols'] = computeColWidths(aoa);

    // Ensure proper numeric cell formatting across all data & summary rows
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let R = range.s.r; R <= range.e.r; R++) {
      for (const C of NUMERIC_COLUMNS) {
        const addr = XLSX.utils.encode_cell({ r: R, c: C });
        const cell = ws[addr];
        if (cell && typeof cell.v === 'number') {
          cell.t = 'n';
          cell.z = CURRENCY_COLUMNS.has(C) ? '#,##0.00' : '#,##0.##';
        }
      }
    }

    const sheetName = sanitizeSheetName(propGroup.propertyName, usedSheetNames);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  const xlsxBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([xlsxBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const safeFilename = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  let downloaded = false;

  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeFilename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (link.parentNode) document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 4000);
    downloaded = true;
  } catch (err) {
    console.warn('Anchor XLSX download failed, attempting Web Share fallback:', err);
  }

  if (!downloaded && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], safeFilename, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: safeFilename });
        downloaded = true;
      }
    } catch (shareErr) {
      console.warn('Web Share fallback failed:', shareErr);
    }
  }

  if (!downloaded) {
    throw new Error('Could not trigger Excel file download on this device.');
  }

  return { sheets: validGroups.length, tables: totalTables, rows: totalRows };
}
