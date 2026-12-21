import { Router, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { and, desc, eq, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminUsers,
  affiliates,
  announcementCampaigns,
  banners,
  categories,
  coupons,
  couponUsage,
  customers,
  databaseBackups,
  downloadLogs,
  downloadTokens,
  ebooks,
  emailTemplates,
  homepageSections,
  loginHistory,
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
import { requirePermission, type AuthRequest } from '../middleware/auth.ts';
import {
  buildCsv,
  buildPeriodSalesBuckets,
  buildTotpUri,
  decryptSecret,
  encryptSecret,
  formatMoney,
  generateBackupCodes,
  generateInvoiceNumber,
  generateTotpSecretBase32,
  hashBackupCode,
  isValidOrderTransition,
  type ReportPeriod,
  verifyTotpCode,
} from '../lib/domain.ts';
import { getSettingValue, logAudit, sendEmailNotification, sendWhatsAppNotification } from './services.ts';
import {
  BACKUPS_DIR,
  buildExcelWorkbookBuffer,
  createDatabaseBackupSnapshot,
  finalizeVerifiedOrderPayment,
  generateInvoicePdfBuffer,
} from './advancedServices.ts';

export const advancedAdminRouter = Router();

function parseId(raw: string): number {
  const id = Number.parseInt(raw, 10);
  if (!Number.isFinite(id) || id <= 0) throw new Error('Invalid numeric ID');
  return id;
}

function sendErr(res: Response, err: unknown, fallback = 'Operation failed', status = 500) {
  console.error(fallback, err);
  const msg =
    err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid input' : err instanceof Error ? err.message : fallback;
  res.status(err instanceof z.ZodError ? 400 : status).json({ error: msg });
}

function requireSuperAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.admin || req.admin.roleKey !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Super Admin role required.' });
    return false;
  }
  return true;
}

function getBaseUrl(req: AuthRequest): string {
  return process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
}

// ---------- 1. ADVANCED DASHBOARD PERIODS & DETAILED REPORTS ----------

advancedAdminRouter.get('/dashboard/periods', requirePermission('dashboard:read'), async (req, res) => {
  try {
    const raw = String(req.query.period ?? 'daily').toLowerCase();
    const period: ReportPeriod = ['daily', 'weekly', 'monthly', 'yearly'].includes(raw) ? (raw as ReportPeriod) : 'daily';
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));
    const buckets = buildPeriodSalesBuckets(allOrders, period);
    res.json({ period, buckets });
  } catch (err) {
    sendErr(res, err, 'Failed to build period analytics');
  }
});

advancedAdminRouter.get('/reports/detailed', requirePermission('reports:read'), async (req, res) => {
  try {
    const rawPeriod = String(req.query.period ?? 'monthly').toLowerCase();
    const period: ReportPeriod = ['daily', 'weekly', 'monthly', 'yearly'].includes(rawPeriod)
      ? (rawPeriod as ReportPeriod)
      : 'monthly';

    const [allOrders, allPayments, allCustomers, allEbooks, allCoupons, allUsage, allDlLogs, allRefunds, allAffs] =
      await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(payments),
        db.select().from(customers).orderBy(desc(customers.createdAt)),
        db.select().from(ebooks).orderBy(desc(ebooks.revenueCents)),
        db.select().from(coupons),
        db.select().from(couponUsage),
        db.select().from(downloadLogs).orderBy(desc(downloadLogs.createdAt)).limit(500),
        db.select().from(refunds),
        db.select().from(affiliates),
      ]);

    const periodBuckets = buildPeriodSalesBuckets(allOrders, period);

    // Customer acquisition series
    const acqMap = new Map<string, number>();
    for (const c of allCustomers) {
      const d = new Date(c.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      acqMap.set(key, (acqMap.get(key) ?? 0) + 1);
    }

    const couponDiscountMap = new Map<number, { count: number; totalDiscountCents: number }>();
    for (const u of allUsage) {
      const curr = couponDiscountMap.get(u.couponId) ?? { count: 0, totalDiscountCents: 0 };
      curr.count += 1;
      curr.totalDiscountCents += u.discountAppliedCents;
      couponDiscountMap.set(u.couponId, curr);
    }

    const gatewayPerformance = ['razorpay', 'cashfree', 'phonepe', 'upi_qr'].map((gw) => {
      const rows = allPayments.filter((p) => p.gateway === gw);
      const succ = rows.filter((p) => p.status === 'successful');
      return {
        gateway: gw,
        totalTransactions: rows.length,
        successfulCount: succ.length,
        failedCount: rows.filter((p) => p.status === 'failed').length,
        pendingCount: rows.filter((p) => p.status === 'pending').length,
        refundedCount: rows.filter((p) => p.status === 'refunded').length,
        successRate: rows.length > 0 ? Number(((succ.length / rows.length) * 100).toFixed(1)) : 0,
        volumeCents: succ.reduce((s, p) => s + p.amountCents, 0),
      };
    });

    res.json({
      period,
      salesTrend: periodBuckets,
      customerAcquisition: Array.from(acqMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, newCustomers]) => ({ month, newCustomers })),
      bestSellingEbooks: allEbooks.slice(0, 10).map(({ pdfStorageKey: _p, epubStorageKey: _e, ...rest }) => rest),
      gatewayPerformance,
      couponUsageReport: allCoupons.map((c) => {
        const stats = couponDiscountMap.get(c.id) ?? { count: 0, totalDiscountCents: 0 };
        return {
          id: c.id,
          code: c.code,
          discountType: c.discountType,
          discountValue: c.discountValue,
          firstTimeOnly: c.firstTimeOnly,
          usedCount: c.usedCount,
          recordedUsages: stats.count,
          totalDiscountCents: stats.totalDiscountCents,
          isActive: c.isActive,
        };
      }),
      downloadStats: {
        totalAttempts: allDlLogs.length,
        allowed: allDlLogs.filter((l) => l.status === 'allowed').length,
        denied: allDlLogs.filter((l) => l.status === 'denied').length,
        watermarked: allDlLogs.filter((l) => l.watermarked).length,
        pdfDownloads: allDlLogs.filter((l) => l.status === 'allowed' && l.fileFormat === 'pdf').length,
        epubDownloads: allDlLogs.filter((l) => l.status === 'allowed' && l.fileFormat === 'epub').length,
      },
      refundSummary: {
        count: allRefunds.length,
        totalRefundedCents: allRefunds.reduce((s, r) => s + r.amountCents, 0),
      },
      affiliateSummary: {
        activePartners: allAffs.filter((a) => a.status === 'active').length,
        totalCommissionCents: allAffs.reduce((s, a) => s + a.totalCommissionCents, 0),
        paidCommissionCents: allAffs.reduce((s, a) => s + a.paidCommissionCents, 0),
      },
    });
  } catch (err) {
    sendErr(res, err, 'Failed to build detailed report');
  }
});

