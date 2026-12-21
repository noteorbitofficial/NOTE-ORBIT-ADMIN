import { Router, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, asc, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminPermissions,
  adminRoles,
  adminUsers,
  auditLogs,
  banners,
  categories,
  coupons,
  couponUsage,
  customers,
  deliveries,
  downloadTokens,
  ebooks,
  emailLogs,
  emailTemplates,
  homepageSections,
  mediaLibrary,
  orderItems,
  orders,
  paymentGatewayConfigs,
  payments,
  paymentWebhookEvents,
  popups,
  refunds,
  reviews,
  revisionHistory,
  seoSettings,
  upiQrConfigs,
  websitePages,
  websiteSettings,
  whatsappLogs,
  whatsappTemplates,
} from '../db/schema.ts';
import { requireAdmin, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import {
  buildCsv,
  computeDashboardKpis,
  formatMoney,
  generateDownloadTokenPair,
  isSafeHttpUrl,
  isValidEpubMagicBytes,
  isValidPdfMagicBytes,
  slugify,
} from '../lib/domain.ts';
import {
  deliverPaidOrder,
  getChannelConfigurationStatus,
  logAudit,
  logRevision,
  sendEmailNotification,
  sendWhatsAppNotification,
} from './services.ts';
import { buildExcelWorkbookBuffer, initiateGatewayRefund } from './advancedServices.ts';
import { advancedAdminRouter } from './advancedAdminRoutes.ts';

const PUBLIC_UPLOADS_DIR = path.resolve(process.cwd(), 'storage', 'public_media');
const PRIVATE_PDFS_DIR = path.resolve(process.cwd(), 'storage', 'private_pdfs');
fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_PDFS_DIR, { recursive: true });

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);
const ALLOWED_DOC_MIME = new Set(['application/pdf', 'application/epub+zip']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const router = Router();
router.use(requireAdmin);
router.use(advancedAdminRouter);

function sendError(res: Response, err: unknown, fallback = 'Operation failed', status = 500) {
  console.error(fallback, err);
  const msg = err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid input' : err instanceof Error ? err.message : fallback;
  res.status(err instanceof z.ZodError ? 400 : status).json({ error: msg });
}

function parseId(raw: string): number {
  const id = Number.parseInt(raw, 10);
  if (!Number.isFinite(id) || id <= 0) throw new Error('Invalid numeric ID');
  return id;
}

function getBaseUrl(req: AuthRequest): string {
  return process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
}

// ---------- ME & PROFILE ----------

router.get('/me', (req: AuthRequest, res) => {
  res.json({
    admin: req.admin,
    channelStatus: getChannelConfigurationStatus(),
  });
});

router.put('/profile', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(120),
      phone: z.string().max(40).optional().default(''),
      avatarUrl: z.string().max(500).optional().default(''),
      twoFactorEnabled: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);
    if (parsed.avatarUrl && !isSafeHttpUrl(parsed.avatarUrl)) {
      res.status(400).json({ error: 'Invalid avatar URL.' });
      return;
    }
    const [updated] = await db
      .update(adminUsers)
      .set({
        name: parsed.name,
        phone: parsed.phone,
        avatarUrl: parsed.avatarUrl,
        ...(parsed.twoFactorEnabled !== undefined ? { twoFactorEnabled: parsed.twoFactorEnabled } : {}),
        updatedAt: new Date(),
      })
      .where(eq(adminUsers.id, req.admin!.id))
      .returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'PROFILE_UPDATED',
      resourceType: 'admin_user',
      resourceId: String(req.admin!.id),
    });
    res.json({ profile: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update profile');
  }
});

// ---------- DASHBOARD ----------

router.get('/dashboard', requirePermission('dashboard:read'), async (req: AuthRequest, res) => {
  try {
    const rangeDays = Math.min(365, Math.max(7, Number.parseInt(String(req.query.days ?? '30'), 10) || 30));
    const cutoff = Date.now() - rangeDays * 86400_000;

    const [allOrders, allPayments, allCustomers, allEbooks, allCategories, recentAudit] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(customers).orderBy(desc(customers.createdAt)),
      db.select().from(ebooks).orderBy(desc(ebooks.revenueCents)),
      db.select().from(categories).orderBy(asc(categories.sortOrder)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(8),
    ]);

    const filteredOrders = allOrders.filter((o) => new Date(o.createdAt).getTime() >= cutoff);
    const filteredPayments = allPayments.filter((p) => new Date(p.createdAt).getTime() >= cutoff);

    const kpis = computeDashboardKpis({
      orders: filteredOrders,
      payments: filteredPayments,
      customersCount: allCustomers.length,
      ebooks: allEbooks,
    });

    // Build daily revenue & orders series
    const buckets = new Map<string, { date: string; revenue: number; orders: number; customers: number }>();
    const steps = rangeDays <= 14 ? rangeDays : rangeDays <= 31 ? 10 : 12;
    const stepMs = (rangeDays * 86400_000) / steps;
    for (let i = steps - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * stepMs);
      const label = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      buckets.set(label, { date: label, revenue: 0, orders: 0, customers: 0 });
    }
    const keys = Array.from(buckets.keys());
    const findBucketKey = (dt: Date | string) => {
      const age = Date.now() - new Date(dt).getTime();
      const idx = Math.max(0, Math.min(keys.length - 1, keys.length - 1 - Math.floor(age / stepMs)));
      return keys[idx];
    };
    for (const o of filteredOrders) {
      const b = buckets.get(findBucketKey(o.createdAt));
      if (b) {
        b.orders += 1;
        if (o.paymentStatus === 'successful' || o.status === 'paid' || o.status === 'delivered') {
          b.revenue += Math.round(o.totalCents / 100);
        }
      }
    }
    for (const c of allCustomers) {
      if (new Date(c.createdAt).getTime() >= cutoff) {
        const b = buckets.get(findBucketKey(c.createdAt));
        if (b) b.customers += 1;
      }
    }

    const paymentRatio = ['successful', 'pending', 'failed', 'refunded'].map((st) => ({
      name: st.charAt(0).toUpperCase() + st.slice(1),
      value: filteredPayments.filter((p) => p.status === st).length,
    }));

    const topCategories = allCategories.map((cat) => {
      const booksInCat = allEbooks.filter((e) => e.categoryId === cat.id);
      return {
        name: cat.name,
        sales: booksInCat.reduce((s, b) => s + b.totalSales, 0),
        revenue: Math.round(booksInCat.reduce((s, b) => s + b.revenueCents, 0) / 100),
      };
    });

    const customerMap = new Map(allCustomers.map((c) => [c.id, c]));

    const deliveredCount = allOrders.filter((o) => o.deliveryStatus === 'delivered').length;
    const failedDelivCount = allOrders.filter((o) => o.deliveryStatus === 'failed').length;
    const pendingDelivCount = allOrders.filter((o) => o.paymentStatus === 'successful' && o.deliveryStatus === 'pending').length;

    res.json({
      kpis,
      revenueSeries: Array.from(buckets.values()),
      paymentRatio,
      topCategories,
      bestSellingEbooks: allEbooks.slice(0, 5).map(({ pdfStorageKey: _secret, epubStorageKey: _epub, ...rest }) => rest),
      recentOrders: allOrders.slice(0, 6).map((o) => ({
        ...o,
        customerName: customerMap.get(o.customerId)?.name ?? 'Unknown',
        customerEmail: customerMap.get(o.customerId)?.email ?? '',
      })),
      recentCustomers: allCustomers.slice(0, 5),
      recentPayments: allPayments.slice(0, 6).map((p) => ({
        ...p,
        customerName: customerMap.get(p.customerId)?.name ?? 'Unknown',
      })),
      deliveryPerformance: {
        delivered: deliveredCount,
        pending: pendingDelivCount,
        failed: failedDelivCount,
      },
      recentAudit,
      channelStatus: getChannelConfigurationStatus(),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load dashboard analytics');
  }
});

