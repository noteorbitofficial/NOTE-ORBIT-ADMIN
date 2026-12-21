import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  affiliates,
  banners,
  categories,
  coupons,
  couponUsage,
  customers,
  databaseBackups,
  downloadLogs,
  ebooks,
  emailLogs,
  emailTemplates,
  homepageSections,
  orderItems,
  orders,
  paymentGatewayConfigs,
  payments,
  popups,
  promotionalOffers,
  referralConversions,
  refunds,
  reviews,
  seoSettings,
  upiQrConfigs,
  websitePages,
  websiteSettings,
  whatsappTemplates,
} from '../db/schema.ts';
import {
  computeAffiliateCommissionCents,
  formatMoney,
  generateInvoiceNumber,
} from '../lib/domain.ts';
import { deliverPaidOrder, getSettingValue, logAudit } from './services.ts';
import { evaluateIntegrationEnv } from './envConfig.ts';

export const BACKUPS_DIR = path.resolve(process.cwd(), 'storage', 'backups');
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

// ---------- PDF WATERMARKING ----------

export async function watermarkPdfBuffer(
  sourcePdf: Buffer,
  watermark: {
    customerName: string;
    customerEmail: string;
    orderNumber: string;
    businessName?: string;
  },
): Promise<{ buffer: Buffer; watermarked: boolean; warning?: string }> {
  try {
    const pdfDoc = await PDFDocument.load(sourcePdf, { ignoreEncryption: false });
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pages = pdfDoc.getPages();
    const label = watermark.businessName ?? 'KRN TRADER';
    const stampDate = new Date().toISOString().slice(0, 10);
    const diagText = `Licensed to ${watermark.customerEmail} | ${watermark.orderNumber}`;
    const footerText = `${label} Digital License — Buyer: ${watermark.customerName} (${watermark.customerEmail}) | Order: ${watermark.orderNumber} | ${stampDate}`;

    for (const page of pages) {
      const { width, height } = page.getSize();
      page.drawText(diagText, {
        x: Math.max(24, width * 0.14),
        y: height * 0.35,
        size: Math.min(20, Math.max(10, Math.round(width / 32))),
        font,
        color: rgb(0.45, 0.48, 0.56),
        opacity: 0.12,
        rotate: degrees(35),
      });
      page.drawText(footerText.slice(0, 130), {
        x: 24,
        y: 12,
        size: 7.5,
        font,
        color: rgb(0.35, 0.38, 0.45),
        opacity: 0.65,
      });
    }

    pdfDoc.setSubject(`Licensed copy for ${watermark.customerEmail} (${watermark.orderNumber})`);
    pdfDoc.setProducer(`${label} Secure Digital Delivery`);
    const bytes = await pdfDoc.save();
    return { buffer: Buffer.from(bytes), watermarked: true };
  } catch (err) {
    const warning = err instanceof Error ? err.message : 'PDF watermarking skipped';
    return { buffer: sourcePdf, watermarked: false, warning };
  }
}

// ---------- PDF INVOICE GENERATION ----------