// ---------- 2. EXCEL (.XLSX) & CSV EXPORT ----------

advancedAdminRouter.get('/export-excel/:resource', requirePermission('reports:read'), async (req, res) => {
  try {
    const resource = req.params.resource;
    const sheets: { name: string; headers: string[]; rows: (string | number | boolean | null | undefined)[][] }[] = [];

    if (resource === 'orders' || resource === 'all') {
      const rows = await db.select().from(orders).orderBy(desc(orders.createdAt));
      sheets.push({
        name: 'Orders',
        headers: ['Order Number', 'Invoice', 'Status', 'Payment Method', 'Payment Status', 'Delivery', 'Subtotal', 'Discount', 'Tax', 'Total', 'Currency', 'Referral', 'Date'],
        rows: rows.map((o) => [
          o.orderNumber,
          o.invoiceNumber ?? '',
          o.status,
          o.paymentMethod,
          o.paymentStatus,
          o.deliveryStatus,
          o.subtotalCents / 100,
          o.discountCents / 100,
          o.taxCents / 100,
          o.totalCents / 100,
          o.currency,
          o.referralCode,
          new Date(o.createdAt).toISOString(),
        ]),
      });
    }
    if (resource === 'customers' || resource === 'all') {
      const rows = await db.select().from(customers).orderBy(desc(customers.createdAt));
      sheets.push({
        name: 'Customers',
        headers: ['Name', 'Email', 'Phone', 'Status', 'Orders', 'Total Spent', 'WhatsApp Opt-In', 'Joined'],
        rows: rows.map((c) => [c.name, c.email, c.phone, c.status, c.totalOrders, c.totalSpentCents / 100, c.whatsappOptIn ? 'Yes' : 'No', new Date(c.createdAt).toISOString()]),
      });
    }
    if (resource === 'payments' || resource === 'all') {
      const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
      sheets.push({
        name: 'Payments',
        headers: ['Transaction ID', 'Gateway', 'Gateway Payment ID', 'Method', 'UTR', 'Amount', 'Status', 'Webhook Verified', 'Manual Verified By', 'Date'],
        rows: rows.map((p) => [p.transactionId, p.gateway, p.gatewayPaymentId ?? '', p.method, p.utrReference, p.amountCents / 100, p.status, p.verifiedByWebhook ? 'Yes' : 'No', p.verifiedManuallyBy, new Date(p.createdAt).toISOString()]),
      });
    }
    if (resource === 'ebooks' || resource === 'all') {
      const rows = await db.select().from(ebooks).orderBy(desc(ebooks.revenueCents));
      sheets.push({
        name: 'eBooks',
        headers: ['Title', 'Author', 'ISBN', 'Status', 'Regular Price', 'Discount Price', 'Stock Remaining', 'Sales', 'Revenue'],
        rows: rows.map((e) => [e.title, e.authorName, e.isbn, e.status, e.regularPriceCents / 100, e.discountPriceCents !== null ? e.discountPriceCents / 100 : '', e.stockRemaining ?? 'Unlimited', e.totalSales, e.revenueCents / 100]),
      });
    }
    if (resource === 'downloads' || resource === 'all') {
      const rows = await db.select().from(downloadLogs).orderBy(desc(downloadLogs.createdAt)).limit(1000);
      sheets.push({
        name: 'Downloads',
        headers: ['Order ID', 'eBook ID', 'Customer ID', 'Format', 'Status', 'Reason', 'Watermarked', 'IP', 'Date'],
        rows: rows.map((d) => [d.orderId, d.ebookId, d.customerId, d.fileFormat, d.status, d.reason, d.watermarked ? 'Yes' : 'No', d.ipAddress, new Date(d.createdAt).toISOString()]),
      });
    }
    if (sheets.length === 0) {
      res.status(400).json({ error: 'Unknown export resource. Use orders, customers, payments, ebooks, downloads, or all.' });
      return;
    }

    const buf = await buildExcelWorkbookBuffer(sheets);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="krn-trader-${resource}.xlsx"`);
    res.send(buf);
  } catch (err) {
    sendErr(res, err, 'Excel export failed');
  }
});

// ---------- 3. ADVANCED ORDER MANAGEMENT (SEARCH, INVOICE PDF, MANUAL VERIFY, STATUS) ----------

advancedAdminRouter.get('/orders/search', requirePermission('orders:read'), async (req, res) => {
  try {
    const q = String(req.query.search ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const paymentStatus = String(req.query.paymentStatus ?? '').trim();
    const gateway = String(req.query.gateway ?? '').trim();
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(req.query.pageSize ?? '20'), 10) || 20));

    const conditions = [];
    if (q) conditions.push(or(ilike(orders.orderNumber, `%${q}%`), ilike(orders.invoiceNumber, `%${q}%`)));
    if (status) conditions.push(eq(orders.status, status));
    if (paymentStatus) conditions.push(eq(orders.paymentStatus, paymentStatus));
    if (gateway) conditions.push(eq(orders.paymentMethod, gateway));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(orders)
      .where(whereClause);

    const rows = await db
      .select()
      .from(orders)
      .where(whereClause)
      .orderBy(desc(orders.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    res.json({
      orders: rows,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    sendErr(res, err, 'Failed to search orders');
  }
});

advancedAdminRouter.get('/orders/:id/invoice', requirePermission('orders:read'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const general = await getSettingValue('general', {
      businessName: 'KRN TRADER',
      siteName: 'KRN TRADER',
      supportEmail: 'support@krntrader.store',
      phone: '',
      address: '',
      gstin: '',
      taxLabel: 'GST',
      invoicePrefix: 'KRN-INV',
      invoiceFooter: '',
    });

    const invoiceNumber =
      order.invoiceNumber || generateInvoiceNumber(order.id, new Date(order.createdAt), String(general.invoicePrefix || 'KRN-INV'));

    if (!order.invoiceNumber) {
      await db.update(orders).set({ invoiceNumber }).where(eq(orders.id, order.id));
    }

    const invoiceData = {
      invoiceNumber,
      orderNumber: order.orderNumber,
      orderDate: order.createdAt,
      currency: order.currency,
      businessName: String(general.businessName || general.siteName || 'KRN TRADER'),
      businessEmail: String(general.supportEmail || 'support@krntrader.store'),
      businessPhone: String(general.phone || ''),
      businessAddress: String(general.address || ''),
      gstin: String(general.gstin || ''),
      customerName: customer?.name ?? 'Customer',
      customerEmail: customer?.email ?? '',
      customerPhone: customer?.phone ?? '',
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      items: items.map((i) => ({ title: i.titleSnapshot, quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      taxCents: order.taxCents,
      totalCents: order.totalCents,
      taxLabel: String(general.taxLabel || 'GST'),
      footerNote: String(general.invoiceFooter || ''),
    };

    if (String(req.query.format ?? '').toLowerCase() === 'pdf') {
      const pdf = await generateInvoicePdfBuffer({ ...invoiceData, orderDate: new Date(order.createdAt) });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${invoiceNumber}.pdf"`);
      res.send(pdf);
      return;
    }

    res.json({ invoice: invoiceData });
  } catch (err) {
    sendErr(res, err, 'Failed to generate invoice');
  }
});