// ---------- EBOOKS ----------

const ebookSchema = z.object({
  title: z.string().min(2).max(200),
  slug: z.string().max(120).optional(),
  subtitle: z.string().max(300).optional().default(''),
  description: z.string().max(5000).optional().default(''),
  authorName: z.string().min(2).max(160),
  authorBio: z.string().max(1000).optional().default(''),
  isbn: z.string().max(60).optional().default(''),
  categoryId: z.number().int().positive().nullable().optional(),
  regularPriceCents: z.number().int().min(0),
  discountPriceCents: z.number().int().min(0).nullable().optional(),
  discountStartsAt: z.string().nullable().optional(),
  discountEndsAt: z.string().nullable().optional(),
  coverUrl: z.string().max(500).optional().default(''),
  bannerUrl: z.string().max(500).optional().default(''),
  pdfStorageKey: z.string().max(500).optional(),
  pdfOriginalName: z.string().max(255).optional(),
  pdfSizeBytes: z.number().int().min(0).optional(),
  epubStorageKey: z.string().max(500).optional(),
  epubOriginalName: z.string().max(255).optional(),
  epubSizeBytes: z.number().int().min(0).optional(),
  samplePdfUrl: z.string().max(500).optional().default(''),
  sampleExcerpt: z.string().max(2000).optional().default(''),
  pageCount: z.number().int().min(0).optional().default(0),
  tags: z.array(z.string().max(40)).optional().default([]),
  seoTitle: z.string().max(200).optional().default(''),
  seoDescription: z.string().max(400).optional().default(''),
  status: z.enum(['draft', 'published', 'archived']).optional().default('draft'),
  isFeatured: z.boolean().optional().default(false),
  isBestseller: z.boolean().optional().default(false),
  isAvailable: z.boolean().optional().default(true),
  stockLimit: z.number().int().min(0).nullable().optional(),
  stockRemaining: z.number().int().min(0).nullable().optional(),
  maxDownloads: z.number().int().min(1).max(100).optional().default(5),
});

router.get('/ebooks', requirePermission('ebooks:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(ebooks).orderBy(desc(ebooks.updatedAt));
    res.json({
      ebooks: rows.map(({ pdfStorageKey, epubStorageKey, ...rest }) => ({
        ...rest,
        hasPrivatePdf: Boolean(pdfStorageKey),
        hasPrivateEpub: Boolean(epubStorageKey),
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch eBooks');
  }
});

router.post('/ebooks', requirePermission('ebooks:write'), async (req: AuthRequest, res) => {
  try {
    const { discountStartsAt, discountEndsAt, ...data } = ebookSchema.parse(req.body);
    if (data.coverUrl && !isSafeHttpUrl(data.coverUrl)) {
      res.status(400).json({ error: 'Invalid cover URL.' });
      return;
    }
    if (data.bannerUrl && !isSafeHttpUrl(data.bannerUrl)) {
      res.status(400).json({ error: 'Invalid banner URL.' });
      return;
    }
    const slug = data.slug ? slugify(data.slug) : `${slugify(data.title)}-${Date.now().toString(36).slice(-4)}`;
    const [created] = await db
      .insert(ebooks)
      .values({
        ...data,
        slug,
        categoryId: data.categoryId ?? null,
        discountPriceCents: data.discountPriceCents ?? null,
        discountStartsAt: discountStartsAt ? new Date(discountStartsAt) : null,
        discountEndsAt: discountEndsAt ? new Date(discountEndsAt) : null,
        pdfStorageKey: data.pdfStorageKey ?? '',
        pdfOriginalName: data.pdfOriginalName ?? '',
        pdfSizeBytes: data.pdfSizeBytes ?? 0,
        epubStorageKey: data.epubStorageKey ?? '',
        epubOriginalName: data.epubOriginalName ?? '',
        epubSizeBytes: data.epubSizeBytes ?? 0,
        stockLimit: data.stockLimit ?? null,
        stockRemaining: data.stockRemaining ?? data.stockLimit ?? null,
      })
      .returning();

    await logRevision({
      entityType: 'ebook',
      entityId: String(created.id),
      action: `Created eBook "${created.title}"`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      updatedValue: { title: created.title, status: created.status, regularPriceCents: created.regularPriceCents },
    });
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'EBOOK_CREATED',
      resourceType: 'ebook',
      resourceId: String(created.id),
      metadata: { title: created.title },
    });

    const { pdfStorageKey, epubStorageKey, ...safe } = created;
    res.status(201).json({ ebook: { ...safe, hasPrivatePdf: Boolean(pdfStorageKey), hasPrivateEpub: Boolean(epubStorageKey) } });
  } catch (err) {
    sendError(res, err, 'Failed to create eBook');
  }
});

router.put('/ebooks/:id', requirePermission('ebooks:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const { discountStartsAt, discountEndsAt, ...data } = ebookSchema.partial().parse(req.body);
    if (data.coverUrl && !isSafeHttpUrl(data.coverUrl)) {
      res.status(400).json({ error: 'Invalid cover URL.' });
      return;
    }
    if (data.bannerUrl && !isSafeHttpUrl(data.bannerUrl)) {
      res.status(400).json({ error: 'Invalid banner URL.' });
      return;
    }
    const [prev] = await db.select().from(ebooks).where(eq(ebooks.id, id)).limit(1);
    if (!prev) {
      res.status(404).json({ error: 'eBook not found' });
      return;
    }
    const [updated] = await db
      .update(ebooks)
      .set({
        ...data,
        ...(data.slug ? { slug: slugify(data.slug) } : {}),
        ...(discountStartsAt !== undefined ? { discountStartsAt: discountStartsAt ? new Date(discountStartsAt) : null } : {}),
        ...(discountEndsAt !== undefined ? { discountEndsAt: discountEndsAt ? new Date(discountEndsAt) : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(ebooks.id, id))
      .returning();

    await logRevision({
      entityType: 'ebook',
      entityId: String(id),
      action: `Updated eBook "${updated.title}"`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      previousValue: { title: prev.title, status: prev.status, regularPriceCents: prev.regularPriceCents, discountPriceCents: prev.discountPriceCents },
      updatedValue: { title: updated.title, status: updated.status, regularPriceCents: updated.regularPriceCents, discountPriceCents: updated.discountPriceCents },
    });

    const { pdfStorageKey, epubStorageKey, ...safe } = updated;
    res.json({ ebook: { ...safe, hasPrivatePdf: Boolean(pdfStorageKey), hasPrivateEpub: Boolean(epubStorageKey) } });
  } catch (err) {
    sendError(res, err, 'Failed to update eBook');
  }
});

router.delete('/ebooks/:id', requirePermission('ebooks:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const [deleted] = await db.delete(ebooks).where(eq(ebooks.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'eBook not found' });
      return;
    }
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'EBOOK_DELETED',
      resourceType: 'ebook',
      resourceId: String(id),
      metadata: { title: deleted.title },
    });
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Cannot delete eBook (it may be referenced by existing orders).');
  }
});

// ---------- CATEGORIES ----------

const categorySchema = z.object({
  name: z.string().min(2).max(120),
  slug: z.string().max(120).optional(),
  parentId: z.number().int().positive().nullable().optional(),
  description: z.string().max(1000).optional().default(''),
  imageUrl: z.string().max(500).optional().default(''),
  sortOrder: z.number().int().optional().default(0),
  isVisible: z.boolean().optional().default(true),
});

router.get('/categories', requirePermission('ebooks:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
    res.json({ categories: rows });
  } catch (err) {
    sendError(res, err, 'Failed to fetch categories');
  }
});

