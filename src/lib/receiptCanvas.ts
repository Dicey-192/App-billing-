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
  scale = 3,
  cachedDates?: { englishDateStr: string; nepaliDateStr: string },
  precomputed?: ReceiptComputedData
): HTMLCanvasElement {
  const data = precomputed || computeReceiptData(property, tenant, month, cachedDates);

  // Fixed uniform narrow portrait slip width matching Rustam Uncle reference (768x1314 ≈ 0.585 aspect ratio)
  // 380px logical CSS width => 1140px exact PNG export width at 3x crisp integer scale
  // Height is strictly content-driven (zero min-height void, zero flex spacer)
  const cardW = 380;
  const padX = 20;
  const padY = 24;
  const contentW = cardW - padX * 2 - 2; // 338px (matches box-sizing: border-box with 1px border on each side)
  const innerLeft = padX + 1;
  const innerRight = cardW - padX - 1;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  // First pass: measure wrapped text precisely inside fixed narrow width
  ctx.font = `700 16px ${SANS_FONT}`;
  const billingPeriodW = ctx.measureText(data.billingPeriodText).width;
  const tenantBoxPadX = 18;
  const tenantBoxPadY = 16;
  const rightColW = Math.min(138, Math.max(billingPeriodW, 96));
  const leftColMaxW = Math.max(150, contentW - tenantBoxPadX * 2 - rightColW - 12);

  ctx.font = `700 18px ${SANS_FONT}`;
  const tenantNameLines = wrapText(ctx, data.tenantName, leftColMaxW);

  ctx.font = `400 13px ${SANS_FONT}`;
  const buildingRoomLines = wrapText(ctx, data.buildingRoomText, leftColMaxW);

  // Reading subtext wraps naturally onto 2 lines inside the narrow 338px content width
  ctx.font = `400 12px ${MONO_FONT}`;
  const elecSubLines = wrapText(ctx, data.elecSubtext, contentW);
  const waterSubLines = wrapText(ctx, data.waterSubtext, contentW);

  // Measure header left/right so STATEMENT and DATE OF ISSUE never collide
  ctx.font = `700 26px ${SANS_FONT}`;
  const statementText = 'STATEMENT';
  const statementW = ctx.measureText(statementText).width;
  const issueDateText = `${data.englishDateStr} \u2022 BS ${data.nepaliDateStr}`;
  const maxDateW = contentW - statementW - 10;
  let issueDateFontSize = 11.5;
  ctx.font = `500 ${issueDateFontSize}px ${SANS_FONT}`;
  while (issueDateFontSize > 9.5 && ctx.measureText(issueDateText).width > maxDateW) {
    issueDateFontSize -= 0.5;
    ctx.font = `500 ${issueDateFontSize}px ${SANS_FONT}`;
  }

  // Exact vertical metrics matching Rustam Uncle receipt
  const headerContentH = 50; // STATEMENT (29px) + 4px gap + ID (17px)
  const headerMarginBottom = 14; // margin above header divider
  const headerH = headerContentH + headerMarginBottom; // 64

  const tenantBoxTopGap = 18; // divider bottom margin
  const tenantLeftH = 19 + tenantNameLines.length * 24 + 4 + buildingRoomLines.length * 18;
  const tenantRightH = 19 + 22;
  const tenantBoxH = tenantBoxPadY * 2 + Math.max(tenantLeftH, tenantRightH);

  const sectionTitleGapTop = 22;
  const sectionTitleH = 16 + 8; // 12px label line (16) + 8px bottom margin

  const rowPadY = 10;
  const feeLineH = 22;
  const subtextGap = 4;
  const subtextLineH = 16.8; // 12px * 1.4 line-height

  const rentRowH = rowPadY + feeLineH + rowPadY;
  const elecRowH = rowPadY + feeLineH + subtextGap + elecSubLines.length * subtextLineH + rowPadY;
  const waterRowH = rowPadY + feeLineH + subtextGap + waterSubLines.length * subtextLineH + rowPadY;
  const otherRowH = rowPadY + feeLineH + rowPadY;
  const advanceSubH = data.advanceVal > 0 ? subtextGap + subtextLineH : 0;
  const advanceRowH = rowPadY + feeLineH + advanceSubH + rowPadY;

  const totalBoxTopGap = 16; // directly below Advance / Prepaid Amount
  const totalBoxPadX = 18;
  const totalBoxPadY = 16;
  const totalBoxH = totalBoxPadY * 2 + 28; // 60px total box height (no clipping)

  // Strictly content-driven height (zero artificial blank spacer)
  const cardH = Math.ceil(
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
    padY
  );

  canvas.width = Math.round(cardW * scale);
  canvas.height = Math.round(cardH * scale);
  ctx.scale(scale, scale);

  // Solid crisp white surface
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cardW, cardH);

  // Subtle monochrome outer border
  drawRoundedRect(ctx, 0.5, 0.5, cardW - 1, cardH - 1, 16);
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 1. Header Row
  let y = padY;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `700 26px ${SANS_FONT}`;
  ctx.fillText(statementText, innerLeft, y);

  ctx.fillStyle = '#6B7280';
  ctx.font = `500 13px ${MONO_FONT}`;
  ctx.fillText(`ID: #${data.receiptId}`, innerLeft, y + 32);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7280';
  ctx.font = `600 11px ${SANS_FONT}`;
  ctx.fillText('DATE OF ISSUE', innerRight, y - 2);

  ctx.fillStyle = '#111827';
  ctx.font = `500 ${issueDateFontSize}px ${SANS_FONT}`;
  ctx.fillText(issueDateText, innerRight, y + 18);

  y += headerH;
  ctx.beginPath();
  ctx.moveTo(innerLeft, y);
  ctx.lineTo(innerRight, y);
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 2. Tenant Box
  y += tenantBoxTopGap;
  drawRoundedRect(ctx, innerLeft, y, contentW, tenantBoxH, 12);
  ctx.fillStyle = '#F6F6F6';
  ctx.fill();
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.stroke();

  const tenantInnerX = innerLeft + tenantBoxPadX;
  let leftY = y + tenantBoxPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = `600 11px ${SANS_FONT}`;
  ctx.fillText('PREPARED FOR', tenantInnerX, leftY);
  leftY += 19;

  ctx.fillStyle = '#0A0A0A';
  ctx.font = `700 18px ${SANS_FONT}`;
  for (const line of tenantNameLines) {
    ctx.fillText(line, tenantInnerX, leftY);
    leftY += 24;
  }
  leftY += 4;

  ctx.fillStyle = '#52525B';
  ctx.font = `400 13px ${SANS_FONT}`;
  for (const line of buildingRoomLines) {
    ctx.fillText(line, tenantInnerX, leftY);
    leftY += 18;
  }

  const tenantRightX = innerRight - tenantBoxPadX;
  let rightY = y + tenantBoxPadY;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7280';
  ctx.font = `600 11px ${SANS_FONT}`;
  ctx.fillText('BILLING PERIOD', tenantRightX, rightY);
  rightY += 19;

  let periodFontSize = 16;
  ctx.font = `700 ${periodFontSize}px ${SANS_FONT}`;
  while (periodFontSize > 12 && ctx.measureText(data.billingPeriodText).width > rightColW) {
    periodFontSize -= 0.5;
    ctx.font = `700 ${periodFontSize}px ${SANS_FONT}`;
  }
  ctx.fillStyle = '#0A0A0A';
  ctx.fillText(data.billingPeriodText, tenantRightX, rightY);

  y += tenantBoxH;

  // 3. Section Header: FINANCIAL BREAKDOWN
  y += sectionTitleGapTop;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = `600 12px ${SANS_FONT}`;
  ctx.fillText('FINANCIAL BREAKDOWN', innerLeft, y);
  y += sectionTitleH;

  // Hairline row divider helper
  const drawDivider = (lineY: number) => {
    ctx.beginPath();
    ctx.moveTo(innerLeft, lineY);
    ctx.lineTo(innerRight, lineY);
    ctx.strokeStyle = '#F1F1F1';
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  // Row 1: Rent
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillText('Rent', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 16px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.rentVal), innerRight, y);
  y += feeLineH + rowPadY;
  drawDivider(y);

  // Row 2: Electricity Fee
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillText('Electricity Fee', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 16px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.elecVal), innerRight, y);
  y += feeLineH + subtextGap;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = `400 12px ${MONO_FONT}`;
  for (const line of elecSubLines) {
    ctx.fillText(line, innerLeft, y);
    y += subtextLineH;
  }
  y += rowPadY;
  drawDivider(y);

  // Row 3: Water Fee
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillText('Water Fee', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 16px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.waterVal), innerRight, y);
  y += feeLineH + subtextGap;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = `400 12px ${MONO_FONT}`;
  for (const line of waterSubLines) {
    ctx.fillText(line, innerLeft, y);
    y += subtextLineH;
  }
  y += rowPadY;
  drawDivider(y);

  // Row 4: Additional Charges / Arrears
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillText('Additional Charges / Arrears', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 16px ${SANS_FONT}`;
  ctx.fillText(formatRupee(data.additionalCharges), innerRight, y);
  y += feeLineH + rowPadY;
  drawDivider(y);

  // Row 5: Advance / Prepaid Amount (no bottom divider before TOTAL AMOUNT DUE box)
  y += rowPadY;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillText('Advance / Prepaid Amount', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `600 16px ${SANS_FONT}`;
  ctx.fillText(
    data.advanceVal > 0 ? `-${formatRupee(data.advanceVal)}` : formatRupee(0),
    innerRight,
    y
  );
  y += feeLineH;
  if (data.advanceVal > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6B7280';
    ctx.font = `400 12px ${SANS_FONT}`;
    ctx.fillText('Prepaid balance deducted', innerLeft, y + subtextGap);
    y += subtextGap + subtextLineH;
  }
  y += rowPadY;

  // 5. High-Contrast Obsidian TOTAL AMOUNT DUE Box directly below line items (16px gap, zero blank void)
  y += totalBoxTopGap;
  drawRoundedRect(ctx, innerLeft, y, contentW, totalBoxH, 10);
  ctx.fillStyle = '#0A0A0A';
  ctx.fill();

  const totalCenterY = y + totalBoxH / 2;
  ctx.textBaseline = 'middle';

  const totalLabel = 'TOTAL AMOUNT DUE';
  const totalAmountText = formatRupee(data.totalAmountDue);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 14px ${SANS_FONT}`;
  ctx.fillText(totalLabel, innerLeft + totalBoxPadX, totalCenterY);
  const labelW = ctx.measureText(totalLabel).width;

  const maxAmountW = contentW - totalBoxPadX * 2 - labelW - 12;
  let amountFontSize = 22;
  ctx.font = `800 ${amountFontSize}px ${SANS_FONT}`;
  while (amountFontSize > 15 && ctx.measureText(totalAmountText).width > maxAmountW) {
    amountFontSize -= 0.5;
    ctx.font = `800 ${amountFontSize}px ${SANS_FONT}`;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(totalAmountText, innerRight - totalBoxPadX, totalCenterY);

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
  scale = 3,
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