advancedAdminRouter.post('/orders/:id/verify-payment', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({
      utrReference: z.string().max(80).optional(),
      gatewayPaymentId: z.string().max(120).optional(),
      note: z.string().max(400).optional(),
    }).parse(req.body ?? {});

    const finalized = await finalizeVerifiedOrderPayment({
      orderId: id,
      baseUrl: getBaseUrl(req),
      source: 'manual_admin',
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      utrReference: data.utrReference,
      gatewayPaymentId: data.gatewayPaymentId,
      note: data.note ?? `Manually verified by ${req.admin!.email}`,
    });

    res.json({ verified: true, ...finalized });
  } catch (err) {
    sendErr(res, err, 'Manual payment verification failed', 400);
  }
});

advancedAdminRouter.put('/orders/:id/status', requirePermission('orders:read'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const { status, notes } = z.object({
      status: z.enum(['pending', 'processing', 'paid', 'delivered', 'failed', 'cancelled', 'refunded']),
      notes: z.string().max(500).optional(),
    }).parse(req.body);

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if ((status === 'paid' || status === 'delivered') && order.paymentStatus !== 'successful') {
      res.status(400).json({ error: 'Use verify-payment or gateway webhook before marking an order paid/delivered.' });
      return;
    }
    if (!isValidOrderTransition(order.status, status)) {
      res.status(400).json({ error: `Invalid order transition from "${order.status}" to "${status}".` });
      return;
    }

    const [updated] = await db
      .update(orders)
      .set({ status, ...(notes !== undefined ? { notes } : {}), updatedAt: new Date() })
      .where(eq(orders.id, id))
      .returning();

    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'ORDER_STATUS_UPDATED',
      resourceType: 'order',
      resourceId: String(id),
      metadata: { from: order.status, to: status },
    });

    res.json({ order: updated });
  } catch (err) {
    sendErr(res, err, 'Failed to update order status');
  }
});

// ---------- 4. CUSTOMER BLOCK / UNBLOCK & DOWNLOAD HISTORY ----------

advancedAdminRouter.put('/customers/:id/block', requirePermission('customers:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const { reason } = z.object({ reason: z.string().max(300).optional().default('Blocked by administrator') }).parse(req.body ?? {});
    const [updated] = await db
      .update(customers)
      .set({ status: 'blocked', blockReason: reason, blockedAt: new Date(), updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'CUSTOMER_BLOCKED',
      resourceType: 'customer',
      resourceId: String(id),
      metadata: { reason },
    });
    res.json({ customer: updated });
  } catch (err) {
    sendErr(res, err, 'Failed to block customer');
  }
});

advancedAdminRouter.put('/customers/:id/unblock', requirePermission('customers:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const [updated] = await db
      .update(customers)
      .set({ status: 'active', blockReason: '', blockedAt: null, updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'CUSTOMER_UNBLOCKED',
      resourceType: 'customer',
      resourceId: String(id),
    });
    res.json({ customer: updated });
  } catch (err) {
    sendErr(res, err, 'Failed to unblock customer');
  }
});

advancedAdminRouter.get('/customers/:id/downloads', requirePermission('customers:read'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const logs = await db
      .select()
      .from(downloadLogs)
      .where(eq(downloadLogs.customerId, id))
      .orderBy(desc(downloadLogs.createdAt))
      .limit(200);
    res.json({ downloads: logs });
  } catch (err) {
    sendErr(res, err, 'Failed to load customer downloads');
  }
});

// ---------- 5. PAYMENTS RECONCILIATION, GATEWAY REPORT & REFUNDS ----------

