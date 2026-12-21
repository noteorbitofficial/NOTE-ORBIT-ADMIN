import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { asc, desc, eq, and } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  banners,
  categories,
  coupons,
  couponUsage,
  customers,
  downloadTokens,
  ebooks,
  homepageSections,
  orderItems,
  orders,
  payments,
  paymentWebhookEvents,
  popups,
  promotionalOffers,
  reviews,
  seoSettings,
  upiQrConfigs,
  websitePages,
  websiteSettings,
} from './src/db/schema.ts';
import {
  buildSitemapXml,
  calculateOrderTotals,
  canDeliverOrder,
  evaluateCoupon,
  getEffectiveEbookPriceCents,
  hashDownloadToken,
  isDownloadTokenValid,
  verifyGatewayWebhookSignature,
} from './src/lib/domain.ts';
import { adminRouter, PRIVATE_PDFS_DIR, PUBLIC_UPLOADS_DIR } from './src/server/adminRoutes.ts';
import { deliverPaidOrder, getSettingValue, logAudit } from './src/server/services.ts';
import {
  finalizeVerifiedOrderPayment,
  recordDownloadLog,
  verifyPaymentWithGateway,
  watermarkPdfBuffer,
} from './src/server/advancedServices.ts';
import { evaluateIntegrationEnv, logSafeIntegrationStartupSummary } from './src/server/envConfig.ts';
import { sql } from 'drizzle-orm';

const app = express();
const PORT = Number(process.env['PORT'] || 3000);

app.set('trust proxy', 1);

