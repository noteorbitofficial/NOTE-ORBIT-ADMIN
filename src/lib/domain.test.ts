import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsv,
  buildSitemapXml,
  calculateOrderTotals,
  canDeliverOrder,
  computeDashboardKpis,
  evaluateCoupon,
  formatMoney,
  generateDownloadTokenPair,
  hasPermission,
  hashDownloadToken,
  isDownloadTokenValid,
  isSafeHttpUrl,
  paginate,
  renderTemplate,
  slugify,
  verifyHmacSignature,
} from './domain';

test('formatMoney formats INR and USD cleanly', () => {
  assert.equal(formatMoney(49900, 'INR'), '₹499');
  assert.equal(formatMoney(1999, 'USD'), '$19.99');
});

test('slugify normalizes titles', () => {
  assert.equal(slugify('Designing Distributed Systems! (2nd Ed.)'), 'designing-distributed-systems-2nd-ed');
});

test('evaluateCoupon enforces percentage, cap, minimum spend, expiry, and scoping', () => {
  const future = new Date(Date.now() + 86400_000);
  const past = new Date(Date.now() - 86400_000);
  const coupon = {
    code: 'SAVE20',
    discountType: 'percentage',
    discountValue: 20,
    minPurchaseCents: 50000,
    maxDiscountCents: 15000,
    startsAt: past,
    expiresAt: future,
    usageLimit: 100,
    perCustomerLimit: 1,
    usedCount: 5,
    categoryId: 1,
    ebookId: null,
    isActive: true,
  };
  const items = [{ ebookId: 1, categoryId: 1, unitPriceCents: 100000, quantity: 1 }];
  const res = evaluateCoupon(coupon, items, 0);
  assert.equal(res.valid, true);
  assert.equal(res.discountCents, 15000); // capped at 15000

  assert.equal(evaluateCoupon(coupon, items, 1).valid, false); // per-customer limit
  assert.equal(evaluateCoupon({ ...coupon, expiresAt: past }, items, 0).valid, false); // expired
  assert.equal(evaluateCoupon({ ...coupon, categoryId: 9 }, items, 0).valid, false); // wrong category
  assert.equal(
    evaluateCoupon(coupon, [{ ebookId: 1, categoryId: 1, unitPriceCents: 20000, quantity: 1 }], 0).valid,
    false,
  ); // below min purchase
});

test('calculateOrderTotals computes subtotal, capped discount, tax, and total', () => {
  const totals = calculateOrderTotals([{ unitPriceCents: 50000, quantity: 2 }], 10000, 18);
  assert.deepEqual(totals, {
    subtotalCents: 100000,
    discountCents: 10000,
    taxCents: 16200,
    totalCents: 106200,
  });
});

test('hasPermission honors wildcard and domain scopes', () => {
  assert.equal(hasPermission(['*'], 'security:write'), true);
  assert.equal(hasPermission(['orders:*'], 'orders:refund'), true);
  assert.equal(hasPermission(['orders:read'], 'payments:write'), false);
});

test('download token hashing and validation prevent revoked/expired/exhausted access', () => {
  const pair = generateDownloadTokenPair();
  assert.equal(hashDownloadToken(pair.rawToken), pair.tokenHash);
  const future = new Date(Date.now() + 3600_000);
  assert.equal(
    isDownloadTokenValid({ expiresAt: future, revokedAt: null, downloadsUsed: 2, maxDownloads: 5 }).valid,
    true,
  );
  assert.equal(
    isDownloadTokenValid({ expiresAt: future, revokedAt: new Date(), downloadsUsed: 0, maxDownloads: 5 }).valid,
    false,
  );
  assert.equal(
    isDownloadTokenValid({ expiresAt: new Date(Date.now() - 1000), revokedAt: null, downloadsUsed: 0, maxDownloads: 5 }).valid,
    false,
  );
  assert.equal(
    isDownloadTokenValid({ expiresAt: future, revokedAt: null, downloadsUsed: 5, maxDownloads: 5 }).valid,
    false,
  );
});

test('canDeliverOrder blocks delivery before verified successful payment', () => {
  assert.equal(canDeliverOrder({ status: 'pending', paymentStatus: 'pending' }), false);
  assert.equal(canDeliverOrder({ status: 'paid', paymentStatus: 'pending' }), false);
  assert.equal(canDeliverOrder({ status: 'paid', paymentStatus: 'successful' }), true);
  assert.equal(canDeliverOrder({ status: 'delivered', paymentStatus: 'successful' }), true);
});

test('verifyHmacSignature validates webhook signatures in constant time', async () => {
  const crypto = await import('node:crypto');
  const payload = JSON.stringify({ event: 'payment.captured', id: 'pay_123' });
  const secret = 'test-webhook-secret';
  const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  assert.equal(verifyHmacSignature(payload, validSig, secret), true);
  assert.equal(verifyHmacSignature(payload, 'deadbeef', secret), false);
});