advancedAdminRouter.get('/refunds', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(refunds).orderBy(desc(refunds.createdAt)).limit(200);
    res.json({ refunds: rows });
  } catch (err) {
    sendErr(res, err, 'Failed to load refunds');
  }
});

advancedAdminRouter.get('/payments/reconciliation', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
    res.json({
      summary: {
        totalCount: rows.length,
        reconciledCount: rows.filter((p) => p.reconciledAt !== null).length,
        unreconciledCount: rows.filter((p) => p.status === 'successful' && p.reconciledAt === null).length,
        failedCount: rows.filter((p) => p.status === 'failed').length,
        pendingCount: rows.filter((p) => p.status === 'pending').length,
        duplicateCount: rows.filter((p) => p.isDuplicate).length,
        settledCents: rows.filter((p) => p.status === 'successful').reduce((s, p) => s + p.amountCents, 0),
      },
      unreconciled: rows.filter((p) => p.status === 'successful' && p.reconciledAt === null),
      failed: rows.filter((p) => p.status === 'failed'),
      duplicates: rows.filter((p) => p.isDuplicate),
    });
  } catch (err) {
    sendErr(res, err, 'Failed to load reconciliation report');
  }
});

advancedAdminRouter.get('/payments/gateway-report', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(payments);
    const report = ['razorpay', 'cashfree', 'phonepe', 'upi_qr'].map((gw) => {
      const list = rows.filter((p) => p.gateway === gw);
      const ok = list.filter((p) => p.status === 'successful');
      return {
        gateway: gw,
        total: list.length,
        successful: ok.length,
        pending: list.filter((p) => p.status === 'pending').length,
        failed: list.filter((p) => p.status === 'failed').length,
        refunded: list.filter((p) => p.status === 'refunded').length,
        volumeCents: ok.reduce((s, p) => s + p.amountCents, 0),
        successRate: list.length > 0 ? Number(((ok.length / list.length) * 100).toFixed(1)) : 0,
      };
    });
    res.json({ gateways: report });
  } catch (err) {
    sendErr(res, err, 'Failed to generate gateway report');
  }
});

// ---------- 6. DIGITAL DOWNLOAD LOGS & TOKEN EXTENSION ----------

advancedAdminRouter.get('/downloads/logs', requirePermission('delivery:read'), async (req, res) => {
  try {
    const status = String(req.query.status ?? '').trim();
    const limit = Math.min(500, Math.max(1, Number.parseInt(String(req.query.limit ?? '100'), 10) || 100));
    const logs = status
      ? await db.select().from(downloadLogs).where(eq(downloadLogs.status, status)).orderBy(desc(downloadLogs.createdAt)).limit(limit)
      : await db.select().from(downloadLogs).orderBy(desc(downloadLogs.createdAt)).limit(limit);
    res.json({ logs });
  } catch (err) {
    sendErr(res, err, 'Failed to fetch download logs');
  }
});

advancedAdminRouter.post('/downloads/tokens/:id/extend', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({
      extraHours: z.number().int().min(1).max(2160).optional().default(72),
      extraDownloads: z.number().int().min(0).max(50).optional().default(2),
    }).parse(req.body ?? {});

    const [tok] = await db.select().from(downloadTokens).where(eq(downloadTokens.id, id)).limit(1);
    if (!tok) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    const baseTime = Math.max(Date.now(), new Date(tok.expiresAt).getTime());
    const [updated] = await db
      .update(downloadTokens)
      .set({
        expiresAt: new Date(baseTime + data.extraHours * 3600_000),
        maxDownloads: tok.maxDownloads + data.extraDownloads,
        revokedAt: null,
      })
      .where(eq(downloadTokens.id, id))
      .returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'DOWNLOAD_TOKEN_EXTENDED',
      resourceType: 'download_token',
      resourceId: String(id),
      metadata: data,
    });
    const { tokenHash: _h, ...safe } = updated;
    res.json({ token: safe });
  } catch (err) {
    sendErr(res, err, 'Failed to extend token');
  }
});

// ---------- 7. COUPON USAGE REPORT ----------

advancedAdminRouter.get('/coupons/report', requirePermission('promotions:write'), async (_req, res) => {
  try {
    const [allCoupons, usageRows] = await Promise.all([
      db.select().from(coupons).orderBy(desc(coupons.usedCount)),
      db.select().from(couponUsage),
    ]);
    const map = new Map<number, { count: number; totalDiscountCents: number }>();
    for (const u of usageRows) {
      const c = map.get(u.couponId) ?? { count: 0, totalDiscountCents: 0 };
      c.count += 1;
      c.totalDiscountCents += u.discountAppliedCents;
      map.set(u.couponId, c);
    }
    res.json({
      coupons: allCoupons.map((c) => ({
        id: c.id,
        code: c.code,
        discountType: c.discountType,
        discountValue: c.discountValue,
        firstTimeOnly: c.firstTimeOnly,
        usageLimit: c.usageLimit,
        usedCount: c.usedCount,
        totalDiscountCents: map.get(c.id)?.totalDiscountCents ?? 0,
        isActive: c.isActive,
      })),
    });
  } catch (err) {
    sendErr(res, err, 'Failed to build coupon report');
  }
});

// ---------- 8. MARKETING: OFFERS, ABANDONED CHECKOUTS, ANNOUNCEMENTS, AFFILIATES ----------

const offerSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(1000).optional().default(''),
  badgeText: z.string().max(60).optional().default('LIMITED OFFER'),
  discountType: z.enum(['percentage', 'fixed']).optional().default('percentage'),
  discountValue: z.number().int().min(0).optional().default(0),
  couponCode: z.string().max(40).optional().default(''),
  ebookId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

advancedAdminRouter.get('/marketing/offers', requirePermission('promotions:write'), async (_req, res) => {
  try {
    res.json({ offers: await db.select().from(promotionalOffers).orderBy(desc(promotionalOffers.createdAt)) });
  } catch (err) {
    sendErr(res, err, 'Failed to load promotional offers');
  }
});

