export interface ExpenseItem {
  id: string;
  name: string;
  amount: number;
}

export interface Property {
  id: string;
  name: string;
  address: string;
  electricRate: number;
  waterRate: number;
  qrCodeDataUrl?: string; // For uploaded QR image
  createdAt: number;
  updatedAt: number;
  defaultExpenses: ExpenseItem[];
}

export interface ManualOverrides {
  openingBalance?: number;
  advanceAmount?: number;
  totalDue?: number;
  paidAmount?: number;
  isPaid?: boolean;
  baseRent?: number;
  electricityCharges?: number;
  waterCharges?: number;
  otherFees?: number;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  tenantName: string;
  month: string; // "May 2026" or "Current"
  timestamp: number;
  fieldName: string;
  oldValue: string;
  newValue: string;
}

export interface Tenant {
  id: string;
  propertyId: string;
  name: string;
  roomNumber: string;
  rent: number;
  previousDues: number; // Arrears (money owed from previous cycles)
  advancePayment?: number; // Advance (money paid extra / prepaid)
  prevElecReading: number;
  currElecReading: number;
  prevWaterReading: number;
  currWaterReading: number;
  whatsappNumber?: string;
  isPaid: boolean;
  paidAmount?: number;
  payments?: PaymentRecord[];
  expenses: ExpenseItem[];
  moveInDate?: string;
  updatedAt: number;
  manualOverrides?: ManualOverrides;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  date: number;
  note?: string;
  remainingBalance?: number;
}

export interface BillingVerificationIssue {
  tenantId: string;
  tenantName: string;
  roomNumber: string;
  propertyName: string;
  issue: string;
  expectedArrears: number;
  actualArrears: number;
}

export interface HistoryTenantSnapshot extends Tenant {
}

export interface FlatHistoryRow {
  billingCycle: string;
  propertyId: string;
  propertyName: string;
  room: string;
  tenantId: string;
  tenantName: string;
  phone: string;
  baseRent: number;
  prevElec: number;
  currElec: number;
  elecUnits: number;
  elecRate: number;
  elecCharge: number;
  prevWater: number;
  currWater: number;
  waterUnits: number;
  waterRate: number;
  waterCharge: number;
  openingArrears: number;
  additionalCharges: number;
  advancePrepaid: number;
  totalPeriodBilling: number;
  totalAmountPaid: number;
  outstandingBalance: number;
  status: 'Paid' | 'Partial' | 'Unpaid';
  paymentDate: string;
  receiptId: string;
}

export interface BillHistoryEntry {
  id: string;
  propertyId: string;
  propertyName?: string;
  month: string; // e.g. "BS-2083-09" or "2026-11"
  createdAt: number;
  // Compact flat CSV tabular text (primary lightweight storage format)
  csv?: string;
  // Optional pre-parsed flat rows
  rows?: FlatHistoryRow[];
  // Legacy snapshot kept optional only for safe fallback reading of old archives
  snapshot?: {
    property: Property;
    tenants: HistoryTenantSnapshot[];
  };
}

export interface SubscriptionPlan {
  name: 'Free' | 'Pro' | 'Unlimited';
  maxProperties: number;
  maxTenants: number;
}

export interface AppData {
  properties: Property[];
  tenants: Tenant[];
  history: BillHistoryEntry[];
  activeMonth?: string;
  dismissedMonth?: string;
  lastBackupAt?: number;
  auditLogs?: AuditLogEntry[];
  supportMasterOverrideMode?: boolean;
  subscriptionPlan?: SubscriptionPlan;
  calendarSystem?: 'AD' | 'BS';
  _timestamp?: number;
  _lastSavedAt?: number;
}

