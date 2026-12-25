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

export const ReceiptTemplate: React.FC<ReceiptTemplateProps> = ({
  property,
  tenant,
  month = 'CURRENT CYCLE',
}) => {
  const billing = getTenantBillingDetails(tenant, property);

  // Date of Issue
  const today = new Date();
  let nepaliDateStr = '';
  try {
    nepaliDateStr = new NepaliDate(today).format('YYYY-MM-DD');
  } catch {
    nepaliDateStr = '2083-03-06';
  }
  if (!nepaliDateStr) {
    nepaliDateStr = '2083-03-06';
  }

  // Exact English Date: 25 Dec 2026
  const day = today.getDate().toString().padStart(2, '0');
  const monthName = today.toLocaleString('en-US', { month: 'short' });
  const yearNum = today.getFullYear();
  const englishDateStr = `${day} ${monthName} ${yearNum}`;

  // Deterministic 5-digit Invoice Number helper
  const getReceiptId = (tenantId: string, monthNameStr: string) => {
    if (!tenantId || tenantId === 'sample') return '83329';
    let hash = 0;
    const str = tenantId + (monthNameStr || 'cycle');
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash % 90000) + 10000;
  };
  const receiptId = getReceiptId(tenant?.id, month);

  // Meter Readings (display formatted safely without touching billing math)
  const prevElec = tenant?.prevElecReading ?? 0;
  const currElec = tenant?.currElecReading ?? 0;
  const elecUnits = billing.elecUnits ?? Math.max(0, currElec - prevElec);
  const elecRate = property?.electricRate ?? 0;

  const prevWater = tenant?.prevWaterReading ?? 0;
  const currWater = tenant?.currWaterReading ?? 0;
  const waterUnits = billing.waterUnits ?? Math.max(0, currWater - prevWater);
  const waterRate = property?.waterRate ?? 0;

  // 1. Rent
  const rentVal = billing.baseRent ?? (tenant?.rent || 0);

  // 2. Electricity Fee
  const elecVal = billing.electricityCharges ?? elecUnits * elecRate;

  // 3. Water Fee
  const waterVal = billing.waterCharges ?? waterUnits * waterRate;

  // 4. Additional Charges / Arrears
  const arrearsVal = billing.openingBalance ?? (tenant?.previousDues || 0);
  const otherVal = billing.otherFees ?? 0;
  const additionalCharges = arrearsVal + otherVal;

  // 5. Advance / Prepaid Amount
  const advanceVal = billing.advance ?? (tenant?.advancePayment || 0);

  // Current Cycle Subtotal (Rent + Electricity + Water + Additional Charges / Arrears - Advance)
  const computedSubtotal = rentVal + elecVal + waterVal + additionalCharges - advanceVal;
  const currentSubtotal =
    tenant?.manualOverrides?.totalDue !== undefined
      ? billing.outstanding
      : computedSubtotal;

  // 6. Payment Received
  const paidVal = billing.paidAmount;

  // 7. Total Amount Due (Current Cycle Subtotal - Payment Received)
  const totalAmountDue = Math.max(0, billing.remaining);

  // Building & Room
  const propName = property?.name || 'Property';
  const roomNum = tenant?.roomNumber || 'N/A';
  const buildingRoomText = `${propName} \u2022 Room ${roomNum}`;

  // Billing period
  const billingPeriodText =
    month && month !== 'Current Cycle' && month !== 'CURRENT CYCLE'
      ? month.toUpperCase()
      : 'CURRENT CYCLE';

  const elecSubtext = formatMeterReadingSubtext(prevElec, currElec, elecUnits, elecRate);
  const waterSubtext = formatMeterReadingSubtext(prevWater, currWater, waterUnits, waterRate);

  const tabularStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

  return (
    <div
      id={`receipt-${tenant?.id || 'default'}`}
      data-tenant-id={tenant?.id}
      data-paid-amount={paidVal}
      data-subtotal={currentSubtotal}
      data-arrears={additionalCharges}
      data-total-due={totalAmountDue}
      className="receipt-card w-[520px] max-w-full mx-auto bg-[#FFFFFF] text-[#0A0A0A] rounded-[16px] border border-[#E4E4E7] select-none box-border text-left print:shadow-none print:border-[#E4E4E7] print:bg-[#FFFFFF]"
      style={{
        backgroundColor: '#FFFFFF',
        color: '#0A0A0A',
        borderRadius: '16px',
        padding: '24px 20px',
        boxShadow: '0 2px 12px rgba(10, 10, 10, 0.04)',
        fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
      }}
    >
      {/* 1. Header Row: Strict two-column layout (no overlap at any mobile width) */}
      <div className="flex flex-nowrap items-start justify-between gap-3 sm:gap-4 pb-4 border-b border-[#E4E4E7]">
        <div className="min-w-0">
          <h1
            className="font-bold text-[#0A0A0A] uppercase m-0"
            style={{
              fontSize: 'clamp(20px, 5.5vw, 26px)',
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
            }}
          >
            STATEMENT
          </h1>
          <p
            className="text-[12px] font-medium text-[#63636B] font-mono tracking-normal mt-1.5 m-0 leading-snug"
            style={tabularStyle}
          >
            ID: #{receiptId}
          </p>
        </div>

        <div className="text-right shrink-0 pt-0.5">
          <p
            className="text-[10px] font-semibold uppercase text-[#71717A] m-0 leading-tight"
            style={{ letterSpacing: '0.08em' }}
          >
            DATE OF ISSUE
          </p>
          <p
            className="text-[10.5px] sm:text-[12px] font-medium text-[#18181B] mt-1.5 m-0 leading-snug whitespace-nowrap"
            style={tabularStyle}
          >
            {englishDateStr} &bull; BS {nepaliDateStr}
          </p>
        </div>
      </div>

      {/* 2. Tenant Box: Top-aligned two-column grid with zero clipping or truncation */}
      <div
        className="mt-4 bg-[#F6F6F5] border border-[#E4E4E7] rounded-[12px] grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4"
        style={{
          backgroundColor: '#F6F6F5',
          padding: '16px',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        <div className="text-left">
          <p
            className="text-[10px] font-semibold uppercase text-[#71717A] m-0 mb-2 leading-tight"
            style={{ letterSpacing: '0.08em' }}
          >
            PREPARED FOR
          </p>
          <h2
            className="text-[16px] font-bold text-[#0A0A0A] m-0 break-words"
            style={{ lineHeight: 1.35 }}
          >
            {tenant?.name || 'Tenant'}
          </h2>
          <p
            className="text-[12px] font-normal text-[#52525B] mt-1 m-0 break-words"
            style={{ lineHeight: 1.4 }}
          >
            {buildingRoomText}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p
            className="text-[10px] font-semibold uppercase text-[#71717A] m-0 mb-2 leading-tight"
            style={{ letterSpacing: '0.08em' }}
          >
            BILLING PERIOD
          </p>
          <p
            className="text-[14px] font-semibold text-[#0A0A0A] uppercase m-0 whitespace-nowrap"
            style={{ ...tabularStyle, lineHeight: 1.35 }}
          >
            {billingPeriodText}
          </p>
        </div>
      </div>

      {/* 3. Section Header: FINANCIAL BREAKDOWN */}
      <p
        className="mt-6 mb-2 text-[11px] font-semibold uppercase text-[#71717A] leading-none"
        style={{ letterSpacing: '0.1em' }}
      >
        FINANCIAL BREAKDOWN
      </p>

      {/* 4. Line Items (strict monochrome with hairline #F0F0EF dividers) */}
      <div>
        {/* 1. Rent */}
        <div className="flex items-baseline justify-between gap-4 py-[10px] border-b border-[#F0F0EF]">
          <span className="text-[14px] font-medium text-[#18181B]">Rent</span>
          <span
            className="text-[14px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
            style={tabularStyle}
          >
            {formatRupee(rentVal)}
          </span>
        </div>

        {/* 2. Electricity Fee */}
        <div className="py-[10px] border-b border-[#F0F0EF]">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[14px] font-medium text-[#18181B]">Electricity Fee</span>
            <span
              className="text-[14px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
              style={tabularStyle}
            >
              {formatRupee(elecVal)}
            </span>
          </div>
          <p
            className="text-[11px] font-normal text-[#71717A] font-mono mt-[2px] m-0 leading-snug text-left"
            style={tabularStyle}
          >
            {elecSubtext}
          </p>
        </div>

        {/* 3. Water Fee */}
        <div className="py-[10px] border-b border-[#F0F0EF]">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[14px] font-medium text-[#18181B]">Water Fee</span>
            <span
              className="text-[14px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
              style={tabularStyle}
            >
              {formatRupee(waterVal)}
            </span>
          </div>
          <p
            className="text-[11px] font-normal text-[#71717A] font-mono mt-[2px] m-0 leading-snug text-left"
            style={tabularStyle}
          >
            {waterSubtext}
          </p>
        </div>

        {/* 4. Additional Charges / Arrears */}
        <div className="flex items-baseline justify-between gap-4 py-[10px] border-b border-[#F0F0EF]">
          <span className="text-[14px] font-medium text-[#18181B]">
            Additional Charges / Arrears
          </span>
          <span
            className="text-[14px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
            style={tabularStyle}
          >
            {formatRupee(additionalCharges)}
          </span>
        </div>

        {/* 5. Advance / Prepaid Amount */}
        <div className="flex items-baseline justify-between gap-4 py-[10px]">
          <div className="min-w-0">
            <span className="text-[14px] font-medium text-[#18181B] block">
              Advance / Prepaid Amount
            </span>
            {advanceVal > 0 && (
              <p className="text-[11px] font-normal text-[#71717A] mt-[2px] m-0 leading-snug">
                Prepaid balance deducted
              </p>
            )}
          </div>
          <span
            className="text-[14px] font-semibold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
            style={tabularStyle}
          >
            {advanceVal > 0 ? `-${formatRupee(advanceVal)}` : formatRupee(0)}
          </span>
        </div>
      </div>

      {/* 5. Current Cycle Subtotal Bar */}
      <div
        className="my-4 bg-[#F6F6F5] rounded-[8px] flex items-center justify-between gap-4"
        style={{
          backgroundColor: '#F6F6F5',
          padding: '10px 14px',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        <span
          className="text-[11px] font-medium uppercase text-[#52525B]"
          style={{ letterSpacing: '0.06em' }}
        >
          CURRENT CYCLE SUBTOTAL
        </span>
        <span
          className="text-[14px] font-bold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
          style={tabularStyle}
        >
          {formatRupee(currentSubtotal)}
        </span>
      </div>

      {/* 6. Payment Received Row (pure monochrome carbon black) */}
      <div className="flex items-baseline justify-between gap-4 py-[10px]">
        <span className="text-[14px] font-medium text-[#18181B]">
          Payment Received
        </span>
        <span
          data-receipt-field="payment-received"
          className="text-[14px] font-bold text-[#0A0A0A] text-right whitespace-nowrap shrink-0"
          style={tabularStyle}
        >
          {formatRupee(paidVal)}
        </span>
      </div>

      {/* 7. High-Contrast Obsidian Total Amount Due Box */}
      <div
        className="mt-4 bg-[#0A0A0A] text-[#FFFFFF] rounded-[10px] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 overflow-visible"
        style={{
          backgroundColor: '#0A0A0A',
          color: '#FFFFFF',
          borderRadius: '10px',
          padding: '16px 18px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          columnGap: '16px',
          rowGap: '4px',
          overflow: 'visible',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        <span
          className="text-[12px] sm:text-[13px] font-bold uppercase text-[#FFFFFF] whitespace-nowrap shrink-0"
          style={{
            letterSpacing: '0.05em',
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
            fontSize: 'clamp(16px, 4.5vw, 20px)',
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