advancedAdminRouter.post('/marketing/offers', requirePermission('promotions:write'), async (req, res) => {
  try {
    const { startsAt, expiresAt, ...rest } = offerSchema.parse(req.body);
    const [created] = await db
      .insert(promotionalOffers)
      .values({
        ...rest,
        startsAt: startsAt ? new Date(startsAt) : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      })
      .returning();
    res.status(201).json({ offer: created });
  } catch (err) {
    sendErr(res, err, 'Failed to create promotional offer');
  }
});

advancedAdminRouter.put('/marketing/offers/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { startsAt, expiresAt, ...rest } = offerSchema.partial().parse(req.body);
    const [updated] = await db
      .update(promotionalOffers)
      .set({
        ...rest,
        ...(startsAt !== undefined ? { startsAt: startsAt ? new Date(startsAt) : null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(promotionalOffers.id, id))
      .returning();
    res.json({ offer: updated });
  } catch (err) {
    sendErr(res, err, 'Failed to update promotional offer');
  }
});

advancedAdminRouter.delete('/marketing/offers/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(promotionalOffers).where(eq(promotionalOffers.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendErr(res, err, 'Failed to delete promotional offer');
  }
});

advancedAdminRouter.get('/marketing/abandoned', requirePermission('promotions:write'), async (req, res) => {
  try {
    const minAgeHours = Math.max(0, Number.parseInt(String(req.query.minAgeHours ?? '1'), 10) || 1);
    const cutoff = new Date(Date.now() - minAgeHours * 3600_000);
    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(orders.paymentStatus, 'pending'), lte(orders.createdAt, cutoff)))
      .orderBy(desc(orders.createdAt));
    const custRows = await db.select().from(customers);
    const custMap = new Map(custRows.map((c) => [c.id, c]));
    res.json({
      abandonedOrders: rows.map((o) => ({
        ...o,
        customerName: custMap.get(o.customerId)?.name ?? '',
        customerEmail: custMap.get(o.customerId)?.email ?? '',
        customerPhone: custMap.get(o.customerId)?.phone ?? '',
      })),
    });
  } catch (err) {
    sendErr(res, err, 'Failed to load abandoned checkouts');
  }
});

advancedAdminRouter.post('/marketing/abandoned/:orderId/remind', requirePermission('promotions:write'), async (req: AuthRequest, res) => {
  try {
    const orderId = parseId(req.params.orderId);
    const channel = String(req.body?.channel ?? 'email');
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order || order.paymentStatus !== 'pending') {
      res.status(400).json({ error: 'Only pending checkout orders can receive abandoned checkout reminders.' });
      return;
    }
    const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const text = `Hi ${customer.name}, your KRN TRADER order ${order.orderNumber} (${formatMoney(order.totalCents, order.currency)}) is still waiting for completion.`;
    const results: Record<string, unknown> = {};

    if (channel === 'email' || channel === 'both') {
      results.email = await sendEmailNotification({
        to: customer.email,
        subject: `Complete your KRN TRADER order ${order.orderNumber}`,
        body: text,
        templateKey: 'abandoned_checkout',
        orderId: order.id,
      });
    }
    if ((channel === 'whatsapp' || channel === 'both') && customer.phone) {
      results.whatsapp = await sendWhatsAppNotification({
        toPhone: customer.phone,
        messageType: 'abandoned_checkout',
        content: text,
        orderId: order.id,
        optInConfirmed: customer.whatsappOptIn,
      });
    }

    await db.update(orders).set({ abandonedReminderSentAt: new Date(), updatedAt: new Date() }).where(eq(orders.id, order.id));
    await db.insert(announcementCampaigns).values({
      campaignType: 'abandoned_checkout',
      subject: `Abandoned checkout reminder: ${order.orderNumber}`,
      message: text,
      channel,
      recipientsTargeted: 1,
      sentCount: (results.email as { sent?: boolean })?.sent || (results.whatsapp as { sent?: boolean })?.sent ? 1 : 0,
      failedCount: (results.email as { sent?: boolean })?.sent || (results.whatsapp as { sent?: boolean })?.sent ? 0 : 1,
      createdByEmail: req.admin!.email,
    });
    res.json({ reminded: true, results });
  } catch (err) {
    sendErr(res, err, 'Failed to send abandoned checkout reminder');
  }
});

advancedAdminRouter.get('/marketing/campaigns', requirePermission('promotions:write'), async (_req, res) => {
  try {
    res.json({ campaigns: await db.select().from(announcementCampaigns).orderBy(desc(announcementCampaigns.createdAt)).limit(50) });
  } catch (err) {
    sendErr(res, err, 'Failed to load marketing campaigns');
  }
});

advancedAdminRouter.post('/marketing/announcements/send', requirePermission('promotions:write'), async (req: AuthRequest, res) => {
  try {
    const data = z.object({
      subject: z.string().min(3).max(200),
      message: z.string().min(5).max(3000),
      channel: z.enum(['email', 'whatsapp', 'both']).default('email'),
      ebookId: z.number().int().positive().nullable().optional(),
      campaignType: z.enum(['new_product', 'promo']).default('new_product'),
    }).parse(req.body);

    const activeCustomers = await db.select().from(customers).where(eq(customers.status, 'active'));
    let sentCount = 0;
    let failedCount = 0;

    for (const c of activeCustomers.slice(0, 100)) {
      let ok = false;
      if (data.channel === 'email' || data.channel === 'both') {
        const resMail = await sendEmailNotification({
          to: c.email,
          subject: data.subject,
          body: data.message,
          templateKey: data.campaignType,
        });
        if (resMail.sent) ok = true;
      }
      if ((data.channel === 'whatsapp' || data.channel === 'both') && c.phone && c.whatsappOptIn) {
        const resWa = await sendWhatsAppNotification({
          toPhone: c.phone,
          messageType: data.campaignType,
          content: data.message,
          optInConfirmed: true,
        });
        if (resWa.sent) ok = true;
      }
      if (ok) sentCount += 1;
      else failedCount += 1;
    }

    const [campaign] = await db
      .insert(announcementCampaigns)
      .values({
        campaignType: data.campaignType,
        subject: data.subject,
        message: data.message,
        channel: data.channel,
        ebookId: data.ebookId ?? null,
        recipientsTargeted: Math.min(100, activeCustomers.length),
        sentCount,
        failedCount,
        createdByEmail: req.admin!.email,
      })
      .returning();

    res.status(201).json({ campaign });
  } catch (err) {
    sendErr(res, err, 'Failed to broadcast announcement');
  }
});

