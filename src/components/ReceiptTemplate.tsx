import React from 'react';
import { Property, Tenant } from '../types';
import { getTenantBillingDetails } from '../lib/utils';
import NepaliDate from 'nepali-date-converter';

interface ReceiptTemplateProps {
  property: Property;
  tenant: Tenant;
  month?: string;
}

// Custom precise Rupee formatting helper: ₹22,000.00
export function formatRupee(amount: number): string {
  const val = Math.abs(amount || 0);
  const formatted = val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (amount < 0 ? '-₹' : '₹') + formatted;
}

// Format meter reading subtext safely so we never display "635 → 0" when a previous reading exists
export function formatMeterReadingSubtext(
  prevReading: number,
  currReading: number,
  units: number,
  rate: number
): string {
  const safePrev = Number(prevReading) || 0;
  const rawCurr = Number(currReading) || 0;
  const displayCurr = safePrev > 0 && rawCurr < safePrev ? safePrev : rawCurr;
  const displayUnits = Math.max(0, Number(units) || 0);

  if (safePrev === 0 && displayCurr === 0 && displayUnits === 0) {
    return 'No usage recorded';
  }

  return `Prev: ${safePrev} \u2192 Curr: ${displayCurr} \u2022 ${displayUnits} Units @ ${formatRupee(rate)}/unit`;
}

// Deterministic 5-digit Invoice Number helper
export function getReceiptId(tenantId: string, monthNameStr: string): string | number {
  if (!tenantId || tenantId === 'sample') return '83329';
  let hash = 0;
  const str = tenantId + (monthNameStr || 'cycle');
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash % 90000) + 10000;
}

export interface ReceiptComputedData {
  receiptId: string | number;
  englishDateStr: string;
  nepaliDateStr: string;
  tenantName: string;
  buildingRoomText: string;
  billingPeriodText: string;
  rentVal: number;
  elecVal: number;
  elecSubtext: string;
  waterVal: number;
  waterSubtext: string;
  additionalCharges: number;
  advanceVal: number;
  currentSubtotal: number;
  paidVal: number;
  totalAmountDue: number;
}

export function computeReceiptData(
  property: Property,
  tenant: Tenant,
  month = 'CURRENT CYCLE',
  cachedDates?: { englishDateStr: string; nepaliDateStr: string }
): ReceiptComputedData {
  const billing = getTenantBillingDetails(tenant, property);

  let nepaliDateStr = cachedDates?.nepaliDateStr || '';
  let englishDateStr = cachedDates?.englishDateStr || '';

  if (!nepaliDateStr || !englishDateStr) {
    const today = new Date();
    if (!nepaliDateStr) {
      try {
        nepaliDateStr = new NepaliDate(today).format('YYYY-MM-DD');
      } catch {
        nepaliDateStr = '2083-03-06';
      }
      if (!nepaliDateStr) nepaliDateStr = '2083-03-06';
    }
    if (!englishDateStr) {
      const day = today.getDate().toString().padStart(2, '0');
      const monthName = today.toLocaleString('en-US', { month: 'short' });
      const yearNum = today.getFullYear();
      englishDateStr = `${day} ${monthName} ${yearNum}`;
    }
  }

  const receiptId = getReceiptId(tenant?.id, month);

  const prevElec = tenant?.prevElecReading ?? 0;
  const currElec = tenant?.currElecReading ?? 0;
  const elecUnits = billing.elecUnits ?? Math.max(0, currElec - prevElec);
  const elecRate = property?.electricRate ?? 0;

  const prevWater = tenant?.prevWaterReading ?? 0;
  const currWater = tenant?.currWaterReading ?? 0;
  const waterUnits = billing.waterUnits ?? Math.max(0, currWater - prevWater);
  const waterRate = property?.waterRate ?? 0;

  const rentVal = billing.baseRent ?? (tenant?.rent || 0);
  const elecVal = billing.electricityCharges ?? elecUnits * elecRate;
  const waterVal = billing.waterCharges ?? waterUnits * waterRate;

  const arrearsVal = billing.openingBalance ?? (tenant?.previousDues || 0);
  const otherVal = billing.otherFees ?? 0;
  const additionalCharges = arrearsVal + otherVal;

  const advanceVal = billing.advance ?? (tenant?.advancePayment || 0);

  const computedSubtotal = rentVal + elecVal + waterVal + additionalCharges - advanceVal;
  const currentSubtotal =
    tenant?.manualOverrides?.totalDue !== undefined
      ? billing.outstanding
      : computedSubtotal;

  const paidVal = billing.paidAmount;
  const totalAmountDue = Math.max(0, billing.remaining);

  const propName = property?.name || 'Property';
  const roomNum = tenant?.roomNumber || 'N/A';
  const buildingRoomText = `${propName} \u2022 Room ${roomNum}`;

  const billingPeriodText =
    month && month !== 'Current Cycle' && month !== 'CURRENT CYCLE'
      ? month.toUpperCase()
      : 'CURRENT CYCLE';

  const elecSubtext = formatMeterReadingSubtext(prevElec, currElec, elecUnits, elecRate);
  const waterSubtext = formatMeterReadingSubtext(prevWater, currWater, waterUnits, waterRate);

  return {
    receiptId,
    englishDateStr,
    nepaliDateStr,
    tenantName: tenant?.name || 'Tenant',
    buildingRoomText,
    billingPeriodText,
    rentVal,
    elecVal,
    elecSubtext,
    waterVal,
    waterSubtext,
    additionalCharges,
    advanceVal,
    currentSubtotal,
    paidVal,
    totalAmountDue,
  };
}