test('renderTemplate substitutes dynamic merge tags', () => {
  const out = renderTemplate('Hi {{customer_name}}, order {{order_id}} for {{ebook_name}} ({{order_amount}}).', {
    customer_name: 'Aarav',
    order_id: 'NO-1042',
    ebook_name: 'Systems Design',
    order_amount: '₹799',
  });
  assert.equal(out, 'Hi Aarav, order NO-1042 for Systems Design (₹799).');
});

test('buildCsv neutralizes formula injection and escapes commas/quotes', () => {
  const csv = buildCsv(['Name', 'Note'], [['=CMD()', 'hello, "world"']]);
  assert.equal(csv, 'Name,Note\n\'=CMD(),"hello, ""world"""');
});

test('isSafeHttpUrl rejects javascript and data URLs', () => {
  assert.equal(isSafeHttpUrl('https://noteorbit.store/book'), true);
  assert.equal(isSafeHttpUrl('/pages/about'), true);
  assert.equal(isSafeHttpUrl('#catalog'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>'), false);
});

test('buildSitemapXml generates valid escaped XML', () => {
  const xml = buildSitemapXml('https://noteorbit.store/', { pages: ['about-us'], ebooks: ['systems-guide'] });
  assert.ok(xml.includes('<loc>https://noteorbit.store/pages/about-us</loc>'));
  assert.ok(xml.includes('<loc>https://noteorbit.store/ebooks/systems-guide</loc>'));
});

test('computeDashboardKpis derives exact metrics from records', () => {
  const now = new Date();
  const kpis = computeDashboardKpis({
    orders: [
      { status: 'delivered', paymentStatus: 'successful', deliveryStatus: 'delivered', totalCents: 50000, createdAt: now },
      { status: 'paid', paymentStatus: 'successful', deliveryStatus: 'pending', totalCents: 30000, createdAt: now },
      { status: 'refunded', paymentStatus: 'refunded', deliveryStatus: 'revoked', totalCents: 20000, createdAt: now },
      { status: 'pending', paymentStatus: 'pending', deliveryStatus: 'pending', totalCents: 40000, createdAt: now },
    ],
    payments: [{ status: 'successful' }, { status: 'successful' }, { status: 'failed' }],
    customersCount: 12,
    ebooks: [{ status: 'published' }, { status: 'draft' }],
    now,
  });
  assert.equal(kpis.totalRevenueCents, 80000);
  assert.equal(kpis.todaysRevenueCents, 80000);
  assert.equal(kpis.pendingDeliveries, 1);
  assert.equal(kpis.refundRequests, 1);
  assert.equal(kpis.conversionRate, 50);
  assert.equal(kpis.publishedEbooks, 1);
});

test('paginate bounds page numbers cleanly', () => {
  const res = paginate([1, 2, 3, 4, 5], 99, 2);
  assert.equal(res.page, 3);
  assert.equal(res.totalPages, 3);
  assert.deepEqual(res.items, [5]);
});

test('getEffectiveEbookPriceCents respects scheduled discount windows', async () => {
  const { getEffectiveEbookPriceCents } = await import('./domain');
  const now = new Date('2026-12-20T12:00:00Z');
  const past = new Date('2026-12-01T12:00:00Z');
  const future = new Date('2026-12-30T12:00:00Z');

  assert.equal(
    getEffectiveEbookPriceCents({ regularPriceCents: 99900, discountPriceCents: 49900, discountStartsAt: past, discountEndsAt: future }, now),
    49900,
  );
  assert.equal(
    getEffectiveEbookPriceCents({ regularPriceCents: 99900, discountPriceCents: 49900, discountStartsAt: future, discountEndsAt: null }, now),
    99900,
  );
  assert.equal(
    getEffectiveEbookPriceCents({ regularPriceCents: 99900, discountPriceCents: 49900, discountStartsAt: null, discountEndsAt: past }, now),
    99900,
  );
  assert.equal(
    getEffectiveEbookPriceCents({ regularPriceCents: 99900, discountPriceCents: null }, now),
    99900,
  );
});

test('evaluateCoupon enforces firstTimeOnly customer eligibility', () => {
  const coupon = {
    code: 'FIRST50',
    discountType: 'fixed',
    discountValue: 10000,
    minPurchaseCents: 0,
    maxDiscountCents: null,
    startsAt: null,
    expiresAt: null,
    usageLimit: null,
    perCustomerLimit: 1,
    firstTimeOnly: true,
    usedCount: 0,
    categoryId: null,
    ebookId: null,
    isActive: true,
  };
  const items = [{ ebookId: 1, categoryId: 1, unitPriceCents: 50000, quantity: 1 }];
  assert.equal(evaluateCoupon(coupon, items, 0, new Date(), 0).valid, true);
  assert.equal(evaluateCoupon(coupon, items, 0, new Date(), 1).valid, false);
});

test('verifyGatewayWebhookSignature supports Razorpay, Cashfree, and PhonePe formats', async () => {
  const crypto = await import('node:crypto');
  const { verifyGatewayWebhookSignature } = await import('./domain');
  const secret = 'gw_test_secret';

  // Razorpay hex HMAC
  const rzBody = JSON.stringify({ event: 'payment.captured' });
  const rzSig = crypto.createHmac('sha256', secret).update(rzBody).digest('hex');
  assert.equal(
    verifyGatewayWebhookSignature({ gateway: 'razorpay', rawBody: rzBody, headers: { 'x-razorpay-signature': rzSig }, secret }),
    true,
  );
  assert.equal(
    verifyGatewayWebhookSignature({ gateway: 'razorpay', rawBody: rzBody, headers: { 'x-razorpay-signature': 'wrong' }, secret }),
    false,
  );

  // Cashfree timestamp + rawBody base64 HMAC
  const ts = '1734700000';
  const cfSig = crypto.createHmac('sha256', secret).update(ts + rzBody).digest('base64');
  assert.equal(
    verifyGatewayWebhookSignature({
      gateway: 'cashfree',
      rawBody: rzBody,
      headers: { 'x-webhook-signature': cfSig, 'x-webhook-timestamp': ts },
      secret,
    }),
    true,
  );

  // PhonePe SHA-256 X-VERIFY
  const ppPayload = Buffer.from(rzBody).toString('base64');
  const ppBody = JSON.stringify({ response: ppPayload });
  const ppVerify = `${crypto.createHash('sha256').update(ppPayload + secret).digest('hex')}###1`;
  assert.equal(
    verifyGatewayWebhookSignature({ gateway: 'phonepe', rawBody: ppBody, headers: { 'x-verify': ppVerify }, secret, saltIndex: '1' }),
    true,
  );
});

test('affiliate commission, invoice numbers, and order transitions enforce business rules', async () => {
  const { computeAffiliateCommissionCents, generateInvoiceNumber, isValidOrderTransition } = await import('./domain');
  assert.equal(computeAffiliateCommissionCents(100000, '12.50'), 12500);
  assert.equal(generateInvoiceNumber(42, new Date('2026-12-20T00:00:00Z'), 'KRN-INV'), 'KRN-INV-202612-00042');
  assert.equal(isValidOrderTransition('pending', 'paid'), true);
  assert.equal(isValidOrderTransition('delivered', 'refunded'), true);
  assert.equal(isValidOrderTransition('refunded', 'paid'), false);
  assert.equal(isValidOrderTransition('cancelled', 'delivered'), false);
});

test('TOTP 2FA secret generation, code verification, backup hashing, and AES-256-GCM encryption', async () => {
  const {
    buildTotpUri,
    computeTotpCode,
    decryptSecret,
    encryptSecret,
    generateBackupCodes,
    generateTotpSecretBase32,
    hashBackupCode,
    verifyTotpCode,
  } = await import('./domain');
  const secret = generateTotpSecretBase32();
  const uri = buildTotpUri({ secret, email: 'admin@krntrader.store', issuer: 'KRN TRADER' });
  assert.ok(uri.startsWith('otpauth://totp/'));

  const now = 1766304000_000;
  const code = computeTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, now), true);
  assert.equal(verifyTotpCode(secret, code, now + 30_000), true); // ±1 step skew allowed
  assert.equal(verifyTotpCode(secret, '000000', now + 300_000), false);

  const enc = encryptSecret(secret);
  assert.notEqual(enc, secret);
  assert.equal(decryptSecret(enc), secret);

  const codes = generateBackupCodes(4);
  assert.equal(codes.length, 4);
  assert.equal(hashBackupCode(codes[0]), hashBackupCode(codes[0].toLowerCase()));
});