// Affiliates / Referrals
const affiliateSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().max(40).optional().default(''),
  code: z.string().min(3).max(30),
  commissionPercent: z.number().min(0).max(80).default(10),
  upiOrBankDetails: z.string().max(300).optional().default(''),
  status: z.enum(['active', 'paused', 'blocked']).optional().default('active'),
});

advancedAdminRouter.get('/affiliates', requirePermission('promotions:write'), async (_req, res) => {
  try {
    res.json({ affiliates: await db.select().from(affiliates).orderBy(desc(affiliates.totalCommissionCents)) });
  } catch (err) {
    sendErr(res, err, 'Failed to load affiliates');
  }
});

advancedAdminRouter.post('/affiliates', requirePermission('promotions:write'), async (req, res) => {
  try {
    const data = affiliateSchema.parse(req.body);
    const [created] = await db
      .insert(affiliates)
      .values({
        ...data,
        email: data.email.toLowerCase(),
        code: data.code.trim().toUpperCase(),
        commissionPercent: String(data.commissionPercent),
      })
      .returning();
    res.status(201).json({ affiliate: created });
  } catch (err) {
    sendErr(res, err, 'Failed to create affiliate');
  }
});

advancedAdminRouter.put('/affiliates/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { commissionPercent, code, ...rest } = affiliateSchema.partial().parse(req.body);
    const [updated] = await db
      .update(affiliates)
      .set({
        ...rest,
        ...(code ? { code: code.trim().toUpperCase() } : {}),
        ...(commissionPercent !== undefined ? { commissionPercent: String(commissionPercent) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(affiliates.id, id))
      .returning();
    res.json({ affiliate: updated });
  } catch (err) {
    sendErr(res, err, 'Failed to update affiliate');
  }
});

advancedAdminRouter.delete('/affiliates/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(affiliates).where(eq(affiliates.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendErr(res, err, 'Failed to delete affiliate');
  }
});

advancedAdminRouter.get('/affiliates/:id/conversions', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const rows = await db
      .select()
      .from(referralConversions)
      .where(eq(referralConversions.affiliateId, id))
      .orderBy(desc(referralConversions.createdAt));
    res.json({ conversions: rows });
  } catch (err) {
    sendErr(res, err, 'Failed to load affiliate conversions');
  }
});

advancedAdminRouter.post('/affiliates/:id/payout', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const result = await db.transaction(async (tx) => {
      const [aff] = await tx.select().from(affiliates).where(eq(affiliates.id, id)).limit(1);
      if (!aff) throw new Error('Affiliate not found.');
      const pending = await tx
        .select()
        .from(referralConversions)
        .where(and(eq(referralConversions.affiliateId, id), eq(referralConversions.status, 'approved')));
      const payoutCents = pending.reduce((s, r) => s + r.commissionCents, 0);
      if (payoutCents <= 0) return { paid: false, payoutCents: 0 };
      await tx
        .update(referralConversions)
        .set({ status: 'paid', paidAt: new Date() })
        .where(and(eq(referralConversions.affiliateId, id), eq(referralConversions.status, 'approved')));
      await tx
        .update(affiliates)
        .set({ paidCommissionCents: sql`${affiliates.paidCommissionCents} + ${payoutCents}`, updatedAt: new Date() })
        .where(eq(affiliates.id, id));
      return { paid: true, payoutCents, conversionsSettled: pending.length };
    });
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'AFFILIATE_PAYOUT_RECORDED',
      resourceType: 'affiliate',
      resourceId: String(id),
      metadata: result,
    });
    res.json(result);
  } catch (err) {
    sendErr(res, err, 'Failed to record affiliate payout');
  }
});

// ---------- 9. SECURITY: REAL TOTP 2FA, LOGIN HISTORY, SUSPICIOUS ALERTS & BACKUPS ----------

advancedAdminRouter.post('/security/2fa/setup', async (req: AuthRequest, res) => {
  try {
    const secret = generateTotpSecretBase32();
    const backupCodes = generateBackupCodes(8);
    const encrypted = encryptSecret(secret);
    const hashedCodes = backupCodes.map(hashBackupCode);

    await db
      .update(adminUsers)
      .set({
        twoFactorSecretEnc: encrypted,
        twoFactorBackupCodes: hashedCodes,
        twoFactorEnabled: false,
        updatedAt: new Date(),
      })
      .where(eq(adminUsers.id, req.admin!.id));

    res.json({
      secret,
      otpauthUri: buildTotpUri({ secret, email: req.admin!.email, issuer: 'KRN TRADER' }),
      backupCodes,
    });
  } catch (err) {
    sendErr(res, err, 'Failed to initialize 2FA');
  }
});

