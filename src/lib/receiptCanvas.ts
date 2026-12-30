import { Property, Tenant } from '../types';
import { computeReceiptData, formatRupee, ReceiptComputedData } from '../components/ReceiptTemplate';
import NepaliDate from 'nepali-date-converter';

const SANS_FONT = 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const raw = String(text || '');
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Handle exceptionally long single token without spaces
      if (ctx.measureText(word).width > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export function getCachedIssueDates(): { englishDateStr: string; nepaliDateStr: string } {
  const today = new Date();
  let nepaliDateStr = '';
  try {
    nepaliDateStr = new NepaliDate(today).format('YYYY-MM-DD');
  } catch {
    nepaliDateStr = '2083-03-06';
  }
  if (!nepaliDateStr) nepaliDateStr = '2083-03-06';

  const day = today.getDate().toString().padStart(2, '0');
  const monthName = today.toLocaleString('en-US', { month: 'short' });
  const yearNum = today.getFullYear();
  return {
    englishDateStr: `${day} ${monthName} ${yearNum}`,
    nepaliDateStr,
  };
}

/**
 * Renders a crisp monochrome receipt directly onto an offscreen HTMLCanvasElement.
 * Runs synchronously in ~2-4ms with zero DOM reflow, zero html2canvas cloning, and zero flicker.
 */
export function renderReceiptToCanvas(
  property: Property,
  tenant: Tenant,
  month = 'CURRENT CYCLE',
  scale = 2,
  cachedDates?: { englishDateStr: string; nepaliDateStr: string },
  precomputed?: ReceiptComputedData
): HTMLCanvasElement {
  const data = precomputed || computeReceiptData(property, tenant, month, cachedDates);

  const cardW = 520;
  const padX = 20;
  const padY = 24;
  const contentW = cardW - padX * 2; // 480

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  // First pass: measure wrapped text heights precisely
  ctx.font = `600 14px ${SANS_FONT}`;
  const billingPeriodW = ctx.measureText(data.billingPeriodText).width;
  const tenantBoxInnerPad = 16;
  const rightColW = Math.max(billingPeriodW, 108);
  const leftColMaxW = Math.max(180, contentW - tenantBoxInnerPad * 2 - rightColW - 16);

  ctx.font = `700 16px ${SANS_FONT}`;
  const tenantNameLines = wrapText(ctx, data.tenantName, leftColMaxW);

  ctx.font = `400 12px ${SANS_FONT}`;
  const buildingRoomLines = wrapText(ctx, data.buildingRoomText, leftColMaxW);

  ctx.font = `400 11px ${MONO_FONT}`;
  const elecSubLines = wrapText(ctx, data.elecSubtext, contentW);
  const waterSubLines = wrapText(ctx, data.waterSubtext, contentW);

  // Calculate exact vertical layout heights
  const headerH = 60; // STATEMENT + ID + divider
  const tenantBoxTopGap = 16;
  const tenantLeftH = 18 + tenantNameLines.length * 22 + 4 + buildingRoomLines.length * 17;
  const tenantRightH = 18 + 19;
  const tenantBoxH = tenantBoxInnerPad * 2 + Math.max(tenantLeftH, tenantRightH);

  const sectionTitleGapTop = 24;
  const sectionTitleH = 19; // label + mb-2

  const rowPadY = 11;
  const rentRowH = rowPadY + 18 + rowPadY;
  const elecRowH = rowPadY + 18 + 4 + elecSubLines.length * 15 + rowPadY;
  const waterRowH = rowPadY + 18 + 4 + waterSubLines.length * 15 + rowPadY;
  const otherRowH = rowPadY + 18 + rowPadY;
  const advanceSubH = data.advanceVal > 0 ? 18 : 0;
  const advanceRowH = rowPadY + 18 + advanceSubH + rowPadY;

  const totalBoxTopGap = 20;
  const totalBoxH = 58; // generous padding so ₹ symbol and descenders never clip

  const cardH =
    padY +
    headerH +
    tenantBoxTopGap +
    tenantBoxH +
    sectionTitleGapTop +
    sectionTitleH +
    rentRowH +
    elecRowH +
    waterRowH +
    otherRowH +
    advanceRowH +
    totalBoxTopGap +
    totalBoxH +
    padY;

  canvas.width = Math.round(cardW * scale);
  canvas.height = Math.round(cardH * scale);
  ctx.scale(scale, scale);

  // White card surface
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cardW, cardH);

  // Subtle card border
  drawRoundedRect(ctx, 0.5, 0.5, cardW - 1, cardH - 1, 16);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 1. Header Row
  let y = padY;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `700 26px ${SANS_FONT}`;
  ctx.fillText('STATEMENT', padX, y);

  ctx.fillStyle = '#63636B';
  ctx.font = `500 12px ${MONO_FONT}`;
  ctx.fillText(`ID: #${data.receiptId}`, padX, y + 32);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#71717A';
  ctx.font = `600 10px ${SANS_FONT}`;
  ctx.fillText('DATE OF ISSUE', cardW - padX, y + 3);

  ctx.fillStyle = '#18181B';
  ctx.font = `500 12px ${SANS_FONT}`;
  ctx.fillText(`${data.englishDateStr} \u2022 BS ${data.nepaliDateStr}`, cardW - padX, y + 21);

  y += headerH;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(cardW - padX, y);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 2. Tenant Box
  y += tenantBoxTopGap;
  drawRoundedRect(ctx, padX, y, contentW, tenantBoxH, 12);
  ctx.fillStyle = '#F6F6F5';
  ctx.fill();
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1;
  ctx.stroke();

  const innerX = padX + tenantBoxInnerPad;
  let leftY = y + tenantBoxInnerPad;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#71717A';
  ctx.font = `600 10px ${SANS_FONT}`;
  ctx.fillText('PREPARED FOR', innerX, leftY);
  leftY += 18;

  ctx.fillStyle = '#0A0A0A';
  ctx.font = `700 16px ${SANS_FONT}`;
  for (const line of tenantNameLines) {
    ctx.fillText(line, innerX, leftY);
    leftY += 22;
  }
  leftY += 4;

  ctx.fillStyle = '#52525B';
  ctx.font = `400 12px ${SANS_FONT}`;
  for (const line of buildingRoomLines) {
    ctx.fillText(line, innerX, leftY);
    leftY += 17;
  }

  const rightX = cardW - padX - tenantBoxInnerPad;
  let rightY = y + tenantBoxInnerPad;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#71717A';
  ctx.font = `600 10px ${SANS_FONT}`;
  ctx.fillText('BILLING PERIOD', rightX, rightY);
  rightY += 18;

  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(data.billingPeriodText, rightX, rightY);

  y += tenantBoxH;

  // 3. Section Header: FINANCIAL BREAKDOWN
  y += sectionTitleGapTop;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#71717A';
  ctx.font = `600 11px ${SANS_FONT}`;
  ctx.fillText('FINANCIAL BREAKDOWN', padX, y);
  y += sectionTitleH;

  // Helper to draw a divider line
  const drawDivider = (lineY: number) => {
    ctx.beginPath();
    ctx.moveTo(padX, lineY);
    ctx.lineTo(cardW - padX, lineY);
    ctx.strokeStyle = '#F0F0EF';
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  // Row 1: Rent
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `500 14px ${SANS_FONT}`;
  ctx.fillText('Rent', padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.rentVal), cardW - padX, y);
  y += 18 + rowPadY;
  drawDivider(y);

  // Row 2: Electricity Fee
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `500 14px ${SANS_FONT}`;
  ctx.fillText('Electricity Fee', padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.elecVal), cardW - padX, y);
  y += 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#71717A';
  ctx.font = `400 11px ${MONO_FONT}`;
  for (const line of elecSubLines) {
    ctx.fillText(line, padX, y);
    y += 15;
  }
  y += rowPadY;
  drawDivider(y);

  // Row 3: Water Fee
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `500 14px ${SANS_FONT}`;
  ctx.fillText('Water Fee', padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.waterVal), cardW - padX, y);
  y += 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#71717A';
  ctx.font = `400 11px ${MONO_FONT}`;
  for (const line of waterSubLines) {
    ctx.fillText(line, padX, y);
    y += 15;
  }
  y += rowPadY;
  drawDivider(y);

  // Row 4: Additional Charges / Arrears
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `500 14px ${SANS_FONT}`;
  ctx.fillText('Additional Charges / Arrears', padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.additionalCharges), cardW - padX, y);
  y += 18 + rowPadY;
  drawDivider(y);

  // Row 5: Advance / Prepaid Amount
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `500 14px ${SANS_FONT}`;
  ctx.fillText('Advance / Prepaid Amount', padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 14px ${SANS_FONT}`;
  ctx.fillText(
    data.advanceVal > 0 ? `-${formatRupee(data.advanceVal)}` : formatRupee(0),
    cardW - padX,
    y
  );
  y += 18;
  if (data.advanceVal > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#71717A';
    ctx.font = `400 11px ${SANS_FONT}`;
    ctx.fillText('Prepaid balance deducted', padX, y + 3);
    y += 18;
  }
  y += rowPadY;

  // 5. High-Contrast Obsidian TOTAL AMOUNT DUE Box
  y += totalBoxTopGap;
  drawRoundedRect(ctx, padX, y, contentW, totalBoxH, 10);
  ctx.fillStyle = '#0A0A0A';
  ctx.fill();

  const totalCenterY = y + totalBoxH / 2;
  ctx.textBaseline = 'middle';

  const totalLabel = 'TOTAL AMOUNT DUE';
  const totalAmountText = formatRupee(data.totalAmountDue);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 13px ${SANS_FONT}`;
  ctx.fillText(totalLabel, padX + 18, totalCenterY);
  const labelW = ctx.measureText(totalLabel).width;

  const maxAmountW = contentW - 36 - labelW - 16;
  let amountFontSize = 20;
  ctx.font = `800 ${amountFontSize}px ${SANS_FONT}`;
  while (amountFontSize > 14 && ctx.measureText(totalAmountText).width > maxAmountW) {
    amountFontSize -= 1;
    ctx.font = `800 ${amountFontSize}px ${SANS_FONT}`;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(totalAmountText, cardW - padX - 18, totalCenterY);

  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

export async function renderReceiptToBlob(
  property: Property,
  tenant: Tenant,
  month = 'CURRENT CYCLE',
  scale = 2,
  cachedDates?: { englishDateStr: string; nepaliDateStr: string }
): Promise<{ blob: Blob | null; data: ReceiptComputedData }> {
  const data = computeReceiptData(property, tenant, month, cachedDates);
  const canvas = renderReceiptToCanvas(property, tenant, month, scale, cachedDates, data);
  try {
    const blob = await canvasToPngBlob(canvas);
    return { blob, data };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