router.post('/categories', requirePermission('categories:write'), async (req: AuthRequest, res) => {
  try {
    const data = categorySchema.parse(req.body);
    const [created] = await db
      .insert(categories)
      .values({ ...data, slug: slugify(data.slug || data.name), parentId: data.parentId ?? null })
      .returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'CATEGORY_CREATED',
      resourceType: 'category',
      resourceId: String(created.id),
    });
    res.status(201).json({ category: created });
  } catch (err) {
    sendError(res, err, 'Failed to create category');
  }
});

router.put('/categories/:id', requirePermission('categories:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = categorySchema.partial().parse(req.body);
    const [updated] = await db
      .update(categories)
      .set({ ...data, ...(data.slug ? { slug: slugify(data.slug) } : {}), updatedAt: new Date() })
      .where(eq(categories.id, id))
      .returning();
    res.json({ category: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update category');
  }
});

router.delete('/categories/:id', requirePermission('categories:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    await db.delete(categories).where(eq(categories.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete category');
  }
});

// ---------- ORDERS ----------

router.get('/orders', requirePermission('orders:read'), async (_req, res) => {
  try {
    const [allOrders, allCustomers, allItems, allPayments] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(customers),
      db.select().from(orderItems),
      db.select().from(payments),
    ]);
    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const itemsMap = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsMap.get(item.orderId) ?? [];
      list.push(item);
      itemsMap.set(item.orderId, list);
    }
    const payMap = new Map(allPayments.map((p) => [p.orderId, p]));

    res.json({
      orders: allOrders.map((o) => ({
        ...o,
        customer: custMap.get(o.customerId) ?? null,
        items: itemsMap.get(o.id) ?? [],
        payment: payMap.get(o.id) ?? null,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch orders');
  }
});

router.get('/orders/:id', requirePermission('orders:read'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const [customerRows, items, paymentRows, deliveryRows, tokenRows, logs] = await Promise.all([
      db.select().from(customers).where(eq(customers.id, order.customerId)),
      db.select().from(orderItems).where(eq(orderItems.orderId, id)),
      db.select().from(payments).where(eq(payments.orderId, id)),
      db.select().from(deliveries).where(eq(deliveries.orderId, id)),
      db.select().from(downloadTokens).where(eq(downloadTokens.orderId, id)),
      db.select().from(auditLogs).where(eq(auditLogs.resourceId, String(id))).orderBy(desc(auditLogs.createdAt)),
    ]);
    res.json({
      order,
      customer: customerRows[0] ?? null,
      items,
      payment: paymentRows[0] ?? null,
      delivery: deliveryRows[0] ?? null,
      tokens: tokenRows.map(({ tokenHash: _h, ...t }) => t),
      history: logs,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load order details');
  }
});

router.post('/orders/:id/refund', requirePermission('orders:refund'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const reason = String(req.body?.reason ?? 'Admin-initiated refund').slice(0, 300);
    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.paymentStatus !== 'successful') {
      res.status(400).json({ error: 'Only paid orders with verified successful payments can be refunded.' });
      return;
    }

    const [payment] = await db.select().from(payments).where(eq(payments.orderId, id)).limit(1);
    const gwRefund = await initiateGatewayRefund({
      gateway: order.paymentMethod,
      gatewayPaymentId: payment?.gatewayPaymentId ?? undefined,
      amountCents: order.totalCents,
      reason,
    });

    const [refundRecord] = await db.transaction(async (tx) => {
      await tx.update(orders).set({ status: 'refunded', paymentStatus: 'refunded', deliveryStatus: 'revoked', notes: reason, updatedAt: new Date() }).where(eq(orders.id, id));
      await tx.update(payments).set({ status: 'refunded', updatedAt: new Date() }).where(eq(payments.orderId, id));
      await tx.update(downloadTokens).set({ revokedAt: new Date() }).where(eq(downloadTokens.orderId, id));
      await tx.update(deliveries).set({ status: 'revoked', updatedAt: new Date() }).where(eq(deliveries.orderId, id));
      return tx
        .insert(refunds)
        .values({
          orderId: id,
          paymentId: payment?.id ?? null,
          gateway: order.paymentMethod,
          gatewayRefundId: gwRefund.gatewayRefundId,
          amountCents: order.totalCents,
          currency: order.currency,
          reason,
          status: gwRefund.status,
          gatewayResponse: gwRefund.rawResponse,
          processedByEmail: req.admin!.email,
        })
        .returning();
    });

    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'ORDER_REFUNDED',
      resourceType: 'order',
      resourceId: String(id),
      metadata: { orderNumber: order.orderNumber, amountCents: order.totalCents, reason, gatewayDispatched: gwRefund.dispatched },
    });

    res.json({ refunded: true, refund: refundRecord, gatewayDispatched: gwRefund.dispatched });
  } catch (err) {
    sendError(res, err, 'Failed to process refund');
  }
});

router.post('/orders/:id/resend-email', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const result = await deliverPaidOrder(id, getBaseUrl(req));
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'ORDER_EMAIL_RESENT',
      resourceType: 'order',
      resourceId: String(id),
      metadata: result,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to resend delivery email', 400);
  }
});

router.post('/orders/:id/resend-whatsapp', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.paymentStatus !== 'successful') {
      res.status(400).json({ error: 'Cannot send WhatsApp delivery before payment is confirmed.' });
      return;
    }
    const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const result = await sendWhatsAppNotification({
      toPhone: customer.phone,
      messageType: 'ebook_delivery',
      content: `Hi ${customer.name}, your NOTEORBIT order ${order.orderNumber} (${formatMoney(order.totalCents, order.currency)}) is confirmed. Check your email for the secure download link.`,
      orderId: id,
      optInConfirmed: customer.whatsappOptIn,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to resend WhatsApp notification');
  }
});

// ---------- CUSTOMERS ----------

router.get('/customers', requirePermission('customers:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(customers).orderBy(desc(customers.createdAt));
    res.json({ customers: rows });
  } catch (err) {
    sendError(res, err, 'Failed to fetch customers');
  }
});

router.get('/customers/:id', requirePermission('customers:read'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [cust] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (!cust) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const [custOrders, custPayments, custTokens] = await Promise.all([
      db.select().from(orders).where(eq(orders.customerId, id)).orderBy(desc(orders.createdAt)),
      db.select().from(payments).where(eq(payments.customerId, id)).orderBy(desc(payments.createdAt)),
      db.select().from(downloadTokens).where(eq(downloadTokens.customerId, id)).orderBy(desc(downloadTokens.createdAt)),
    ]);
    res.json({
      customer: cust,
      orders: custOrders,
      payments: custPayments,
      downloads: custTokens.map(({ tokenHash: _h, ...t }) => t),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load customer profile');
  }
});

router.put('/customers/:id/status', requirePermission('customers:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const { status } = z.object({ status: z.enum(['active', 'suspended', 'blocked']) }).parse(req.body);
    const [updated] = await db
      .update(customers)
      .set({
        status,
        blockedAt: status === 'blocked' ? new Date() : status === 'active' ? null : undefined,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: status === 'active' ? 'CUSTOMER_REACTIVATED' : `CUSTOMER_${status.toUpperCase()}`,
      resourceType: 'customer',
      resourceId: String(id),
    });
    res.json({ customer: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update customer status');
  }
});

// ---------- PAYMENTS & GATEWAYS & UPI QR ----------

router.get('/payments', requirePermission('payments:read'), async (_req, res) => {
  try {
    const [allPayments, allCustomers, allOrders] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(customers),
      db.select().from(orders),
    ]);
    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const ordMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json({
      payments: allPayments.map((p) => ({
        ...p,
        customerName: custMap.get(p.customerId)?.name ?? 'Unknown',
        customerEmail: custMap.get(p.customerId)?.email ?? '',
        orderNumber: ordMap.get(p.orderId)?.orderNumber ?? '',
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load payments');
  }
});

router.post('/payments/:id/reconcile', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const [pay] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!pay) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    const [updated] = await db.update(payments).set({ reconciledAt: new Date(), updatedAt: new Date() }).where(eq(payments.id, id)).returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'PAYMENT_RECONCILED',
      resourceType: 'payment',
      resourceId: String(id),
    });
    res.json({ payment: updated });
  } catch (err) {
    sendError(res, err, 'Failed to reconcile payment');
  }
});