advancedAdminRouter.post('/security/2fa/verify', async (req: AuthRequest, res) => {
  try {
    const { code } = z.object({ code: z.string().min(6).max(12) }).parse(req.body);
    const [user] = await db.select().from(adminUsers).where(eq(adminUsers.id, req.admin!.id)).limit(1);
    if (!user || !user.twoFactorSecretEnc) {
      res.status(400).json({ error: 'Run 2FA setup first.' });
      return;
    }
    const secret = decryptSecret(user.twoFactorSecretEnc);
    if (!verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Invalid authenticator code.' });
      return;
    }
    await db.update(adminUsers).set({ twoFactorEnabled: true, updatedAt: new Date() }).where(eq(adminUsers.id, user.id));
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'TWO_FACTOR_ENABLED',
      resourceType: 'admin_user',
      resourceId: String(user.id),
    });
    res.json({ enabled: true });
  } catch (err) {
    sendErr(res, err, 'Failed to verify 2FA code');
  }
});

advancedAdminRouter.post('/security/2fa/validate', async (req: AuthRequest, res) => {
  try {
    const { code } = z.object({ code: z.string().min(6).max(16) }).parse(req.body);
    const [user] = await db.select().from(adminUsers).where(eq(adminUsers.id, req.admin!.id)).limit(1);
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecretEnc) {
      res.json({ valid: true, required: false });
      return;
    }
    const secret = decryptSecret(user.twoFactorSecretEnc);
    if (verifyTotpCode(secret, code)) {
      res.json({ valid: true, method: 'totp' });
      return;
    }
    const codeHash = hashBackupCode(code);
    const idx = (user.twoFactorBackupCodes ?? []).indexOf(codeHash);
    if (idx !== -1) {
      const remaining = [...user.twoFactorBackupCodes];
      remaining.splice(idx, 1);
      await db.update(adminUsers).set({ twoFactorBackupCodes: remaining }).where(eq(adminUsers.id, user.id));
      res.json({ valid: true, method: 'backup_code', backupCodesRemaining: remaining.length });
      return;
    }
    res.status(400).json({ valid: false, error: 'Invalid 2FA or backup code.' });
  } catch (err) {
    sendErr(res, err, 'Failed to validate 2FA code');
  }
});

advancedAdminRouter.post('/security/2fa/disable', async (req: AuthRequest, res) => {
  try {
    const { code } = z.object({ code: z.string().min(6).max(16) }).parse(req.body);
    const [user] = await db.select().from(adminUsers).where(eq(adminUsers.id, req.admin!.id)).limit(1);
    if (!user || !user.twoFactorSecretEnc) {
      res.status(400).json({ error: '2FA is not configured.' });
      return;
    }
    const secret = decryptSecret(user.twoFactorSecretEnc);
    const totpOk = verifyTotpCode(secret, code);
    const backupOk = (user.twoFactorBackupCodes ?? []).includes(hashBackupCode(code));
    if (!totpOk && !backupOk) {
      res.status(400).json({ error: 'Invalid verification code.' });
      return;
    }
    await db
      .update(adminUsers)
      .set({ twoFactorEnabled: false, twoFactorSecretEnc: '', twoFactorBackupCodes: [], updatedAt: new Date() })
      .where(eq(adminUsers.id, user.id));
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'TWO_FACTOR_DISABLED',
      resourceType: 'admin_user',
      resourceId: String(user.id),
    });
    res.json({ enabled: false });
  } catch (err) {
    sendErr(res, err, 'Failed to disable 2FA');
  }
});

advancedAdminRouter.get('/security/login-history', requirePermission('security:write'), async (_req, res) => {
  try {
    const rows = await db.select().from(loginHistory).orderBy(desc(loginHistory.createdAt)).limit(200);
    res.json({ history: rows });
  } catch (err) {
    sendErr(res, err, 'Failed to load login history');
  }
});

advancedAdminRouter.get('/security/suspicious', requirePermission('security:write'), async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(loginHistory)
      .where(eq(loginHistory.isSuspicious, true))
      .orderBy(desc(loginHistory.createdAt))
      .limit(100);
    res.json({ alerts: rows });
  } catch (err) {
    sendErr(res, err, 'Failed to load suspicious login alerts');
  }
});

// Database Backup & Restore (Super Admin only)
advancedAdminRouter.get('/security/backups', requirePermission('security:write'), async (req: AuthRequest, res) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    res.json({ backups: await db.select().from(databaseBackups).orderBy(desc(databaseBackups.createdAt)) });
  } catch (err) {
    sendErr(res, err, 'Failed to list database backups');
  }
});

advancedAdminRouter.post('/security/backups', requirePermission('security:write'), async (req: AuthRequest, res) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const backup = await createDatabaseBackupSnapshot(req.admin!.email);
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'DATABASE_BACKUP_CREATED',
      resourceType: 'backup',
      resourceId: String(backup.id),
      metadata: { filename: backup.filename, sizeBytes: backup.sizeBytes },
    });
    res.status(201).json({ backup });
  } catch (err) {
    sendErr(res, err, 'Failed to create database backup');
  }
});

advancedAdminRouter.get('/security/backups/:id/download', requirePermission('security:write'), async (req: AuthRequest, res) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const id = parseId(req.params.id);
    const [backup] = await db.select().from(databaseBackups).where(eq(databaseBackups.id, id)).limit(1);
    if (!backup) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    const resolved = path.resolve(BACKUPS_DIR, path.basename(backup.filename));
    if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Backup file missing from storage.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${backup.filename}"`);
    res.sendFile(resolved);
  } catch (err) {
    sendErr(res, err, 'Failed to download backup');
  }
});