export const ReceiptTemplate: React.FC<ReceiptTemplateProps> = ({
  property,
  tenant,
  month = 'CURRENT CYCLE',
}) => {
  const {
    receiptId,
    englishDateStr,
    nepaliDateStr,
    tenantName,
    buildingRoomText,
    billingPeriodText,
    rentVal,
    elecVal,
    elecSubtext,
    waterVal,
    waterSubtext,
    additionalCharges,
    advanceVal,
    currentSubtotal,
    paidVal,
    totalAmountDue,
  } = computeReceiptData(property, tenant, month);

  const tabularStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

  return (
    <div
      id={`receipt-${tenant?.id || 'default'}`}
      data-tenant-id={tenant?.id}
      data-paid-amount={paidVal}
      data-subtotal={currentSubtotal}
      data-arrears={additionalCharges}
      data-total-due={totalAmountDue}
      className="receipt-card w-[380px] min-w-[380px] max-w-[380px] mx-auto bg-[#FFFFFF] text-[#0A0A0A] rounded-[16px] border border-[#E5E7EB] select-none box-border text-left print:shadow-none print:border-[#E5E7EB] print:bg-[#FFFFFF]"
      style={{
        width: '380px',
        minWidth: '380px',
        maxWidth: '380px',
        backgroundColor: '#FFFFFF',
        color: '#0A0A0A',
        borderRadius: '16px',
        padding: '24px 20px',
        height: 'auto',
        boxShadow: '0 2px 12px rgba(10, 10, 10, 0.04)',
        fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
      }}
    >
      {/* 1. Header Row */}
      <div
        className="flex flex-nowrap items-start justify-between gap-2.5 border-b border-[#E5E7EB]"
        style={{ paddingBottom: '14px', marginBottom: '18px' }}
      >
        <div className="min-w-0 shrink-0">
          <h1
            className="font-bold text-[#0A0A0A] uppercase m-0"
            style={{
              fontSize: '26px',
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
            }}
          >
            STATEMENT
          </h1>
          <p
            className="text-[13px] font-medium text-[#6B7280] font-mono tracking-normal m-0 leading-snug"
            style={{ ...tabularStyle, marginTop: '4px' }}
          >
            ID: #{receiptId}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p
            className="text-[11px] font-semibold uppercase text-[#6B7280] m-0 leading-tight"
            style={{ letterSpacing: '0.06em' }}
          >
            DATE OF ISSUE
          </p>
          <p
            className="text-[11.5px] font-medium text-[#111827] m-0 leading-snug whitespace-nowrap"
            style={{ ...tabularStyle, marginTop: '6px' }}
          >
            {englishDateStr} &bull; BS {nepaliDateStr}
          </p>
        </div>
      </div>

      {/* 2. Tenant Box */}
      <div
        className="bg-[#F6F6F6] border border-[#E5E7EB] rounded-[12px] grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"
        style={{
          backgroundColor: '#F6F6F6',
          padding: '16px 18px',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        <div className="text-left min-w-0">
          <p
            className="text-[11px] font-semibold uppercase text-[#6B7280] m-0 leading-tight"
            style={{ letterSpacing: '0.06em', marginBottom: '6px' }}
          >
            PREPARED FOR
          </p>
          <h2
            className="text-[18px] font-bold text-[#0A0A0A] m-0 break-words"
            style={{ lineHeight: 1.3 }}
          >
            {tenant?.name || 'Tenant'}
          </h2>
          <p
            className="text-[13px] font-normal text-[#52525B] m-0 break-words"
            style={{ marginTop: '4px', lineHeight: 1.38 }}
          >
            {buildingRoomText}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p
            className="text-[11px] font-semibold uppercase text-[#6B7280] m-0 leading-tight"
            style={{ letterSpacing: '0.06em', marginBottom: '6px' }}
          >
            BILLING PERIOD
          </p>
          <p
            className="text-[16px] font-bold text-[#0A0A0A] uppercase m-0 whitespace-nowrap"
            style={{ ...tabularStyle, lineHeight: 1.3 }}
          >
            {billingPeriodText}
          </p>
        </div>
      </div>

      {/* 3. Section Header: FINANCIAL BREAKDOWN */}
      <p
        className="text-[12px] font-semibold uppercase text-[#6B7280] leading-none"
        style={{ letterSpacing: '0.08em', margin: '22px 0 8px' }}
      >
        FINANCIAL BREAKDOWN
      </p>

      {/* 4. Line Items (strict monochrome with hairline #F1F1F1 dividers) */}
      <div>
        {/* 1. Rent */}
        <div
          className="flex items-baseline justify-between gap-3 border-b border-[#F1F1F1]"
          style={{ padding: '10px 0' }}
        >
          <span className="text-[16px] font-medium text-[#111827] leading-[22px]">Rent</span>
          <span
            className="text-[16px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0 leading-[22px]"
            style={tabularStyle}
          >
            {formatRupee(rentVal)}
          </span>
        </div>

        {/* 2. Electricity Fee */}
        <div className="border-b border-[#F1F1F1]" style={{ padding: '10px 0' }}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] font-medium text-[#111827] leading-[22px]">
              Electricity Fee
            </span>
            <span
              className="text-[16px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0 leading-[22px]"
              style={tabularStyle}
            >
              {formatRupee(elecVal)}
            </span>
          </div>
          <p
            className="text-[12px] font-normal text-[#6B7280] font-mono m-0 text-left break-words"
            style={{ ...tabularStyle, marginTop: '4px', lineHeight: 1.4 }}
          >
            {elecSubtext}
          </p>
        </div>

        {/* 3. Water Fee */}
        <div className="border-b border-[#F1F1F1]" style={{ padding: '10px 0' }}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] font-medium text-[#111827] leading-[22px]">
              Water Fee
            </span>
            <span
              className="text-[16px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0 leading-[22px]"
              style={tabularStyle}
            >
              {formatRupee(waterVal)}
            </span>
          </div>
          <p
            className="text-[12px] font-normal text-[#6B7280] font-mono m-0 text-left break-words"
            style={{ ...tabularStyle, marginTop: '4px', lineHeight: 1.4 }}
          >
            {waterSubtext}
          </p>
        </div>

        {/* 4. Additional Charges / Arrears */}
        <div
          className="flex items-baseline justify-between gap-3 border-b border-[#F1F1F1]"
          style={{ padding: '10px 0' }}
        >
          <span className="text-[16px] font-medium text-[#111827] leading-[22px]">
            Additional Charges / Arrears
          </span>
          <span
            className="text-[16px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0 leading-[22px]"
            style={tabularStyle}
          >
            {formatRupee(additionalCharges)}
          </span>
        </div>

        {/* 5. Advance / Prepaid Amount */}
        <div className="flex items-baseline justify-between gap-3" style={{ padding: '10px 0' }}>
          <div className="min-w-0">
            <span className="text-[16px] font-medium text-[#111827] block leading-[22px]">
              Advance / Prepaid Amount
            </span>
            {advanceVal > 0 && (
              <p
                className="text-[12px] font-normal text-[#6B7280] m-0"
                style={{ marginTop: '4px', lineHeight: 1.4 }}
              >
                Prepaid balance deducted
              </p>
            )}
          </div>
          <span
            className="text-[16px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0 leading-[22px]"
            style={tabularStyle}
          >
            {advanceVal > 0 ? `-${formatRupee(advanceVal)}` : formatRupee(0)}
          </span>
        </div>
      </div>

      {/* 5. High-Contrast Obsidian Total Amount Due Box directly below Advance / Prepaid Amount (16px gap, zero blank void) */}
      <div
        className="bg-[#0A0A0A] text-[#FFFFFF] rounded-[10px] flex items-center justify-between gap-3 overflow-visible"
        style={{
          marginTop: '16px',
          padding: '16px 18px',
          backgroundColor: '#0A0A0A',
          color: '#FFFFFF',
          borderRadius: '10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          columnGap: '12px',
          overflow: 'visible',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        <span
          className="text-[14px] font-bold uppercase text-[#FFFFFF] whitespace-nowrap shrink-0"
          style={{
            letterSpacing: '0.04em',
            lineHeight: 1.25,
            flexShrink: 0,
          }}
        >
          TOTAL AMOUNT DUE
        </span>
        <span
          data-receipt-field="total-amount-due"
          className="font-extrabold text-[#FFFFFF] text-right whitespace-nowrap overflow-visible ml-auto"
          style={{
            ...tabularStyle,
            fontSize: '22px',
            fontWeight: 800,
            lineHeight: 1.25,
            overflow: 'visible',
          }}
        >
          {formatRupee(totalAmountDue)}
        </span>
      </div>
    </div>
  );
};