// Basic security headers (never set X-Frame-Options because AI Studio previews in an iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Preserve rawBody for HMAC webhook signature verification
app.use(
  express.json({
    limit: '4mb',
    verify: (req: Request & { rawBody?: string }, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  }),
);

// Public uploaded media assets (never serves private PDFs)
app.use('/uploads', express.static(PUBLIC_UPLOADS_DIR, { dotfiles: 'deny', index: false }));

// ---------- DYNAMIC SEO ROUTES ----------

app.get('/sitemap.xml', async (req, res) => {
  try {
    const baseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
    const [pubPages, pubBooks] = await Promise.all([
      db.select({ slug: websitePages.slug }).from(websitePages).where(eq(websitePages.status, 'published')),
      db.select({ slug: ebooks.slug }).from(ebooks).where(eq(ebooks.status, 'published')),
    ]);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(buildSitemapXml(baseUrl, { pages: pubPages.map((p) => p.slug), ebooks: pubBooks.map((b) => b.slug) }));
  } catch (err) {
    console.error('Sitemap error:', err);
    res.status(500).send('Error generating sitemap');
  }
});

app.get('/robots.txt', async (_req, res) => {
  try {
    const [globalSeo] = await db.select().from(seoSettings).where(eq(seoSettings.targetKey, 'global')).limit(1);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(globalSeo?.robotsTxt || 'User-agent: *\nAllow: /\nDisallow: /api/admin/');
  } catch {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send('User-agent: *\nAllow: /\nDisallow: /api/admin/');
  }
});

// ---------- PUBLIC STOREFRONT API ----------

app.get('/api/storefront', async (_req, res) => {
  try {
    const [
      pubEbooks,
      visCategories,
      activeBanners,
      activePopups,
      activeOffers,
      approvedReviews,
      pubPages,
      sections,
      settingsRows,
      qrRows,
    ] = await Promise.all([
      db
        .select({
          id: ebooks.id,
          title: ebooks.title,
          slug: ebooks.slug,
          subtitle: ebooks.subtitle,
          description: ebooks.description,
          authorName: ebooks.authorName,
          authorBio: ebooks.authorBio,
          isbn: ebooks.isbn,
          categoryId: ebooks.categoryId,
          regularPriceCents: ebooks.regularPriceCents,
          discountPriceCents: ebooks.discountPriceCents,
          discountStartsAt: ebooks.discountStartsAt,
          discountEndsAt: ebooks.discountEndsAt,
          coverUrl: ebooks.coverUrl,
          bannerUrl: ebooks.bannerUrl,
          sampleExcerpt: ebooks.sampleExcerpt,
          pageCount: ebooks.pageCount,
          tags: ebooks.tags,
          seoTitle: ebooks.seoTitle,
          seoDescription: ebooks.seoDescription,
          isFeatured: ebooks.isFeatured,
          isBestseller: ebooks.isBestseller,
          isAvailable: ebooks.isAvailable,
          stockRemaining: ebooks.stockRemaining,
          ratingAvg: ebooks.ratingAvg,
          ratingCount: ebooks.ratingCount,
          totalSales: ebooks.totalSales,
        })
        .from(ebooks)
        .where(eq(ebooks.status, 'published'))
        .orderBy(desc(ebooks.isFeatured), desc(ebooks.totalSales)),
      db.select().from(categories).where(eq(categories.isVisible, true)).orderBy(asc(categories.sortOrder)),
      db.select().from(banners).where(eq(banners.isActive, true)).orderBy(asc(banners.sortOrder)),
      db.select().from(popups).where(eq(popups.isActive, true)),
      db.select().from(promotionalOffers).where(eq(promotionalOffers.isActive, true)),
      db.select().from(reviews).where(eq(reviews.status, 'approved')).orderBy(desc(reviews.isFeatured), desc(reviews.createdAt)),
      db.select().from(websitePages).where(eq(websitePages.status, 'published')).orderBy(asc(websitePages.title)),
      db.select().from(homepageSections).where(eq(homepageSections.isEnabled, true)).orderBy(asc(homepageSections.sortOrder)),
      db.select().from(websiteSettings),
      db.select().from(upiQrConfigs).where(eq(upiQrConfigs.isEnabled, true)).orderBy(desc(upiQrConfigs.isDefault)),
    ]);

    const now = new Date();
    const enrichedEbooks = pubEbooks.map((b) => ({
      ...b,
      effectivePriceCents: getEffectiveEbookPriceCents(b, now),
    }));

    const settings: Record<string, Record<string, unknown>> = {};
    const publicKeys = new Set(['general', 'branding', 'logos', 'header_footer', 'theme']);
    for (const r of settingsRows) {
      if (publicKeys.has(r.key)) settings[r.key] = r.value;
    }

    res.json({
      ebooks: enrichedEbooks,
      categories: visCategories,
      banners: activeBanners,
      popups: activePopups,
      offers: activeOffers.filter((o) => {
        if (o.startsAt && new Date(o.startsAt) > now) return false;
        if (o.expiresAt && new Date(o.expiresAt) < now) return false;
        return true;
      }),
      reviews: approvedReviews,
      pages: pubPages,
      homepageSections: sections,
      settings,
      upiQr: qrRows[0] ?? null,
    });
  } catch (err) {
    console.error('Storefront load failed:', err);
    res.status(500).json({ error: 'Unable to load storefront catalog.' });
  }
});

app.post('/api/storefront/coupons/validate', async (req, res) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(40),
      ebookIds: z.array(z.number().int().positive()).min(1),
      customerEmail: z.string().email().optional(),
    });
    const { code, ebookIds, customerEmail } = schema.parse(req.body);
    const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code.trim().toUpperCase())).limit(1);
    if (!coupon) {
      res.status(404).json({ valid: false, discountCents: 0, reason: 'Coupon code not found.' });
      return;
    }
    const books = await db.select().from(ebooks).where(eq(ebooks.status, 'published'));
    const selected = books.filter((b) => ebookIds.includes(b.id));
    const now = new Date();
    const items = selected.map((b) => ({
      ebookId: b.id,
      categoryId: b.categoryId,
      unitPriceCents: getEffectiveEbookPriceCents(b, now),
      quantity: 1,
    }));

    let usageCount = 0;
    let paidOrdersCount = 0;
    if (customerEmail) {
      const [cust] = await db.select().from(customers).where(eq(customers.email, customerEmail.toLowerCase())).limit(1);
      if (cust) {
        const [{ used }] = await db
          .select({ used: sql<number>`count(*)::int` })
          .from(couponUsage)
          .where(and(eq(couponUsage.couponId, coupon.id), eq(couponUsage.customerId, cust.id)));
        usageCount = used;
        const [{ paid }] = await db
          .select({ paid: sql<number>`count(*)::int` })
          .from(orders)
          .where(and(eq(orders.customerId, cust.id), eq(orders.paymentStatus, 'successful')));
        paidOrdersCount = paid;
      }
    }

    res.json(evaluateCoupon(coupon, items, usageCount, now, paidOrdersCount));
  } catch (err) {
    console.error('Coupon validate error:', err);
    res.status(400).json({ valid: false, discountCents: 0, reason: 'Invalid coupon request.' });
  }
});