router.get('/webhooks', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(paymentWebhookEvents).orderBy(desc(paymentWebhookEvents.receivedAt)).limit(50);
    res.json({ webhooks: rows });
  } catch (err) {
    sendError(res, err, 'Failed to load webhook logs');
  }
});

router.get('/gateways', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(paymentGatewayConfigs).orderBy(asc(paymentGatewayConfigs.id));
    const channelStatus = getChannelConfigurationStatus();
    const gatewayFlags: Record<string, boolean> = {
      razorpay: channelStatus.razorpay,
      cashfree: channelStatus.cashfree,
      phonepe: channelStatus.phonepe,
      custom: channelStatus.custom,
    };
    res.json({
      gateways: rows.map((g) => ({
        ...g,
        secretConfigured: Boolean(gatewayFlags[g.gateway]),
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch gateways');
  }
});

router.put('/gateways/:gateway', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const gateway = req.params.gateway;
    const schema = z.object({
      isEnabled: z.boolean().optional(),
      mode: z.enum(['test', 'live']).optional(),
      publicKeyId: z.string().max(200).optional(),
      currency: z.string().max(10).optional(),
      supportedMethods: z.array(z.string()).optional(),
    });
    const data = schema.parse(req.body);
    const [updated] = await db
      .update(paymentGatewayConfigs)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(paymentGatewayConfigs.gateway, gateway))
      .returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'GATEWAY_UPDATED',
      resourceType: 'gateway',
      resourceId: gateway,
    });
    res.json({ gateway: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update gateway');
  }
});

router.post('/gateways/:gateway/test', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const gateway = req.params.gateway;
    const status = getChannelConfigurationStatus();
    const gatewayFlags: Record<string, boolean> = {
      razorpay: status.razorpay,
      cashfree: status.cashfree,
      phonepe: status.phonepe,
      custom: status.custom,
    };
    const configured = Boolean(gatewayFlags[gateway]);
    const testResult = configured ? 'configured_ready' : 'credentials_required';
    await db
      .update(paymentGatewayConfigs)
      .set({ lastTestedAt: new Date(), lastTestStatus: testResult, updatedAt: new Date() })
      .where(eq(paymentGatewayConfigs.gateway, gateway));
    res.json({
      gateway,
      configured,
      status: testResult,
      message: configured
        ? 'Server-side credentials detected and webhook HMAC verifier ready.'
        : 'Add the required secret key environment variables in Settings → Secrets before enabling live verification.',
    });
  } catch (err) {
    sendError(res, err, 'Gateway connection test failed');
  }
});

router.get('/upi-qr', requirePermission('payments:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(upiQrConfigs).orderBy(desc(upiQrConfigs.isDefault), asc(upiQrConfigs.id));
    res.json({ configs: rows });
  } catch (err) {
    sendError(res, err, 'Failed to load UPI QR configurations');
  }
});

const upiQrSchema = z.object({
  label: z.string().min(2).max(120),
  upiId: z.string().min(3).max(120),
  merchantName: z.string().min(2).max(160),
  qrImageUrl: z.string().max(500).optional().default(''),
  instructions: z.string().max(1000).optional().default(''),
  isEnabled: z.boolean().optional().default(true),
  isDefault: z.boolean().optional().default(false),
});

router.post('/upi-qr', requirePermission('payments:write'), async (req: AuthRequest, res) => {
  try {
    const data = upiQrSchema.parse(req.body);
    if (data.isDefault) {
      await db.update(upiQrConfigs).set({ isDefault: false });
    }
    const [created] = await db.insert(upiQrConfigs).values(data).returning();
    res.status(201).json({ config: created });
  } catch (err) {
    sendError(res, err, 'Failed to create UPI QR configuration');
  }
});

router.put('/upi-qr/:id', requirePermission('payments:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const data = upiQrSchema.partial().parse(req.body);
    if (data.isDefault) {
      await db.update(upiQrConfigs).set({ isDefault: false });
    }
    const [updated] = await db.update(upiQrConfigs).set({ ...data, updatedAt: new Date() }).where(eq(upiQrConfigs.id, id)).returning();
    res.json({ config: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update UPI QR configuration');
  }
});

router.delete('/upi-qr/:id', requirePermission('payments:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    await db.delete(upiQrConfigs).where(eq(upiQrConfigs.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete UPI QR configuration');
  }
});

// ---------- PROMOTIONS: COUPONS, BANNERS, POPUPS, REVIEWS ----------

const couponSchema = z.object({
  code: z.string().min(2).max(40),
  description: z.string().max(400).optional().default(''),
  discountType: z.enum(['percentage', 'fixed']),
  discountValue: z.number().int().positive(),
  minPurchaseCents: z.number().int().min(0).optional().default(0),
  maxDiscountCents: z.number().int().min(0).nullable().optional(),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  perCustomerLimit: z.number().int().positive().optional().default(1),
  firstTimeOnly: z.boolean().optional().default(false),
  categoryId: z.number().int().positive().nullable().optional(),
  ebookId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

router.get('/coupons', requirePermission('promotions:write'), async (_req, res) => {
  try {
    const [allCoupons, usageRows] = await Promise.all([
      db.select().from(coupons).orderBy(desc(coupons.createdAt)),
      db.select().from(couponUsage).orderBy(desc(couponUsage.usedAt)).limit(50),
    ]);
    res.json({ coupons: allCoupons, usage: usageRows });
  } catch (err) {
    sendError(res, err, 'Failed to load coupons');
  }
});

router.post('/coupons', requirePermission('promotions:write'), async (req, res) => {
  try {
    const data = couponSchema.parse(req.body);
    const [created] = await db
      .insert(coupons)
      .values({
        ...data,
        code: data.code.trim().toUpperCase(),
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        maxDiscountCents: data.maxDiscountCents ?? null,
        usageLimit: data.usageLimit ?? null,
        categoryId: data.categoryId ?? null,
        ebookId: data.ebookId ?? null,
      })
      .returning();
    res.status(201).json({ coupon: created });
  } catch (err) {
    sendError(res, err, 'Failed to create coupon');
  }
});

router.put('/coupons/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { startsAt, expiresAt, code, ...rest } = couponSchema.partial().parse(req.body);
    const [updated] = await db
      .update(coupons)
      .set({
        ...rest,
        ...(code ? { code: code.trim().toUpperCase() } : {}),
        ...(startsAt !== undefined ? { startsAt: startsAt ? new Date(startsAt) : null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      })
      .where(eq(coupons.id, id))
      .returning();
    res.json({ coupon: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update coupon');
  }
});

router.delete('/coupons/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(coupons).where(eq(coupons.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete coupon');
  }
});

const bannerSchema = z.object({
  title: z.string().min(2).max(200),
  subtitle: z.string().max(400).optional().default(''),
  ctaLabel: z.string().max(80).optional().default('Browse Catalog'),
  ctaLink: z.string().max(300).optional().default('#catalog'),
  desktopImageUrl: z.string().max(500).optional().default(''),
  mobileImageUrl: z.string().max(500).optional().default(''),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  sortOrder: z.number().int().optional().default(0),
  isActive: z.boolean().optional().default(true),
});

router.get('/banners', requirePermission('promotions:write'), async (_req, res) => {
  try {
    res.json({ banners: await db.select().from(banners).orderBy(asc(banners.sortOrder)) });
  } catch (err) {
    sendError(res, err, 'Failed to load banners');
  }
});

router.post('/banners', requirePermission('promotions:write'), async (req: AuthRequest, res) => {
  try {
    const data = bannerSchema.parse(req.body);
    const [created] = await db
      .insert(banners)
      .values({
        ...data,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      })
      .returning();
    await logRevision({
      entityType: 'banner',
      entityId: String(created.id),
      action: `Created banner "${created.title}"`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      updatedValue: { title: created.title, isActive: created.isActive },
    });
    res.status(201).json({ banner: created });
  } catch (err) {
    sendError(res, err, 'Failed to create banner');
  }
});

router.put('/banners/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { startsAt, expiresAt, ...rest } = bannerSchema.partial().parse(req.body);
    const [updated] = await db
      .update(banners)
      .set({
        ...rest,
        ...(startsAt !== undefined ? { startsAt: startsAt ? new Date(startsAt) : null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      })
      .where(eq(banners.id, id))
      .returning();
    res.json({ banner: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update banner');
  }
});

router.delete('/banners/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(banners).where(eq(banners.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete banner');
  }
});