export async function generateInvoicePdfBuffer(params: {
  invoiceNumber: string;
  orderNumber: string;
  orderDate: Date;
  currency: string;
  businessName: string;
  businessEmail: string;
  businessPhone: string;
  businessAddress: string;
  gstin?: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  paymentMethod: string;
  paymentStatus: string;
  items: { title: string; quantity: number; unitPriceCents: number }[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  taxLabel?: string;
  footerNote?: string;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.09, 0.145, 0.33);
  const slate = rgb(0.39, 0.45, 0.55);
  const dark = rgb(0.06, 0.09, 0.16);
  const lineCol = rgb(0.88, 0.91, 0.94);

  let y = 795;

  // Header strip
  page.drawRectangle({ x: 0, y: 745, width: 595.28, height: 96.89, color: navy });
  page.drawText(params.businessName, { x: 42, y: 794, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText('TAX INVOICE', { x: 430, y: 794, size: 16, font: bold, color: rgb(0.8, 0.88, 1) });
  page.drawText(`Invoice: ${params.invoiceNumber}`, { x: 42, y: 770, size: 9.5, font, color: rgb(0.85, 0.9, 0.98) });
  page.drawText(`Order: ${params.orderNumber}`, { x: 42, y: 756, size: 9.5, font, color: rgb(0.85, 0.9, 0.98) });
  page.drawText(`Date: ${params.orderDate.toISOString().slice(0, 10)}`, { x: 430, y: 770, size: 9.5, font, color: rgb(0.85, 0.9, 0.98) });
  page.drawText(`Status: ${params.paymentStatus.toUpperCase()}`, { x: 430, y: 756, size: 9.5, font: bold, color: rgb(0.45, 0.95, 0.84) });

  y = 708;
  page.drawText('SELLER DETAILS', { x: 42, y, size: 8, font: bold, color: slate });
  page.drawText('BILLED TO', { x: 320, y, size: 8, font: bold, color: slate });
  y -= 16;

  page.drawText(params.businessName, { x: 42, y, size: 11, font: bold, color: dark });
  page.drawText(params.customerName, { x: 320, y, size: 11, font: bold, color: dark });
  y -= 14;
  page.drawText(params.businessEmail, { x: 42, y, size: 9, font, color: slate });
  page.drawText(params.customerEmail, { x: 320, y, size: 9, font, color: slate });
  y -= 14;
  page.drawText(params.businessPhone || '', { x: 42, y, size: 9, font, color: slate });
  page.drawText(params.customerPhone || '', { x: 320, y, size: 9, font, color: slate });
  y -= 14;
  if (params.businessAddress) {
    page.drawText(params.businessAddress.slice(0, 55), { x: 42, y, size: 9, font, color: slate });
    y -= 14;
  }
  if (params.gstin) {
    page.drawText(`GSTIN: ${params.gstin}`, { x: 42, y, size: 9, font: bold, color: dark });
    y -= 14;
  }

  y -= 18;
  // Table header
  page.drawRectangle({ x: 42, y: y - 4, width: 511, height: 24, color: rgb(0.95, 0.97, 0.99) });
  page.drawText('ITEM', { x: 50, y: y + 4, size: 8.5, font: bold, color: slate });
  page.drawText('QTY', { x: 370, y: y + 4, size: 8.5, font: bold, color: slate });
  page.drawText('UNIT PRICE', { x: 410, y: y + 4, size: 8.5, font: bold, color: slate });
  page.drawText('AMOUNT', { x: 492, y: y + 4, size: 8.5, font: bold, color: slate });
  y -= 26;

  // pdf-lib StandardFonts Helvetica uses WinAnsi encoding (no ₹ glyph); use INR/USD label cleanly
  const safeMoney = (cents: number) => `${params.currency} ${(cents / 100).toFixed(2)}`;

  for (const item of params.items) {
    page.drawText(item.title.slice(0, 48), { x: 50, y, size: 9.5, font, color: dark });
    page.drawText(String(item.quantity), { x: 375, y, size: 9.5, font, color: dark });
    page.drawText(safeMoney(item.unitPriceCents), { x: 410, y, size: 9.5, font, color: dark });
    page.drawText(safeMoney(item.unitPriceCents * item.quantity), { x: 486, y, size: 9.5, font: bold, color: dark });
    y -= 10;
    page.drawLine({ start: { x: 42, y }, end: { x: 553, y }, thickness: 0.5, color: lineCol });
    y -= 18;
  }

  y -= 12;
  const drawTotalRow = (label: string, val: string, isBold = false) => {
    page.drawText(label, { x: 350, y, size: isBold ? 11 : 9.5, font: isBold ? bold : font, color: isBold ? navy : slate });
    page.drawText(val, { x: 468, y, size: isBold ? 11 : 9.5, font: isBold ? bold : font, color: isBold ? navy : dark });
    y -= isBold ? 22 : 16;
  };

  drawTotalRow('Subtotal', safeMoney(params.subtotalCents));
  if (params.discountCents > 0) drawTotalRow('Discount', `-${safeMoney(params.discountCents)}`);
  drawTotalRow(params.taxLabel || 'Tax (GST)', safeMoney(params.taxCents));
  page.drawLine({ start: { x: 350, y: y + 6 }, end: { x: 553, y: y + 6 }, thickness: 1, color: navy });
  drawTotalRow('TOTAL', safeMoney(params.totalCents), true);

  y -= 10;
  page.drawText(`Payment Method: ${params.paymentMethod.toUpperCase()}`, { x: 42, y, size: 9, font, color: slate });
  page.drawText(
    params.footerNote || 'Digital products are licensed for personal use. Thank you for purchasing from KRN TRADER.',
    { x: 42, y: 48, size: 8.5, font, color: slate },
  );

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

// ---------- EXCEL (.XLSX) REPORT BUILDER ----------

export async function buildExcelWorkbookBuffer(
  sheets: { name: string; headers: string[]; rows: (string | number | boolean | null | undefined)[][] }[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KRN TRADER Backend';
  wb.created = new Date();

  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31));
    ws.addRow(sheet.headers);
    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF172554' } };

    for (const row of sheet.rows) {
      const safeRow = row.map((v) => {
        if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return `'${v}`;
        return v ?? '';
      });
      ws.addRow(safeRow);
    }
    ws.columns.forEach((col, i) => {
      const hdrLen = (sheet.headers[i] ?? '').length;
      col.width = Math.min(44, Math.max(14, hdrLen + 6));
    });
  }

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

// ---------- SMTP EMAIL SUPPORT (PRESERVES RESEND TOO) ----------

export async function sendSmtpEmail(params: {
  to: string;
  subject: string;
  body: string;
  templateKey: string;
  orderId?: number | null;
}): Promise<{ sent: boolean; error?: string }> {
  const env = evaluateIntegrationEnv();
  const host = env.smtp.host;
  const user = env.smtp.user;
  const pass = env.smtp.pass;
  const port = env.smtp.port;
  const fromEmail = env.email.fromAddress;

  if (!host || !user || !pass) {
    return { sent: false, error: 'SMTP is in mock_disabled mode (missing or dummy placeholder credentials). No real email was sent.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: fromEmail,
      to: params.to,
      subject: params.subject,
      text: params.body,
    });
    await db.insert(emailLogs).values({
      recipient: params.to,
      subject: params.subject,
      templateKey: params.templateKey,
      orderId: params.orderId ?? null,
      status: 'sent',
      errorDetails: '',
      retryCount: 0,
    });
    return { sent: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
    await db.insert(emailLogs).values({
      recipient: params.to,
      subject: params.subject,
      templateKey: params.templateKey,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: msg.slice(0, 300),
      retryCount: 0,
    });
    return { sent: false, error: msg };
  }
}

// ---------- TRUSTED SERVER-SIDE GATEWAY VERIFICATION & REFUNDS ----------

export async function verifyPaymentWithGateway(params: {
  gateway: string;
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  expectedAmountCents: number;
  signature?: string;
}): Promise<{ verified: boolean; status: string; rawResponse: Record<string, unknown>; error?: string }> {
  const { gateway, gatewayPaymentId, gatewayOrderId, expectedAmountCents, signature } = params;

  const env = evaluateIntegrationEnv();

  if (gateway === 'razorpay') {
    const keyId = env.razorpay.keyId;
    const keySecret = env.razorpay.keySecret;
    if (!keyId || !keySecret) {
      return {
        verified: false,
        status: 'mock_disabled',
        rawResponse: { mode: 'mock_disabled' },
        error: 'Razorpay is in mock_disabled mode (missing or dummy placeholder credentials). No real API call was made.',
      };
    }
    // Check HMAC signature if both order & payment IDs supplied
    if (gatewayOrderId && gatewayPaymentId && signature) {
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${gatewayOrderId}|${gatewayPaymentId}`)
        .digest('hex');
      const a = Buffer.from(signature, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { verified: false, status: 'invalid_signature', rawResponse: {}, error: 'Razorpay signature mismatch.' };
      }
    }
    if (!gatewayPaymentId) {
      return { verified: false, status: 'missing_payment_id', rawResponse: {}, error: 'gatewayPaymentId is required.' };
    }
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(gatewayPaymentId)}`, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (!resp.ok) {
      return {
        verified: false,
        status: 'gateway_error',
        rawResponse: { httpStatus: resp.status },
        error: `Razorpay verification returned HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as Record<string, unknown>;
    const amountMatches = Number(data.amount ?? 0) === expectedAmountCents;
    const isCaptured = data.status === 'captured';
    return {
      verified: isCaptured && amountMatches,
      status: isCaptured && amountMatches ? 'successful' : String(data.status ?? 'unverified'),
      rawResponse: data,
      error: !amountMatches ? 'Paid amount does not match order total.' : !isCaptured ? 'Payment is not captured.' : undefined,
    };
  }

  if (gateway === 'cashfree') {
    const appId = env.cashfree.appId;
    const secret = env.cashfree.secretKey;
    if (!appId || !secret) {
      return {
        verified: false,
        status: 'mock_disabled',
        rawResponse: { mode: 'mock_disabled' },
        error: 'Cashfree is in mock_disabled mode (missing or dummy placeholder credentials). No real API call was made.',
      };
    }
    if (!gatewayOrderId) {
      return { verified: false, status: 'missing_order_id', rawResponse: {}, error: 'gatewayOrderId is required.' };
    }
    const host = env.cashfree.env === 'live' ? 'https://api.cashfree.com' : 'https://sandbox.cashfree.com';
    const resp = await fetch(`${host}/pg/orders/${encodeURIComponent(gatewayOrderId)}`, {
      headers: {
        'x-client-id': appId,
        'x-client-secret': secret,
        'x-api-version': '2023-08-01',
      },
    });
    if (!resp.ok) {
      return {
        verified: false,
        status: 'gateway_error',
        rawResponse: { httpStatus: resp.status },
        error: `Cashfree verification returned HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as Record<string, unknown>;
    const isPaid = data.order_status === 'PAID';
    const amtCents = Math.round(Number(data.order_amount ?? 0) * 100);
    const amountMatches = amtCents === expectedAmountCents;
    return {
      verified: isPaid && amountMatches,
      status: isPaid && amountMatches ? 'successful' : String(data.order_status ?? 'unverified'),
      rawResponse: data,
      error: !amountMatches ? 'Paid amount mismatch.' : !isPaid ? 'Order not marked PAID by Cashfree.' : undefined,
    };
  }

  if (gateway === 'phonepe') {
    const merchantId = env.phonepe.merchantId;
    const saltKey = env.phonepe.saltKey;
    const saltIndex = env.phonepe.saltIndex;
    if (!merchantId || !saltKey) {
      return {
        verified: false,
        status: 'mock_disabled',
        rawResponse: { mode: 'mock_disabled' },
        error: 'PhonePe is in mock_disabled mode (missing or dummy placeholder credentials). No real API call was made.',
      };
    }
    if (!gatewayOrderId) {
      return { verified: false, status: 'missing_order_id', rawResponse: {}, error: 'merchantTransactionId (gatewayOrderId) is required.' };
    }
    const apiPath = `/pg/v1/status/${encodeURIComponent(merchantId)}/${encodeURIComponent(gatewayOrderId)}`;
    const xVerify = `${crypto.createHash('sha256').update(apiPath + saltKey).digest('hex')}###${saltIndex}`;
    const host = env.phonepe.env === 'live' ? 'https://api.phonepe.com/apis/hermes' : 'https://api-preprod.phonepe.com/apis/pg-sandbox';
    const resp = await fetch(`${host}${apiPath}`, {
      headers: { 'X-VERIFY': xVerify, 'X-MERCHANT-ID': merchantId },
    });
    if (!resp.ok) {
      return {
        verified: false,
        status: 'gateway_error',
        rawResponse: { httpStatus: resp.status },
        error: `PhonePe verification returned HTTP ${resp.status}.`,
      };
    }
    const json = (await resp.json()) as { success?: boolean; code?: string; data?: Record<string, unknown> };
    const isPaid = json.code === 'PAYMENT_SUCCESS';
    const amtCents = Number(json.data?.amount ?? 0);
    const amountMatches = amtCents === expectedAmountCents;
    return {
      verified: isPaid && amountMatches,
      status: isPaid && amountMatches ? 'successful' : String(json.code ?? 'unverified'),
      rawResponse: json as Record<string, unknown>,
      error: !amountMatches ? 'Paid amount mismatch.' : !isPaid ? 'Payment not successful at PhonePe.' : undefined,
    };
  }

  return {
    verified: false,
    status: 'unsupported_gateway',
    rawResponse: {},
    error: `Unsupported automatic verification gateway: ${gateway}`,
  };
}

export async function initiateGatewayRefund(params: {
  gateway: string;
  gatewayPaymentId?: string;
  amountCents: number;
  reason: string;
}): Promise<{ dispatched: boolean; gatewayRefundId: string; status: 'processed' | 'initiated' | 'failed'; rawResponse: Record<string, unknown> }> {
  const { gateway, gatewayPaymentId, amountCents, reason } = params;

  const env = evaluateIntegrationEnv();
  if (gateway === 'razorpay' && gatewayPaymentId && env.razorpay.keyId && env.razorpay.keySecret) {
    try {
      const auth = Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64');
      const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: amountCents, notes: { reason } }),
      });
      const data = (await resp.json()) as Record<string, unknown>;
      if (resp.ok) {
        return { dispatched: true, gatewayRefundId: String(data.id ?? ''), status: 'processed', rawResponse: data };
      }
      return { dispatched: false, gatewayRefundId: '', status: 'failed', rawResponse: data };
    } catch (err) {
      return { dispatched: false, gatewayRefundId: '', status: 'failed', rawResponse: { error: err instanceof Error ? err.message : 'Network error' } };
    }
  }

  return {
    dispatched: false,
    gatewayRefundId: '',
    status: 'initiated',
    rawResponse: {
      mode: 'mock_disabled',
      note: 'Gateway refund API is in mock_disabled mode (missing or dummy placeholder credentials, or manual UPI QR refund). No external refund request was sent.',
    },
  };
}

// ---------- TRANSACTIONAL VERIFIED PAYMENT FINALIZATION ----------

export async function finalizeVerifiedOrderPayment(params: {
  orderId: number;
  baseUrl: string;
  source: 'webhook' | 'gateway_verify' | 'manual_admin';
  actorEmail: string;
  actorRole: string;
  gatewayPaymentId?: string;
  utrReference?: string;
  note?: string;
}): Promise<{ alreadyPaid: boolean; invoiceNumber: string; delivery?: Awaited<ReturnType<typeof deliverPaidOrder>> }> {
  const result = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, params.orderId)).limit(1);
    if (!order) throw new Error('Order not found');
    if (order.paymentStatus === 'successful') {
      return { alreadyPaid: true, invoiceNumber: order.invoiceNumber ?? generateInvoiceNumber(order.id, order.createdAt) };
    }

    if (params.gatewayPaymentId) {
      const dup = await tx
        .select({ id: payments.id, orderId: payments.orderId })
        .from(payments)
        .where(eq(payments.gatewayPaymentId, params.gatewayPaymentId))
        .limit(1);
      if (dup.length > 0 && dup[0].orderId !== order.id) {
        throw new Error('Duplicate gateway payment ID detected on another order.');
      }
    }

    const general = await getSettingValue('general', { invoicePrefix: 'KRN-INV' });
    const invoiceNumber =
      order.invoiceNumber || generateInvoiceNumber(order.id, new Date(order.createdAt), String(general.invoicePrefix || 'KRN-INV'));

    await tx
      .update(orders)
      .set({
        status: 'paid',
        paymentStatus: 'successful',
        invoiceNumber,
        verifiedByAdminEmail: params.source === 'manual_admin' ? params.actorEmail : order.verifiedByAdminEmail,
        verifiedAt: new Date(),
        notes: params.note ? params.note.slice(0, 500) : order.notes,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));

    await tx
      .update(payments)
      .set({
        status: 'successful',
        verifiedByWebhook: params.source === 'webhook',
        verifiedManuallyBy: params.source === 'manual_admin' ? params.actorEmail : '',
        ...(params.gatewayPaymentId ? { gatewayPaymentId: params.gatewayPaymentId } : {}),
        ...(params.utrReference ? { utrReference: params.utrReference.slice(0, 80) } : {}),
        reconciledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(payments.orderId, order.id));

    // Update customer aggregates atomically
    await tx
      .update(customers)
      .set({
        totalOrders: sql`${customers.totalOrders} + 1`,
        totalSpentCents: sql`${customers.totalSpentCents} + ${order.totalCents}`,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, order.customerId));

    // Update eBook sales, revenue & finite digital stock atomically
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    for (const item of items) {
      await tx
        .update(ebooks)
        .set({
          totalSales: sql`${ebooks.totalSales} + ${item.quantity}`,
          revenueCents: sql`${ebooks.revenueCents} + ${item.unitPriceCents * item.quantity}`,
          stockRemaining: sql`CASE WHEN ${ebooks.stockRemaining} IS NOT NULL THEN GREATEST(0, ${ebooks.stockRemaining} - ${item.quantity}) ELSE NULL END`,
          updatedAt: new Date(),
        })
        .where(eq(ebooks.id, item.ebookId));
    }

    // Increment coupon usage counter when order actually converts
    if (order.couponId) {
      await tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.id, order.couponId));
    }

    // Record affiliate commission if referral code matches an active affiliate
    if (order.referralCode) {
      const [aff] = await tx
        .select()
        .from(affiliates)
        .where(eq(affiliates.code, order.referralCode.toUpperCase()))
        .limit(1);
      if (aff && aff.status === 'active') {
        const commCents = computeAffiliateCommissionCents(order.totalCents, aff.commissionPercent);
        await tx
          .insert(referralConversions)
          .values({
            affiliateId: aff.id,
            orderId: order.id,
            orderAmountCents: order.totalCents,
            commissionCents: commCents,
            status: 'approved',
          })
          .onConflictDoNothing();
        await tx
          .update(affiliates)
          .set({
            totalReferrals: sql`${affiliates.totalReferrals} + 1`,
            totalSalesCents: sql`${affiliates.totalSalesCents} + ${order.totalCents}`,
            totalCommissionCents: sql`${affiliates.totalCommissionCents} + ${commCents}`,
            updatedAt: new Date(),
          })
          .where(eq(affiliates.id, aff.id));
      }
    }

    return { alreadyPaid: false, invoiceNumber };
  });

  if (result.alreadyPaid) {
    return result;
  }

  let delivery: Awaited<ReturnType<typeof deliverPaidOrder>> | undefined;
  try {
    delivery = await deliverPaidOrder(params.orderId, params.baseUrl);
  } catch (err) {
    console.error('Auto-delivery failed after payment verification:', err);
  }

  await logAudit({
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: params.source === 'manual_admin' ? 'PAYMENT_MANUALLY_VERIFIED' : 'PAYMENT_VERIFIED_SERVER',
    resourceType: 'order',
    resourceId: String(params.orderId),
    metadata: { source: params.source, invoiceNumber: result.invoiceNumber, gatewayPaymentId: params.gatewayPaymentId },
  });

  return { ...result, delivery };
}