/**
 * Public checkout creates a PENDING order and payment record strictly from
 * database prices. Never marks an order as paid or triggers eBook delivery.
 */
app.post('/api/storefront/checkout', async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(120),
      email: z.string().email(),
      phone: z.string().max(40).optional().default(''),
      whatsappOptIn: z.boolean().optional().default(false),
      ebookIds: z.array(z.number().int().positive()).min(1).max(20),
      paymentMethod: z.enum(['razorpay', 'cashfree', 'phonepe', 'upi_qr']).default('razorpay'),
      couponCode: z.string().max(40).optional().default(''),
      referralCode: z.string().max(40).optional().default(''),
      idempotencyKey: z.string().max(120).optional(),
      utrReference: z.string().max(80).optional().default(''),
    });
    const data = schema.parse(req.body);
    const headerIdem = String(req.headers['x-idempotency-key'] || '').trim();
    const idempotencyKey = (data.idempotencyKey || headerIdem || '').slice(0, 120) || null;

    if (idempotencyKey) {
      const [existing] = await db.select().from(orders).where(eq(orders.idempotencyKey, idempotencyKey)).limit(1);
      if (existing) {
        res.status(200).json({
          orderNumber: existing.orderNumber,
          status: existing.status,
          paymentStatus: existing.paymentStatus,
          totalCents: existing.totalCents,
          currency: existing.currency,
          duplicatePrevented: true,
          message: 'Existing order returned for this idempotency key.',
        });
        return;
      }
    }

    const emailLower = data.email.toLowerCase();
    const [existingCustomer] = await db.select().from(customers).where(eq(customers.email, emailLower)).limit(1);
    if (existingCustomer && (existingCustomer.status === 'blocked' || existingCustomer.status === 'suspended')) {
      res.status(403).json({ error: 'This customer account is currently restricted from placing orders.' });
      return;
    }

    const allPublished = await db.select().from(ebooks).where(and(eq(ebooks.status, 'published'), eq(ebooks.isAvailable, true)));
    const uniqueIds = Array.from(new Set(data.ebookIds));
    const selected = allPublished.filter((b) => uniqueIds.includes(b.id));
    if (selected.length === 0) {
      res.status(400).json({ error: 'Selected eBooks are unavailable.' });
      return;
    }

    const outOfStock = selected.find((b) => b.stockRemaining !== null && b.stockRemaining <= 0);
    if (outOfStock) {
      res.status(409).json({ error: `"${outOfStock.title}" is currently out of digital stock.` });
      return;
    }

    const now = new Date();
    const items = selected.map((b) => ({
      ebookId: b.id,
      categoryId: b.categoryId,
      titleSnapshot: b.title,
      unitPriceCents: getEffectiveEbookPriceCents(b, now),
      quantity: 1,
    }));

    const general = await getSettingValue('general', { taxPercent: 18, currency: 'INR' });

    const createdOrder = await db.transaction(async (tx) => {
      const [customer] = await tx
        .insert(customers)
        .values({
          name: data.name,
          email: emailLower,
          phone: data.phone,
          whatsappOptIn: data.whatsappOptIn,
        })
        .onConflictDoUpdate({
          target: customers.email,
          set: {
            name: data.name,
            phone: data.phone || undefined,
            whatsappOptIn: data.whatsappOptIn,
            updatedAt: new Date(),
          },
        })
        .returning();

      let appliedCouponId: number | null = null;
      let discountCents = 0;
      if (data.couponCode.trim()) {
        const [coupon] = await tx.select().from(coupons).where(eq(coupons.code, data.couponCode.trim().toUpperCase())).limit(1);
        if (coupon) {
          const [{ used }] = await tx
            .select({ used: sql<number>`count(*)::int` })
            .from(couponUsage)
            .where(and(eq(couponUsage.couponId, coupon.id), eq(couponUsage.customerId, customer.id)));
          const [{ paid }] = await tx
            .select({ paid: sql<number>`count(*)::int` })
            .from(orders)
            .where(and(eq(orders.customerId, customer.id), eq(orders.paymentStatus, 'successful')));
          const evalRes = evaluateCoupon(coupon, items, used, now, paid);
          if (evalRes.valid) {
            appliedCouponId = coupon.id;
            discountCents = evalRes.discountCents;
          }
        }
      }

      const totals = calculateOrderTotals(items, discountCents, Number(general.taxPercent ?? 18));
      const orderNumber = `KRN-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;

      const [order] = await tx
        .insert(orders)
        .values({
          orderNumber,
          customerId: customer.id,
          status: 'pending',
          subtotalCents: totals.subtotalCents,
          discountCents: totals.discountCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          currency: String(general.currency || 'INR'),
          couponId: appliedCouponId,
          referralCode: data.referralCode.trim().toUpperCase(),
          idempotencyKey,
          paymentMethod: data.paymentMethod,
          paymentStatus: 'pending',
          deliveryStatus: 'pending',
          notes:
            data.paymentMethod === 'upi_qr'
              ? 'Manual UPI QR submitted. Remains pending until verified server-side.'
              : 'Awaiting verified payment gateway confirmation.',
        })
        .returning();

      for (const item of items) {
        await tx.insert(orderItems).values({
          orderId: order.id,
          ebookId: item.ebookId,
          titleSnapshot: item.titleSnapshot,
          unitPriceCents: item.unitPriceCents,
          quantity: item.quantity,
        });
      }

      if (appliedCouponId && discountCents > 0) {
        await tx.insert(couponUsage).values({
          couponId: appliedCouponId,
          orderId: order.id,
          customerId: customer.id,
          discountAppliedCents: discountCents,
        });
      }

      await tx.insert(payments).values({
        transactionId: `TXN_${data.paymentMethod.toUpperCase()}_${Date.now()}_${order.id}`,
        orderId: order.id,
        customerId: customer.id,
        amountCents: totals.totalCents,
        currency: String(general.currency || 'INR'),
        method: data.paymentMethod === 'upi_qr' ? 'upi_qr' : 'upi',
        gateway: data.paymentMethod,
        utrReference: data.utrReference.slice(0, 80),
        status: 'pending',
        verifiedByWebhook: false,
        gatewayResponse: { note: 'Initiated at storefront checkout; awaiting server-side verification.' },
      });

      return order;
    });

    res.status(201).json({
      orderNumber: createdOrder.orderNumber,
      status: createdOrder.status,
      paymentStatus: createdOrder.paymentStatus,
      totalCents: createdOrder.totalCents,
      currency: createdOrder.currency,
      message:
        data.paymentMethod === 'upi_qr'
          ? 'Order recorded as Pending Verification. eBooks are delivered only after independent payment confirmation.'
          : 'Order initiated. Once the payment gateway confirms your transaction server-side or via webhook, your secure download link will be delivered automatically.',
    });
  } catch (err) {
    console.error('Checkout error:', err);
    res.status(400).json({ error: 'Unable to create checkout order. Please verify your details.' });
  }
});

/**
 * Trusted server-side payment verification endpoint.
 * NEVER trusts a frontend "success" boolean — always queries/verifies against
 * the configured payment gateway API and signature before delivering eBooks.
 */
app.post('/api/storefront/payments/verify', async (req, res) => {
  try {
    const schema = z.object({
      orderNumber: z.string().min(3).max(60),
      gateway: z.enum(['razorpay', 'cashfree', 'phonepe']),
      gatewayOrderId: z.string().max(120).optional(),
      gatewayPaymentId: z.string().max(120).optional(),
      signature: z.string().max(256).optional(),
    });
    const data = schema.parse(req.body);
    const [order] = await db.select().from(orders).where(eq(orders.orderNumber, data.orderNumber)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.paymentStatus === 'successful') {
      res.json({ verified: true, alreadyPaid: true, orderNumber: order.orderNumber, invoiceNumber: order.invoiceNumber });
      return;
    }

    const result = await verifyPaymentWithGateway({
      gateway: data.gateway,
      gatewayOrderId: data.gatewayOrderId,
      gatewayPaymentId: data.gatewayPaymentId,
      expectedAmountCents: order.totalCents,
      signature: data.signature,
    });

    if (!result.verified) {
      await db
        .update(payments)
        .set({
          gatewayOrderId: data.gatewayOrderId ?? '',
          gatewayResponse: result.rawResponse,
          updatedAt: new Date(),
        })
        .where(eq(payments.orderId, order.id));
      res.status(result.status === 'credentials_required' || result.status === 'mock_disabled' ? 503 : 400).json({
        verified: false,
        status: result.status,
        error: result.error ?? 'Payment could not be verified.',
      });
      return;
    }

    const baseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
    const finalized = await finalizeVerifiedOrderPayment({
      orderId: order.id,
      baseUrl,
      source: 'gateway_verify',
      actorEmail: `gateway:${data.gateway}`,
      actorRole: 'system',
      gatewayPaymentId: data.gatewayPaymentId,
    });

    res.json({
      verified: true,
      orderNumber: order.orderNumber,
      invoiceNumber: finalized.invoiceNumber,
      delivery: finalized.delivery,
    });
  } catch (err) {
    console.error('Payment verify error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to verify payment.' });
  }
});

app.post('/api/storefront/reviews', async (req, res) => {
  try {
    const schema = z.object({
      ebookId: z.number().int().positive(),
      authorName: z.string().min(2).max(120),
      rating: z.number().int().min(1).max(5),
      title: z.string().max(160).optional().default(''),
      body: z.string().min(5).max(1500),
    });
    const data = schema.parse(req.body);
    await db.insert(reviews).values({ ...data, status: 'pending', isFeatured: false });
    res.status(201).json({ submitted: true, message: 'Thank you! Your review is pending moderator approval.' });
  } catch {
    res.status(400).json({ error: 'Please complete all review fields.' });
  }
});

// ---------- SERVER-SIDE IDEMPOTENT PAYMENT WEBHOOKS ----------

app.post('/api/webhooks/payments/:gateway', async (req: Request & { rawBody?: string }, res: Response) => {
  const gateway = req.params.gateway;
  const env = evaluateIntegrationEnv();
  const secretMap: Record<string, string | null> = {
    razorpay: env.razorpay.webhookSecret,
    cashfree: env.cashfree.webhookSecret,
    phonepe: env.phonepe.saltKey,
    custom: env.customGateway.secret,
  };
  const secret = secretMap[gateway];
  if (!secret) {
    res.status(503).json({
      status: 'mock_disabled',
      error: `Webhook verification for ${gateway} is in mock_disabled mode (missing or dummy placeholder secret).`,
    });
    return;
  }

  const rawBody = req.rawBody ?? '';
  const valid = verifyGatewayWebhookSignature({
    gateway,
    rawBody,
    headers: req.headers,
    secret,
    saltIndex: env.phonepe.saltIndex,
  });

  const body = req.body ?? {};
  const idempotencyKey = String(
    req.headers['x-event-id'] ||
      req.headers['x-razorpay-event-id'] ||
      body.event_id ||
      body.id ||
      `${gateway}_${Date.now()}`,
  );

  try {
    const [existingEvent] = await db
      .select()
      .from(paymentWebhookEvents)
      .where(eq(paymentWebhookEvents.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existingEvent) {
      res.status(200).json({ status: 'duplicate_ignored', idempotencyKey });
      return;
    }

    await db.insert(paymentWebhookEvents).values({
      idempotencyKey,
      gateway,
      eventType: String(body.event ?? body.type ?? 'unknown'),
      payload: typeof body === 'object' ? body : {},
      signatureValid: valid,
      processed: false,
    });

    if (!valid) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const orderNumber = String(
      body.order_number ??
        body.data?.order?.order_id ??
        body.payload?.payment?.entity?.notes?.order_number ??
        '',
    );
    const gatewayPaymentId = String(
      body.payload?.payment?.entity?.id ?? body.data?.payment?.cf_payment_id ?? body.payment_id ?? '',
    );
    const eventType = String(body.event ?? body.type ?? '');

    if (
      orderNumber &&
      (eventType === 'payment.captured' || eventType === 'PAYMENT_SUCCESS' || eventType === 'PAYMENT_SUCCESS_WEBHOOK')
    ) {
      const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).limit(1);
      if (order && order.paymentStatus !== 'successful') {
        const baseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
        await finalizeVerifiedOrderPayment({
          orderId: order.id,
          baseUrl,
          source: 'webhook',
          actorEmail: `webhook:${gateway}`,
          actorRole: 'system',
          gatewayPaymentId: gatewayPaymentId || undefined,
        });
      }
    } else if (orderNumber && (eventType === 'payment.failed' || eventType === 'PAYMENT_FAILED_WEBHOOK')) {
      const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).limit(1);
      if (order && order.paymentStatus === 'pending') {
        await db.update(orders).set({ status: 'failed', paymentStatus: 'failed', updatedAt: new Date() }).where(eq(orders.id, order.id));
        await db.update(payments).set({ status: 'failed', gatewayResponse: body, updatedAt: new Date() }).where(eq(payments.orderId, order.id));
      }
    }

    await db
      .update(paymentWebhookEvents)
      .set({ processed: true })
      .where(eq(paymentWebhookEvents.idempotencyKey, idempotencyKey));

    res.status(200).json({ status: 'processed', idempotencyKey });
  } catch (err) {
    console.error('Webhook processing error:', err);
    res.status(500).json({ error: 'Webhook processing failed.' });
  }
});

// ---------- SECURE TIME-LIMITED PRIVATE PDF / EPUB DOWNLOAD WITH WATERMARKING ----------

app.get('/api/downloads/:rawToken', async (req, res) => {
  const format = String(req.query.format ?? 'pdf').toLowerCase() === 'epub' ? 'epub' : 'pdf';
  const ip = String(req.ip || req.headers['x-forwarded-for'] || '');
  const ua = String(req.headers['user-agent'] || '');

  try {
    const rawToken = req.params.rawToken;
    if (!rawToken || rawToken.length < 12) {
      await recordDownloadLog({ fileFormat: format, status: 'denied', reason: 'invalid_token_format', ipAddress: ip, userAgent: ua });
      res.status(400).json({ error: 'Invalid download token.' });
      return;
    }
    const tokenHash = hashDownloadToken(rawToken);
    const [token] = await db
      .select()
      .from(downloadTokens)
      .where(eq(downloadTokens.tokenHash, tokenHash))
      .limit(1);

    if (!token) {
      await recordDownloadLog({ fileFormat: format, status: 'denied', reason: 'token_not_found', ipAddress: ip, userAgent: ua });
      res.status(404).json({ error: 'Download link not found.' });
      return;
    }
    const check = isDownloadTokenValid(token);
    if (!check.valid) {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: check.reason ?? 'token_invalid',
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(403).json({ error: check.reason });
      return;
    }

    const [customer] = await db.select().from(customers).where(eq(customers.id, token.customerId)).limit(1);
    if (customer && customer.status === 'blocked') {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: 'customer_blocked',
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(403).json({ error: 'Download access suspended for this account.' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, token.orderId)).limit(1);
    if (!order || !canDeliverOrder(order)) {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: 'order_not_paid',
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(403).json({ error: 'Order payment is not verified.' });
      return;
    }

    const [book] = await db.select().from(ebooks).where(eq(ebooks.id, token.ebookId)).limit(1);
    const storageKey = format === 'epub' ? book?.epubStorageKey : book?.pdfStorageKey;
    const origName = format === 'epub' ? book?.epubOriginalName : book?.pdfOriginalName;

    if (!book || !storageKey) {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: `${format}_not_attached`,
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(404).json({ error: `eBook ${format.toUpperCase()} file is not yet attached.` });
      return;
    }

    const fileName = path.basename(storageKey);
    const resolved = path.resolve(PRIVATE_PDFS_DIR, fileName);
    if (!resolved.startsWith(PRIVATE_PDFS_DIR + path.sep) || !fs.existsSync(resolved)) {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: 'file_missing_in_storage',
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(404).json({ error: `Original ${format.toUpperCase()} file is awaiting upload in private storage.` });
      return;
    }

    // Atomic conditional increment prevents concurrent bypass of download limits
    const updatedToken = await db
      .update(downloadTokens)
      .set({
        downloadsUsed: sql`${downloadTokens.downloadsUsed} + 1`,
        lastDownloadedAt: new Date(),
      })
      .where(and(eq(downloadTokens.id, token.id), sql`${downloadTokens.downloadsUsed} < ${downloadTokens.maxDownloads}`))
      .returning();

    if (updatedToken.length === 0) {
      await recordDownloadLog({
        tokenId: token.id,
        orderId: token.orderId,
        ebookId: token.ebookId,
        customerId: token.customerId,
        fileFormat: format,
        status: 'denied',
        reason: 'download_limit_reached',
        ipAddress: ip,
        userAgent: ua,
      });
      res.status(403).json({ error: 'Maximum download limit reached.' });
      return;
    }

    const rawBytes = fs.readFileSync(resolved);
    let outputBytes: Buffer = rawBytes;
    let watermarked = false;

    if (format === 'pdf' && customer) {
      const general = await getSettingValue('general', { businessName: 'KRN TRADER', siteName: 'KRN TRADER' });
      const wm = await watermarkPdfBuffer(rawBytes, {
        customerName: customer.name,
        customerEmail: customer.email,
        orderNumber: order.orderNumber,
        businessName: String(general.businessName || general.siteName || 'KRN TRADER'),
      });
      outputBytes = wm.buffer;
      watermarked = wm.watermarked;
    }

    await recordDownloadLog({
      tokenId: token.id,
      orderId: token.orderId,
      ebookId: token.ebookId,
      customerId: token.customerId,
      fileFormat: format,
      status: 'allowed',
      watermarked,
      ipAddress: ip,
      userAgent: ua,
    });

    const downloadFilename = (origName || `${book.slug}.${format}`).replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', format === 'epub' ? 'application/epub+zip' : 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(outputBytes);
  } catch (err) {
    console.error('Secure download error:', err);
    res.status(500).json({ error: 'Unable to fulfill download request.' });
  }
});

// ---------- MOUNT ADMIN ROUTER ----------

app.use('/api/admin', adminRouter);

// ---------- FRONTEND (VITE DEV OR PROD DIST) ----------

async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KRN TRADER / NOTEORBIT server running on http://0.0.0.0:${PORT}`);
    logSafeIntegrationStartupSummary();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