const popupSchema = z.object({
  title: z.string().min(2).max(200),
  message: z.string().min(2).max(1000),
  imageUrl: z.string().max(500).optional().default(''),
  ctaLabel: z.string().max(80).optional().default('Claim Offer'),
  ctaLink: z.string().max(300).optional().default('#catalog'),
  frequency: z.enum(['once', 'daily', 'session']).optional().default('once'),
  targeting: z.enum(['all', 'homepage', 'catalog']).optional().default('all'),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  isActive: z.boolean().optional().default(false),
});

router.get('/popups', requirePermission('promotions:write'), async (_req, res) => {
  try {
    res.json({ popups: await db.select().from(popups).orderBy(desc(popups.createdAt)) });
  } catch (err) {
    sendError(res, err, 'Failed to load pop-ups');
  }
});

router.post('/popups', requirePermission('promotions:write'), async (req, res) => {
  try {
    const data = popupSchema.parse(req.body);
    const [created] = await db
      .insert(popups)
      .values({
        ...data,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      })
      .returning();
    res.status(201).json({ popup: created });
  } catch (err) {
    sendError(res, err, 'Failed to create pop-up');
  }
});

router.put('/popups/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { startsAt, expiresAt, ...rest } = popupSchema.partial().parse(req.body);
    const [updated] = await db
      .update(popups)
      .set({
        ...rest,
        ...(startsAt !== undefined ? { startsAt: startsAt ? new Date(startsAt) : null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      })
      .where(eq(popups.id, id))
      .returning();
    res.json({ popup: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update pop-up');
  }
});

router.delete('/popups/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(popups).where(eq(popups.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete pop-up');
  }
});