test('buildPeriodSalesBuckets aggregates daily, weekly, monthly, and yearly revenue', async () => {
  const { buildPeriodSalesBuckets } = await import('./domain');
  const now = new Date('2026-12-20T12:00:00Z');
  const sample = [
    { totalCents: 50000, paymentStatus: 'successful', status: 'delivered', createdAt: now },
    { totalCents: 20000, paymentStatus: 'pending', status: 'pending', createdAt: now },
  ];
  const daily = buildPeriodSalesBuckets(sample, 'daily', now);
  assert.equal(daily.length, 14);
  assert.equal(daily[daily.length - 1].revenueCents, 50000);
  assert.equal(buildPeriodSalesBuckets(sample, 'monthly', now).length, 12);
  assert.equal(buildPeriodSalesBuckets(sample, 'yearly', now).length, 3);
});

test('magic byte checks and suspicious login detection work accurately', async () => {
  const { isSuspiciousLoginPattern, isValidEpubMagicBytes, isValidPdfMagicBytes } = await import('./domain');
  assert.equal(isValidPdfMagicBytes(Buffer.from('%PDF-1.7\n...')), true);
  assert.equal(isValidPdfMagicBytes(Buffer.from('not a pdf')), false);
  assert.equal(isValidEpubMagicBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00])), true);
  assert.equal(isValidEpubMagicBytes(Buffer.from('fake epub')), false);
  assert.equal(isSuspiciousLoginPattern(4, 5), false);
  assert.equal(isSuspiciousLoginPattern(5, 5), true);
});