// ---------- SAFE DATABASE BACKUP & RESTORE (EXCLUDES SECRETS / 2FA CIPHERTEXT) ----------

export async function createDatabaseBackupSnapshot(creatorEmail: string) {
  const [
    catRows,
    bookRows,
    custRows,
    couponRows,
    orderRows,
    itemRows,
    usageRows,
    payRows,
    refundRows,
    bannerRows,
    popupRows,
    offerRows,
    reviewRows,
    affRows,
    refConvRows,
    tplEmailRows,
    tplWaRows,
    gwRows,
    qrRows,
    setRows,
    secRows,
    pageRows,
    seoRows,
  ] = await Promise.all([
    db.select().from(categories),
    db.select().from(ebooks),
    db.select().from(customers),
    db.select().from(coupons),
    db.select().from(orders),
    db.select().from(orderItems),
    db.select().from(couponUsage),
    db.select().from(payments),
    db.select().from(refunds),
    db.select().from(banners),
    db.select().from(popups),
    db.select().from(promotionalOffers),
    db.select().from(reviews),
    db.select().from(affiliates),
    db.select().from(referralConversions),
    db.select().from(emailTemplates),
    db.select().from(whatsappTemplates),
    db.select().from(paymentGatewayConfigs),
    db.select().from(upiQrConfigs),
    db.select().from(websiteSettings),
    db.select().from(homepageSections),
    db.select().from(websitePages),
    db.select().from(seoSettings),
  ]);

  const snapshot = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    business: 'KRN TRADER',
    tables: {
      categories: catRows,
      ebooks: bookRows,
      customers: custRows,
      coupons: couponRows,
      orders: orderRows,
      order_items: itemRows,
      coupon_usage: usageRows,
      payments: payRows,
      refunds: refundRows,
      banners: bannerRows,
      popups: popupRows,
      promotional_offers: offerRows,
      reviews: reviewRows,
      affiliates: affRows,
      referral_conversions: refConvRows,
      email_templates: tplEmailRows,
      whatsapp_templates: tplWaRows,
      payment_gateway_configs: gwRows,
      upi_qr_configs: qrRows,
      website_settings: setRows,
      homepage_sections: secRows,
      website_pages: pageRows,
      seo_settings: seoRows,
    },
  };

  const json = JSON.stringify(snapshot, null, 2);
  const buf = Buffer.from(json, 'utf8');
  const checksumSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const filename = `krn_backup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.json`;
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('Invalid backup path.');
  }
  fs.writeFileSync(resolved, buf);

  const tableCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(snapshot.tables)) {
    tableCounts[k] = v.length;
  }

  const [record] = await db
    .insert(databaseBackups)
    .values({
      filename,
      checksumSha256,
      sizeBytes: buf.length,
      tableCounts,
      status: 'completed',
      createdByEmail: creatorEmail,
    })
    .returning();

  return record;
}

export async function recordDownloadLog(params: {
  tokenId?: number | null;
  orderId?: number | null;
  ebookId?: number | null;
  customerId?: number | null;
  fileFormat: string;
  status: 'allowed' | 'denied';
  reason?: string;
  watermarked?: boolean;
  ipAddress?: string;
  userAgent?: string;
}) {
  try {
    await db.insert(downloadLogs).values({
      tokenId: params.tokenId ?? null,
      orderId: params.orderId ?? null,
      ebookId: params.ebookId ?? null,
      customerId: params.customerId ?? null,
      fileFormat: params.fileFormat,
      status: params.status,
      reason: (params.reason ?? '').slice(0, 300),
      watermarked: Boolean(params.watermarked),
      ipAddress: (params.ipAddress ?? '').slice(0, 80),
      userAgent: (params.userAgent ?? '').slice(0, 240),
    });
  } catch (err) {
    console.error('Failed to record download log:', err);
  }
}

export { formatMoney };