router.get('/reviews', requirePermission('promotions:write'), async (_req, res) => {
  try {
    const [allReviews, allEbooks] = await Promise.all([
      db.select().from(reviews).orderBy(desc(reviews.createdAt)),
      db.select({ id: ebooks.id, title: ebooks.title }).from(ebooks),
    ]);
    const bookMap = new Map(allEbooks.map((b) => [b.id, b.title]));
    res.json({
      reviews: allReviews.map((r) => ({ ...r, ebookTitle: bookMap.get(r.ebookId) ?? 'Unknown eBook' })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load reviews');
  }
});

router.put('/reviews/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({
      status: z.enum(['pending', 'approved', 'rejected']).optional(),
      isFeatured: z.boolean().optional(),
    }).parse(req.body);
    const [updated] = await db.update(reviews).set(data).where(eq(reviews.id, id)).returning();
    res.json({ review: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update review');
  }
});

router.delete('/reviews/:id', requirePermission('promotions:write'), async (req, res) => {
  try {
    await db.delete(reviews).where(eq(reviews.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete review');
  }
});

// ---------- EMAIL, WHATSAPP & DELIVERY ----------

router.get('/email', requirePermission('delivery:read'), async (_req, res) => {
  try {
    const [templates, logs] = await Promise.all([
      db.select().from(emailTemplates).orderBy(asc(emailTemplates.id)),
      db.select().from(emailLogs).orderBy(desc(emailLogs.sentAt)).limit(100),
    ]);
    res.json({ templates, logs, configured: getChannelConfigurationStatus().email });
  } catch (err) {
    sendError(res, err, 'Failed to load email settings');
  }
});

router.put('/email/templates/:key', requirePermission('delivery:write'), async (req, res) => {
  try {
    const data = z.object({
      subject: z.string().min(2).max(200),
      body: z.string().min(2).max(5000),
      isActive: z.boolean().optional(),
    }).parse(req.body);
    const [updated] = await db
      .update(emailTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(emailTemplates.key, req.params.key))
      .returning();
    res.json({ template: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update email template');
  }
});

router.post('/email/test', requirePermission('delivery:write'), async (req, res) => {
  try {
    const { to } = z.object({ to: z.string().email() }).parse(req.body);
    const result = await sendEmailNotification({
      to,
      subject: 'NOTEORBIT Test Email',
      body: 'This is a verification email from your NOTEORBIT Admin Panel.',
      templateKey: 'test',
    });
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to send test email');
  }
});

router.post('/email/logs/:id/retry', requirePermission('delivery:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [log] = await db.select().from(emailLogs).where(eq(emailLogs.id, id)).limit(1);
    if (!log) {
      res.status(404).json({ error: 'Log not found' });
      return;
    }
    const result = await sendEmailNotification({
      to: log.recipient,
      subject: log.subject,
      body: 'Retried notification from NOTEORBIT Admin Panel.',
      templateKey: log.templateKey,
      orderId: log.orderId,
    });
    await db.update(emailLogs).set({ retryCount: log.retryCount + 1 }).where(eq(emailLogs.id, id));
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to retry email');
  }
});

router.get('/whatsapp', requirePermission('delivery:read'), async (_req, res) => {
  try {
    const [templates, logs] = await Promise.all([
      db.select().from(whatsappTemplates).orderBy(asc(whatsappTemplates.id)),
      db.select().from(whatsappLogs).orderBy(desc(whatsappLogs.sentAt)).limit(100),
    ]);
    res.json({ templates, logs, configured: getChannelConfigurationStatus().whatsapp });
  } catch (err) {
    sendError(res, err, 'Failed to load WhatsApp settings');
  }
});

router.put('/whatsapp/templates/:key', requirePermission('delivery:write'), async (req, res) => {
  try {
    const data = z.object({
      body: z.string().min(2).max(2000),
      language: z.string().max(20).optional(),
    }).parse(req.body);
    const [updated] = await db
      .update(whatsappTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(whatsappTemplates.key, req.params.key))
      .returning();
    res.json({ template: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update WhatsApp template');
  }
});

router.post('/whatsapp/test', requirePermission('delivery:write'), async (req, res) => {
  try {
    const { toPhone } = z.object({ toPhone: z.string().min(8).max(25) }).parse(req.body);
    const result = await sendWhatsAppNotification({
      toPhone,
      messageType: 'test',
      content: 'Test notification from NOTEORBIT Admin Panel.',
      optInConfirmed: true,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to send test WhatsApp message');
  }
});

router.post('/whatsapp/logs/:id/retry', requirePermission('delivery:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [log] = await db.select().from(whatsappLogs).where(eq(whatsappLogs.id, id)).limit(1);
    if (!log) {
      res.status(404).json({ error: 'Log not found' });
      return;
    }
    const result = await sendWhatsAppNotification({
      toPhone: log.recipientPhone,
      messageType: log.messageType,
      content: log.content,
      orderId: log.orderId,
      optInConfirmed: true,
    });
    await db.update(whatsappLogs).set({ retryCount: log.retryCount + 1 }).where(eq(whatsappLogs.id, id));
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to retry WhatsApp message');
  }
});

router.get('/deliveries', requirePermission('delivery:read'), async (_req, res) => {
  try {
    const [allDeliveries, allOrders, allCustomers, allTokens, allEbooks] = await Promise.all([
      db.select().from(deliveries).orderBy(desc(deliveries.updatedAt)),
      db.select().from(orders),
      db.select().from(customers),
      db.select().from(downloadTokens).orderBy(desc(downloadTokens.createdAt)),
      db.select({ id: ebooks.id, title: ebooks.title }).from(ebooks),
    ]);
    const ordMap = new Map(allOrders.map((o) => [o.id, o]));
    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const bookMap = new Map(allEbooks.map((b) => [b.id, b.title]));
    res.json({
      deliveries: allDeliveries.map((d) => ({
        ...d,
        orderNumber: ordMap.get(d.orderId)?.orderNumber ?? '',
        paymentStatus: ordMap.get(d.orderId)?.paymentStatus ?? '',
        customerName: custMap.get(d.customerId)?.name ?? '',
        customerEmail: custMap.get(d.customerId)?.email ?? '',
      })),
      tokens: allTokens.map(({ tokenHash: _h, ...t }) => ({
        ...t,
        orderNumber: ordMap.get(t.orderId)?.orderNumber ?? '',
        ebookTitle: bookMap.get(t.ebookId) ?? '',
        customerEmail: custMap.get(t.customerId)?.email ?? '',
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch delivery queue');
  }
});

router.post('/deliveries/:orderId/retry', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const result = await deliverPaidOrder(parseId(req.params.orderId), getBaseUrl(req));
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Cannot retry delivery', 400);
  }
});

router.post('/tokens/:id/revoke', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    await db.update(downloadTokens).set({ revokedAt: new Date() }).where(eq(downloadTokens.id, id));
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'DOWNLOAD_TOKEN_REVOKED',
      resourceType: 'download_token',
      resourceId: String(id),
    });
    res.json({ revoked: true });
  } catch (err) {
    sendError(res, err, 'Failed to revoke token');
  }
});

router.post('/tokens/:orderId/regenerate', requirePermission('delivery:write'), async (req: AuthRequest, res) => {
  try {
    const orderId = parseId(req.params.orderId);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order || order.paymentStatus !== 'successful') {
      res.status(400).json({ error: 'Only paid orders with verified payment can receive download links.' });
      return;
    }
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    if (items.length === 0) {
      res.status(400).json({ error: 'No items attached to order.' });
      return;
    }
    const pair = generateDownloadTokenPair();
    await db.insert(downloadTokens).values({
      tokenHash: pair.tokenHash,
      orderId,
      ebookId: items[0].ebookId,
      customerId: order.customerId,
      maxDownloads: 5,
      expiresAt: new Date(Date.now() + 72 * 3600_000),
    });
    const link = `${getBaseUrl(req).replace(/\/+$/, '')}/api/downloads/${pair.rawToken}`;
    res.json({ downloadLink: link });
  } catch (err) {
    sendError(res, err, 'Failed to regenerate download link');
  }
});

// ---------- CMS: SETTINGS, HOMEPAGE BUILDER, PAGES, MEDIA, SEO, REVISIONS ----------

router.get('/settings', requirePermission('dashboard:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(websiteSettings);
    const map: Record<string, Record<string, unknown>> = {};
    for (const r of rows) map[r.key] = r.value;
    res.json({ settings: map });
  } catch (err) {
    sendError(res, err, 'Failed to fetch settings');
  }
});

router.put('/settings/:key', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const key = req.params.key;
    const allowed = new Set(['general', 'branding', 'logos', 'header_footer', 'theme', 'delivery', 'email', 'whatsapp', 'security']);
    if (!allowed.has(key)) {
      res.status(400).json({ error: 'Unknown settings group' });
      return;
    }
    const payload = z.record(z.string(), z.unknown()).parse(req.body);
    const [existing] = await db.select().from(websiteSettings).where(eq(websiteSettings.key, key)).limit(1);
    const [updated] = await db
      .insert(websiteSettings)
      .values({ key, groupName: key, value: payload, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: websiteSettings.key,
        set: { value: payload, updatedAt: new Date() },
      })
      .returning();

    await logRevision({
      entityType: key === 'branding' || key === 'theme' ? key : 'settings',
      entityId: key,
      action: `Updated ${key} configuration`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      previousValue: existing?.value ?? null,
      updatedValue: payload,
    });
    res.json({ key, value: updated.value });
  } catch (err) {
    sendError(res, err, 'Failed to save settings');
  }
});

router.get('/homepage-sections', requirePermission('cms:write'), async (_req, res) => {
  try {
    res.json({ sections: await db.select().from(homepageSections).orderBy(asc(homepageSections.sortOrder)) });
  } catch (err) {
    sendError(res, err, 'Failed to fetch homepage sections');
  }
});

router.put('/homepage-sections/:id', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({
      title: z.string().min(1).max(200).optional(),
      subtitle: z.string().max(500).optional(),
      sortOrder: z.number().int().optional(),
      isEnabled: z.boolean().optional(),
      config: z.record(z.string(), z.unknown()).optional(),
    }).parse(req.body);
    const [updated] = await db.update(homepageSections).set({ ...data, updatedAt: new Date() }).where(eq(homepageSections.id, id)).returning();
    await logRevision({
      entityType: 'homepage',
      entityId: String(id),
      action: `Updated homepage section "${updated.title}"`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      updatedValue: data as Record<string, unknown>,
    });
    res.json({ section: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update homepage section');
  }
});

router.post('/homepage-sections', requirePermission('cms:write'), async (req, res) => {
  try {
    const data = z.object({
      type: z.enum(['hero', 'featured', 'bestsellers', 'new_arrivals', 'categories', 'promo_banner', 'testimonials', 'newsletter', 'faq', 'cta']),
      title: z.string().min(2).max(200),
      subtitle: z.string().max(500).optional().default(''),
      sortOrder: z.number().int().optional().default(99),
      isEnabled: z.boolean().optional().default(true),
    }).parse(req.body);
    const [created] = await db
      .insert(homepageSections)
      .values({ ...data, sectionKey: `${data.type}_${Date.now().toString(36)}` })
      .returning();
    res.status(201).json({ section: created });
  } catch (err) {
    sendError(res, err, 'Failed to add homepage section');
  }
});

router.delete('/homepage-sections/:id', requirePermission('cms:write'), async (req, res) => {
  try {
    await db.delete(homepageSections).where(eq(homepageSections.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to remove section');
  }
});

router.post('/homepage-sections/reorder', requirePermission('cms:write'), async (req, res) => {
  try {
    const { orderedIds } = z.object({ orderedIds: z.array(z.number().int().positive()) }).parse(req.body);
    for (let i = 0; i < orderedIds.length; i++) {
      await db.update(homepageSections).set({ sortOrder: i + 1, updatedAt: new Date() }).where(eq(homepageSections.id, orderedIds[i]));
    }
    res.json({ reordered: true });
  } catch (err) {
    sendError(res, err, 'Failed to reorder sections');
  }
});

const pageSchema = z.object({
  title: z.string().min(2).max(200),
  slug: z.string().max(120).optional(),
  content: z.string().max(20000).optional().default(''),
  status: z.enum(['draft', 'published']).optional().default('published'),
  metaTitle: z.string().max(200).optional().default(''),
  metaDescription: z.string().max(400).optional().default(''),
});

router.get('/pages', requirePermission('cms:write'), async (_req, res) => {
  try {
    res.json({ pages: await db.select().from(websitePages).orderBy(asc(websitePages.title)) });
  } catch (err) {
    sendError(res, err, 'Failed to load pages');
  }
});

router.post('/pages', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const data = pageSchema.parse(req.body);
    const [created] = await db.insert(websitePages).values({ ...data, slug: slugify(data.slug || data.title) }).returning();
    res.status(201).json({ page: created });
  } catch (err) {
    sendError(res, err, 'Failed to create page');
  }
});

router.put('/pages/:id', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = pageSchema.partial().parse(req.body);
    const [prev] = await db.select().from(websitePages).where(eq(websitePages.id, id)).limit(1);
    const [updated] = await db
      .update(websitePages)
      .set({ ...data, ...(data.slug ? { slug: slugify(data.slug) } : {}), updatedAt: new Date() })
      .where(eq(websitePages.id, id))
      .returning();
    await logRevision({
      entityType: 'page',
      entityId: String(id),
      action: `Updated page "${updated.title}"`,
      adminEmail: req.admin!.email,
      adminName: req.admin!.name,
      previousValue: prev ? { title: prev.title, status: prev.status, content: prev.content.slice(0, 200) } : null,
      updatedValue: { title: updated.title, status: updated.status, content: updated.content.slice(0, 200) },
    });
    res.json({ page: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update page');
  }
});

router.delete('/pages/:id', requirePermission('cms:write'), async (req, res) => {
  try {
    await db.delete(websitePages).where(eq(websitePages.id, parseId(req.params.id)));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete page');
  }
});

// ---------- MEDIA & SECURE UPLOADS ----------

router.get('/media', requirePermission('cms:write'), async (_req, res) => {
  try {
    res.json({ media: await db.select().from(mediaLibrary).orderBy(desc(mediaLibrary.createdAt)) });
  } catch (err) {
    sendError(res, err, 'Failed to fetch media library');
  }
});

router.post('/upload', requirePermission('ebooks:write'), upload.single('file'), async (req: AuthRequest, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }
    const folder = String(req.body?.folder ?? 'general').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'general';
    const origExt = path.extname(file.originalname).toLowerCase();
    const isEpub = file.mimetype === 'application/epub+zip' || origExt === '.epub';
    const isPdf = !isEpub && (file.mimetype === 'application/pdf' || origExt === '.pdf');
    const isImage = ALLOWED_IMAGE_MIME.has(file.mimetype);

    if (!isPdf && !isEpub && !isImage) {
      res.status(400).json({ error: 'Only PNG, JPG, WebP, SVG images, PDF, and EPUB eBook files are allowed.' });
      return;
    }
    if (isPdf && !isValidPdfMagicBytes(file.buffer)) {
      res.status(400).json({ error: 'Invalid PDF file signature.' });
      return;
    }
    if (isEpub && !isValidEpubMagicBytes(file.buffer)) {
      res.status(400).json({ error: 'Invalid EPUB archive signature.' });
      return;
    }

    const isPrivateDoc = isPdf || isEpub;
    const ext = isPdf ? '.pdf' : isEpub ? '.epub' : origExt.replace(/[^.a-z0-9]/g, '') || '.bin';
    const safeName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    const targetDir = isPrivateDoc ? PRIVATE_PDFS_DIR : PUBLIC_UPLOADS_DIR;
    const resolved = path.resolve(targetDir, safeName);
    if (!resolved.startsWith(targetDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    fs.writeFileSync(resolved, file.buffer);

    const storageUrl = isPrivateDoc ? `private:${safeName}` : `/uploads/${safeName}`;
    const [media] = await db
      .insert(mediaLibrary)
      .values({
        filename: safeName,
        originalName: file.originalname.slice(0, 180),
        folder: isPrivateDoc ? 'private-ebooks' : folder,
        mimeType: isEpub ? 'application/epub+zip' : file.mimetype,
        sizeBytes: file.size,
        storageUrl,
        isPrivate: isPrivateDoc,
      })
      .returning();

    res.status(201).json({
      media,
      url: isPrivateDoc ? null : storageUrl,
      privateStorageKey: isPrivateDoc ? safeName : null,
      fileType: isPdf ? 'pdf' : isEpub ? 'epub' : 'image',
    });
  } catch (err) {
    sendError(res, err, 'File upload failed');
  }
});

router.put('/media/:id', requirePermission('cms:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({ originalName: z.string().min(1).max(180), folder: z.string().max(40).optional() }).parse(req.body);
    const [updated] = await db.update(mediaLibrary).set(data).where(eq(mediaLibrary.id, id)).returning();
    res.json({ media: updated });
  } catch (err) {
    sendError(res, err, 'Failed to rename media asset');
  }
});

router.delete('/media/:id', requirePermission('cms:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const [deleted] = await db.delete(mediaLibrary).where(eq(mediaLibrary.id, id)).returning();
    if (deleted && !deleted.isPrivate) {
      const resolved = path.resolve(PUBLIC_UPLOADS_DIR, deleted.filename);
      if (resolved.startsWith(PUBLIC_UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete media asset');
  }
});

// ---------- SEO, REVISIONS ----------

router.get('/seo', requirePermission('cms:write'), async (_req, res) => {
  try {
    const rows = await db.select().from(seoSettings).orderBy(asc(seoSettings.targetType));
    res.json({ seo: rows });
  } catch (err) {
    sendError(res, err, 'Failed to load SEO settings');
  }
});

router.put('/seo/:targetKey', requirePermission('cms:write'), async (req, res) => {
  try {
    const data = z.object({
      targetType: z.enum(['global', 'page', 'ebook']).optional().default('global'),
      metaTitle: z.string().max(200),
      metaDescription: z.string().max(400),
      keywords: z.string().max(500).optional().default(''),
      canonicalUrl: z.string().max(300).optional().default(''),
      ogImageUrl: z.string().max(500).optional().default(''),
      robotsTxt: z.string().max(2000).optional().default('User-agent: *\nAllow: /'),
      structuredData: z.record(z.string(), z.unknown()).optional().default({}),
    }).parse(req.body);
    const [updated] = await db
      .insert(seoSettings)
      .values({ ...data, targetKey: req.params.targetKey, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: seoSettings.targetKey,
        set: { ...data, updatedAt: new Date() },
      })
      .returning();
    res.json({ seo: updated });
  } catch (err) {
    sendError(res, err, 'Failed to save SEO settings');
  }
});

router.get('/revisions', requirePermission('cms:write'), async (_req, res) => {
  try {
    res.json({ revisions: await db.select().from(revisionHistory).orderBy(desc(revisionHistory.createdAt)).limit(100) });
  } catch (err) {
    sendError(res, err, 'Failed to load revision history');
  }
});

router.post('/revisions/:id/restore', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const [rev] = await db.select().from(revisionHistory).where(eq(revisionHistory.id, id)).limit(1);
    if (!rev || !rev.previousValue) {
      res.status(400).json({ error: 'This revision does not contain a restorable previous snapshot.' });
      return;
    }
    if (rev.entityType === 'branding' || rev.entityType === 'theme' || rev.entityType === 'settings') {
      await db
        .update(websiteSettings)
        .set({ value: rev.previousValue, updatedAt: new Date() })
        .where(eq(websiteSettings.key, rev.entityId));
    }
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'REVISION_RESTORED',
      resourceType: rev.entityType,
      resourceId: rev.entityId,
      metadata: { revisionId: id },
    });
    res.json({ restored: true });
  } catch (err) {
    sendError(res, err, 'Failed to restore revision');
  }
});