advancedAdminRouter.post('/security/backups/:id/restore', requirePermission('security:write'), async (req: AuthRequest, res) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const id = parseId(req.params.id);
    const { confirmRestore } = z.object({ confirmRestore: z.literal(true) }).parse(req.body);
    if (!confirmRestore) {
      res.status(400).json({ error: 'Explicit confirmRestore: true is required.' });
      return;
    }
    const [backup] = await db.select().from(databaseBackups).where(eq(databaseBackups.id, id)).limit(1);
    if (!backup) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    const resolved = path.resolve(BACKUPS_DIR, path.basename(backup.filename));
    if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Backup file missing from storage.' });
      return;
    }
    const raw = fs.readFileSync(resolved);
    const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
    if (actualHash !== backup.checksumSha256) {
      res.status(400).json({ error: 'Backup integrity check failed (SHA-256 mismatch).' });
      return;
    }

    const parsed = JSON.parse(raw.toString('utf8')) as { tables: Record<string, Record<string, unknown>[]> };
    const restoredCounts: Record<string, number> = {};

    // Restore safe configuration/CMS records via parameterized upsert (never wipes customer/order history)
    await db.transaction(async (tx) => {
      if (Array.isArray(parsed.tables.website_settings)) {
        for (const row of parsed.tables.website_settings) {
          await tx
            .insert(websiteSettings)
            .values({
              key: String(row.key),
              groupName: String(row.groupName ?? 'general'),
              value: (row.value as Record<string, unknown>) ?? {},
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: websiteSettings.key,
              set: { value: (row.value as Record<string, unknown>) ?? {}, updatedAt: new Date() },
            });
        }
        restoredCounts.website_settings = parsed.tables.website_settings.length;
      }
      if (Array.isArray(parsed.tables.email_templates)) {
        for (const row of parsed.tables.email_templates) {
          await tx
            .insert(emailTemplates)
            .values({
              key: String(row.key),
              name: String(row.name),
              subject: String(row.subject),
              body: String(row.body),
              isActive: Boolean(row.isActive ?? true),
            })
            .onConflictDoUpdate({
              target: emailTemplates.key,
              set: { subject: String(row.subject), body: String(row.body), updatedAt: new Date() },
            });
        }
        restoredCounts.email_templates = parsed.tables.email_templates.length;
      }
      if (Array.isArray(parsed.tables.whatsapp_templates)) {
        for (const row of parsed.tables.whatsapp_templates) {
          await tx
            .insert(whatsappTemplates)
            .values({
              key: String(row.key),
              name: String(row.name),
              language: String(row.language ?? 'en_US'),
              body: String(row.body),
            })
            .onConflictDoUpdate({
              target: whatsappTemplates.key,
              set: { body: String(row.body), updatedAt: new Date() },
            });
        }
        restoredCounts.whatsapp_templates = parsed.tables.whatsapp_templates.length;
      }
      if (Array.isArray(parsed.tables.seo_settings)) {
        for (const row of parsed.tables.seo_settings) {
          await tx
            .insert(seoSettings)
            .values({
              targetType: String(row.targetType ?? 'global'),
              targetKey: String(row.targetKey),
              metaTitle: String(row.metaTitle ?? ''),
              metaDescription: String(row.metaDescription ?? ''),
              keywords: String(row.keywords ?? ''),
              robotsTxt: String(row.robotsTxt ?? ''),
            })
            .onConflictDoUpdate({
              target: seoSettings.targetKey,
              set: {
                metaTitle: String(row.metaTitle ?? ''),
                metaDescription: String(row.metaDescription ?? ''),
                robotsTxt: String(row.robotsTxt ?? ''),
                updatedAt: new Date(),
              },
            });
        }
        restoredCounts.seo_settings = parsed.tables.seo_settings.length;
      }
      await tx.update(databaseBackups).set({ status: 'restored' }).where(eq(databaseBackups.id, id));
    });

    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'DATABASE_BACKUP_RESTORED',
      resourceType: 'backup',
      resourceId: String(id),
      metadata: restoredCounts,
    });

    res.json({ restored: true, restoredCounts, note: 'Settings, templates, and SEO restored safely without deleting live customer/order/payment records.' });
  } catch (err) {
    sendErr(res, err, 'Failed to restore database backup');
  }
});

// ---------- 10. BUSINESS SETTINGS (KRN TRADER) ----------

advancedAdminRouter.get('/settings/business', requirePermission('dashboard:read'), async (_req, res) => {
  try {
    const general = await getSettingValue<Record<string, unknown>>('general', {});
    const branding = await getSettingValue<Record<string, unknown>>('branding', {});
    const legalPages = await db
      .select({ id: websitePages.id, slug: websitePages.slug, title: websitePages.title, status: websitePages.status })
      .from(websitePages);
    res.json({
      businessName: String(general['businessName'] || 'KRN TRADER'),
      general,
      branding,
      legalPages,
      currency: String(general['currency'] || 'INR'),
      taxPercent: Number(general['taxPercent'] ?? 18),
      invoicePrefix: String(general['invoicePrefix'] || 'KRN-INV'),
    });
  } catch (err) {
    sendErr(res, err, 'Failed to load business settings');
  }
});

advancedAdminRouter.put('/settings/business', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      siteName: z.string().min(2).max(120).optional(),
      businessName: z.string().min(2).max(160).optional(),
      supportEmail: z.string().email().optional(),
      phone: z.string().max(40).optional(),
      address: z.string().max(400).optional(),
      gstin: z.string().max(30).optional(),
      taxLabel: z.string().max(40).optional(),
      taxPercent: z.number().min(0).max(50).optional(),
      currency: z.string().max(10).optional(),
      invoicePrefix: z.string().max(24).optional(),
      invoiceFooter: z.string().max(400).optional(),
      socialLinks: z.record(z.string(), z.string()).optional(),
    });
    const parsed = schema.parse(req.body);
    const existing = await getSettingValue('general', {});
    const merged = { ...existing, ...parsed };

    const [updated] = await db
      .insert(websiteSettings)
      .values({ key: 'general', groupName: 'general', value: merged, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: websiteSettings.key,
        set: { value: merged, updatedAt: new Date() },
      })
      .returning();

    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'BUSINESS_SETTINGS_UPDATED',
      resourceType: 'settings',
      resourceId: 'general',
      metadata: { updatedKeys: Object.keys(parsed) },
    });

    res.json({ settings: updated.value });
  } catch (err) {
    sendErr(res, err, 'Failed to update business settings');
  }
});