// ---------- REPORTS & EXPORTS ----------

router.get('/reports', requirePermission('reports:read'), async (_req, res) => {
  try {
    const [allOrders, allPayments, allEbooks, allCategories, allCustomers, allCoupons] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(payments),
      db.select().from(ebooks).orderBy(desc(ebooks.revenueCents)),
      db.select().from(categories),
      db.select().from(customers).orderBy(desc(customers.totalSpentCents)),
      db.select().from(coupons),
    ]);

    const gatewayStats = ['razorpay', 'cashfree', 'phonepe', 'upi_qr'].map((gw) => {
      const list = allPayments.filter((p) => p.gateway === gw);
      return {
        gateway: gw.toUpperCase(),
        total: list.length,
        successful: list.filter((p) => p.status === 'successful').length,
        failed: list.filter((p) => p.status === 'failed').length,
        volume: Math.round(list.filter((p) => p.status === 'successful').reduce((s, p) => s + p.amountCents, 0) / 100),
      };
    });

    const catStats = allCategories.map((c) => {
      const books = allEbooks.filter((e) => e.categoryId === c.id);
      return {
        category: c.name,
        ebooks: books.length,
        sales: books.reduce((s, b) => s + b.totalSales, 0),
        revenue: Math.round(books.reduce((s, b) => s + b.revenueCents, 0) / 100),
      };
    });

    res.json({
      summary: {
        grossRevenueCents: allOrders.filter((o) => o.paymentStatus === 'successful' || o.status === 'delivered').reduce((s, o) => s + o.totalCents, 0),
        refundedCents: allOrders.filter((o) => o.status === 'refunded').reduce((s, o) => s + o.totalCents, 0),
        totalDiscountsCents: allOrders.reduce((s, o) => s + o.discountCents, 0),
        ordersCount: allOrders.length,
      },
      productSales: allEbooks.map((e) => ({
        title: e.title,
        sales: e.totalSales,
        revenue: Math.round(e.revenueCents / 100),
        status: e.status,
      })),
      categorySales: catStats,
      customerSales: allCustomers.slice(0, 10).map((c) => ({
        name: c.name,
        email: c.email,
        orders: c.totalOrders,
        spent: Math.round(c.totalSpentCents / 100),
      })),
      gatewayStats,
      couponPerformance: allCoupons.map((c) => ({
        code: c.code,
        usedCount: c.usedCount,
        usageLimit: c.usageLimit,
        isActive: c.isActive,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to generate reports');
  }
});

router.get('/export/:resource', requirePermission('reports:read'), async (req, res) => {
  try {
    const resource = req.params.resource;
    const format = String(req.query.format ?? 'csv').toLowerCase();
    let headers: string[] = [];
    let rowsData: (string | number | boolean | null | undefined)[][] = [];

    if (resource === 'orders') {
      const rows = await db.select().from(orders).orderBy(desc(orders.createdAt));
      headers = ['Order Number', 'Invoice', 'Status', 'Payment Method', 'Payment Status', 'Delivery Status', 'Subtotal', 'Discount', 'Tax', 'Total', 'Date'];
      rowsData = rows.map((o) => [o.orderNumber, o.invoiceNumber ?? '', o.status, o.paymentMethod, o.paymentStatus, o.deliveryStatus, o.subtotalCents / 100, o.discountCents / 100, o.taxCents / 100, o.totalCents / 100, new Date(o.createdAt).toISOString()]);
    } else if (resource === 'customers') {
      const rows = await db.select().from(customers).orderBy(desc(customers.createdAt));
      headers = ['Name', 'Email', 'Phone', 'Status', 'Orders', 'Total Spent', 'WhatsApp Opt-In'];
      rowsData = rows.map((c) => [c.name, c.email, c.phone, c.status, c.totalOrders, c.totalSpentCents / 100, c.whatsappOptIn ? 'Yes' : 'No']);
    } else if (resource === 'payments') {
      const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
      headers = ['Transaction ID', 'Gateway', 'Method', 'UTR', 'Amount', 'Status', 'Verified By Webhook', 'Date'];
      rowsData = rows.map((p) => [p.transactionId, p.gateway, p.method, p.utrReference, p.amountCents / 100, p.status, p.verifiedByWebhook ? 'Yes' : 'No', new Date(p.createdAt).toISOString()]);
    } else {
      const rows = await db.select().from(ebooks).orderBy(desc(ebooks.revenueCents));
      headers = ['Title', 'Author', 'ISBN', 'Status', 'Price', 'Sales', 'Revenue'];
      rowsData = rows.map((e) => [e.title, e.authorName, e.isbn, e.status, (e.discountPriceCents ?? e.regularPriceCents) / 100, e.totalSales, e.revenueCents / 100]);
    }

    if (format === 'xlsx' || format === 'excel') {
      const buf = await buildExcelWorkbookBuffer([{ name: resource, headers, rows: rowsData }]);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="krn-trader-${resource}.xlsx"`);
      res.send(buf);
      return;
    }

    const csv = buildCsv(headers, rowsData);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="krn-trader-${resource}.csv"`);
    res.send(csv);
  } catch (err) {
    sendError(res, err, 'Export failed');
  }
});

// ---------- ADMIN USERS, ROLES & SECURITY ----------

router.get('/users', requirePermission('security:write'), async (_req, res) => {
  try {
    const [usersRows, rolesRows, permsRows] = await Promise.all([
      db
        .select({
          id: adminUsers.id,
          email: adminUsers.email,
          name: adminUsers.name,
          phone: adminUsers.phone,
          avatarUrl: adminUsers.avatarUrl,
          roleId: adminUsers.roleId,
          roleKey: adminRoles.key,
          roleName: adminRoles.name,
          status: adminUsers.status,
          twoFactorEnabled: adminUsers.twoFactorEnabled,
          lastLoginAt: adminUsers.lastLoginAt,
          createdAt: adminUsers.createdAt,
        })
        .from(adminUsers)
        .innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id))
        .orderBy(asc(adminUsers.id)),
      db.select().from(adminRoles).orderBy(asc(adminRoles.id)),
      db.select().from(adminPermissions).orderBy(asc(adminPermissions.module)),
    ]);
    res.json({ users: usersRows, roles: rolesRows, permissions: permsRows });
  } catch (err) {
    sendError(res, err, 'Failed to load admin users');
  }
});

router.post('/users', requirePermission('security:write'), async (req: AuthRequest, res) => {
  try {
    const data = z.object({
      email: z.string().email(),
      name: z.string().min(2).max(120),
      phone: z.string().max(40).optional().default(''),
      roleId: z.number().int().positive(),
    }).parse(req.body);
    const [created] = await db.insert(adminUsers).values({ ...data, email: data.email.toLowerCase(), status: 'active' }).returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'ADMIN_USER_INVITED',
      resourceType: 'admin_user',
      resourceId: String(created.id),
      metadata: { invitedEmail: created.email },
    });
    res.status(201).json({ user: created });
  } catch (err) {
    sendError(res, err, 'Failed to add administrator');
  }
});

router.put('/users/:id', requirePermission('security:write'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    const data = z.object({
      roleId: z.number().int().positive().optional(),
      status: z.enum(['active', 'suspended']).optional(),
      name: z.string().min(2).max(120).optional(),
    }).parse(req.body);
    const [updated] = await db.update(adminUsers).set({ ...data, updatedAt: new Date() }).where(eq(adminUsers.id, id)).returning();
    await logAudit({
      actorEmail: req.admin!.email,
      actorRole: req.admin!.roleKey,
      action: 'ADMIN_USER_UPDATED',
      resourceType: 'admin_user',
      resourceId: String(id),
      metadata: data,
    });
    res.json({ user: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update admin user');
  }
});

router.put('/roles/:id', requirePermission('security:write'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { permissions } = z.object({ permissions: z.array(z.string()) }).parse(req.body);
    const [updated] = await db.update(adminRoles).set({ permissions }).where(eq(adminRoles.id, id)).returning();
    res.json({ role: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update role permissions');
  }
});

router.get('/audit-logs', requirePermission('security:write'), async (_req, res) => {
  try {
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(auditLogs);
    const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
    res.json({ logs, total });
  } catch (err) {
    sendError(res, err, 'Failed to load audit logs');
  }
});

export { router as adminRouter, PUBLIC_UPLOADS_DIR, PRIVATE_PDFS_DIR };
