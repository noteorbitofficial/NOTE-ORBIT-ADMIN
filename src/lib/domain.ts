import crypto from 'node:crypto';

export const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function formatMoney(cents: number, currency = 'INR'): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const value = cents / 100;
  return `${symbol}${value.toLocaleString('en-IN', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export interface CouponCandidate {
  code: string;
  discountType: 'percentage' | 'fixed' | string;
  discountValue: number;
  minPurchaseCents: number;
  maxDiscountCents: number | null;
  startsAt: Date | string | null;
  expiresAt: Date | string | null;
  usageLimit: number | null;
  perCustomerLimit: number;
  firstTimeOnly?: boolean;
  usedCount: number;
  categoryId: number | null;
  ebookId: number | null;
  isActive: boolean;
}

export interface CartItemForCoupon {
  ebookId: number;
  categoryId: number | null;
  unitPriceCents: number;
  quantity: number;
}

export function evaluateCoupon(
  coupon: CouponCandidate,
  items: CartItemForCoupon[],
  customerUsageCount = 0,
  now: Date = new Date(),
  customerPaidOrdersCount = 0,
): { valid: boolean; discountCents: number; reason?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountCents: 0, reason: 'Coupon is inactive.' };
  }
  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now.getTime()) {
    return { valid: false, discountCents: 0, reason: 'Coupon is not yet active.' };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now.getTime()) {
    return { valid: false, discountCents: 0, reason: 'Coupon has expired.' };
  }
  if (coupon.firstTimeOnly && customerPaidOrdersCount > 0) {
    return { valid: false, discountCents: 0, reason: 'This coupon is valid only for first-time customers.' };
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountCents: 0, reason: 'Coupon usage limit reached.' };
  }
  if (customerUsageCount >= coupon.perCustomerLimit) {
    return { valid: false, discountCents: 0, reason: 'Per-customer coupon limit reached.' };
  }

  const eligibleItems = items.filter((item) => {
    if (coupon.ebookId !== null && item.ebookId !== coupon.ebookId) return false;
    if (coupon.categoryId !== null && item.categoryId !== coupon.categoryId) return false;
    return true;
  });

  if (eligibleItems.length === 0) {
    return { valid: false, discountCents: 0, reason: 'Coupon does not apply to selected eBooks.' };
  }

  const totalSubtotal = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  const eligibleSubtotal = eligibleItems.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);

  if (totalSubtotal < coupon.minPurchaseCents) {
    return {
      valid: false,
      discountCents: 0,
      reason: `Minimum purchase of ${formatMoney(coupon.minPurchaseCents)} required.`,
    };
  }

  let rawDiscount = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    rawDiscount = Math.round((eligibleSubtotal * pct) / 100);
  } else {
    rawDiscount = Math.max(0, coupon.discountValue);
  }

  if (coupon.maxDiscountCents !== null) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscountCents);
  }

  const discountCents = Math.min(rawDiscount, eligibleSubtotal);
  return { valid: true, discountCents };
}

export function calculateOrderTotals(
  items: { unitPriceCents: number; quantity: number }[],
  discountCents: number,
  taxPercent: number,
): { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number } {
  const subtotalCents = items.reduce((sum, i) => sum + Math.max(0, i.unitPriceCents) * Math.max(1, i.quantity), 0);
  const safeDiscount = Math.min(Math.max(0, discountCents), subtotalCents);
  const taxable = Math.max(0, subtotalCents - safeDiscount);
  const safeTaxPct = Math.min(100, Math.max(0, taxPercent));
  const taxCents = Math.round((taxable * safeTaxPct) / 100);
  return {
    subtotalCents,
    discountCents: safeDiscount,
    taxCents,
    totalCents: taxable + taxCents,
  };
}

export function hasPermission(rolePermissions: string[], requiredPermission: string): boolean {
  if (rolePermissions.includes('*')) return true;
  if (rolePermissions.includes(requiredPermission)) return true;
  const [domain] = requiredPermission.split(':');
  return rolePermissions.includes(`${domain}:*`);
}

export function hashDownloadToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateDownloadTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  return { rawToken, tokenHash: hashDownloadToken(rawToken) };
}

export function canDeliverOrder(order: { status: string; paymentStatus: string }): boolean {
  return order.paymentStatus === 'successful' && (order.status === 'paid' || order.status === 'delivered');
}

export function isDownloadTokenValid(
  token: {
    expiresAt: Date | string;
    revokedAt: Date | string | null;
    downloadsUsed: number;
    maxDownloads: number;
  },
  now: Date = new Date(),
): { valid: boolean; reason?: string } {
  if (token.revokedAt) return { valid: false, reason: 'Download link has been revoked.' };
  if (new Date(token.expiresAt).getTime() <= now.getTime()) {
    return { valid: false, reason: 'Download link has expired.' };
  }
  if (token.downloadsUsed >= token.maxDownloads) {
    return { valid: false, reason: 'Maximum download limit reached.' };
  }
  return { valid: true };
}

export function verifyHmacSignature(payload: string, signature: string, secret: string): boolean {
  if (!payload || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function renderTemplate(template: string, variables: Record<string, string | number>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = variables[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\n');
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (url.startsWith('#')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildSitemapXml(baseUrl: string, slugs: { pages: string[]; ebooks: string[] }): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const urls = [
    `${cleanBase}/`,
    ...slugs.pages.map((s) => `${cleanBase}/pages/${encodeURIComponent(s)}`),
    ...slugs.ebooks.map((s) => `${cleanBase}/ebooks/${encodeURIComponent(s)}`),
  ];
  const entries = urls
    .map((loc) => `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <changefreq>weekly</changefreq>\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function computeDashboardKpis(params: {
  orders: { status: string; paymentStatus: string; deliveryStatus: string; totalCents: number; createdAt: Date | string }[];
  payments: { status: string }[];
  customersCount: number;
  ebooks: { status: string }[];
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const paidOrders = params.orders.filter(
    (o) => o.paymentStatus === 'successful' || o.status === 'paid' || o.status === 'delivered',
  );
  const totalRevenueCents = paidOrders.reduce((s, o) => s + o.totalCents, 0);
  const todaysOrders = params.orders.filter((o) => new Date(o.createdAt).getTime() >= startOfToday);
  const todaysRevenueCents = paidOrders
    .filter((o) => new Date(o.createdAt).getTime() >= startOfToday)
    .reduce((s, o) => s + o.totalCents, 0);

  const successfulPayments = params.payments.filter((p) => p.status === 'successful').length;
  const failedPayments = params.payments.filter((p) => p.status === 'failed').length;
  const publishedEbooks = params.ebooks.filter((e) => e.status === 'published').length;
  const pendingDeliveries = params.orders.filter(
    (o) => o.paymentStatus === 'successful' && o.deliveryStatus === 'pending',
  ).length;
  const refundRequests = params.orders.filter((o) => o.status === 'refunded').length;
  const conversionRate =
    params.orders.length > 0 ? Number(((paidOrders.length / params.orders.length) * 100).toFixed(1)) : 0;

  return {
    totalRevenueCents,
    todaysRevenueCents,
    totalOrders: params.orders.length,
    todaysOrders: todaysOrders.length,
    successfulPayments,
    failedPayments,
    totalCustomers: params.customersCount,
    totalEbooks: params.ebooks.length,
    publishedEbooks,
    pendingDeliveries,
    refundRequests,
    conversionRate,
  };
}

export function paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; total: number; page: number; totalPages: number } {
  const safeSize = Math.max(1, Math.min(100, pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, page));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    total,
    page: safePage,
    totalPages,
  };
}

// ---------- SCHEDULED DISCOUNTS, INVOICES, AFFILIATES & ORDER TRANSITIONS ----------

export function getEffectiveEbookPriceCents(
  ebook: {
    regularPriceCents: number;
    discountPriceCents: number | null;
    discountStartsAt?: Date | string | null;
    discountEndsAt?: Date | string | null;
  },
  now: Date = new Date(),
): number {
  if (ebook.discountPriceCents === null || ebook.discountPriceCents === undefined) {
    return Math.max(0, ebook.regularPriceCents);
  }
  const nowMs = now.getTime();
  if (ebook.discountStartsAt && new Date(ebook.discountStartsAt).getTime() > nowMs) {
    return Math.max(0, ebook.regularPriceCents);
  }
  if (ebook.discountEndsAt && new Date(ebook.discountEndsAt).getTime() < nowMs) {
    return Math.max(0, ebook.regularPriceCents);
  }
  return Math.max(0, Math.min(ebook.regularPriceCents, ebook.discountPriceCents));
}

export function computeAffiliateCommissionCents(orderTotalCents: number, commissionPercent: number | string): number {
  const pct = Number(commissionPercent);
  if (!Number.isFinite(pct) || pct <= 0 || orderTotalCents <= 0) return 0;
  const clamped = Math.min(100, pct);
  return Math.round((orderTotalCents * clamped) / 100);
}

export function generateInvoiceNumber(orderId: number, date: Date = new Date(), prefix = 'KRN-INV'): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${prefix}-${y}${m}-${String(orderId).padStart(5, '0')}`;
}

const ALLOWED_ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ['processing', 'paid', 'failed', 'cancelled'],
  processing: ['paid', 'failed', 'cancelled'],
  paid: ['delivered', 'refunded'],
  delivered: ['refunded'],
  failed: ['pending', 'cancelled'],
  cancelled: [],
  refunded: [],
};

export function isValidOrderTransition(fromStatus: string, toStatus: string): boolean {
  if (fromStatus === toStatus) return true;
  return (ALLOWED_ORDER_TRANSITIONS[fromStatus] ?? []).includes(toStatus);
}

export function isSuspiciousLoginPattern(recentFailuresCount: number, threshold = 5): boolean {
  return recentFailuresCount >= threshold;
}

// ---------- MULTI-GATEWAY WEBHOOK VERIFICATION ----------

export function verifyGatewayWebhookSignature(params: {
  gateway: string;
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
  secret: string;
  saltIndex?: string;
}): boolean {
  const { gateway, rawBody, headers, secret, saltIndex = '1' } = params;
  if (!rawBody || !secret) return false;

  const getHeader = (name: string) => {
    const val = headers[name.toLowerCase()];
    return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
  };

  if (gateway === 'cashfree') {
    const sig = getHeader('x-webhook-signature');
    const ts = getHeader('x-webhook-timestamp');
    if (!sig) return false;
    if (ts) {
      const expectedB64 = crypto.createHmac('sha256', secret).update(ts + rawBody).digest('base64');
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expectedB64, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
    }
    return verifyHmacSignature(rawBody, sig, secret);
  }

  if (gateway === 'phonepe') {
    const xVerify = getHeader('x-verify');
    if (!xVerify) return false;
    if (xVerify.includes('###')) {
      try {
        const parsed = JSON.parse(rawBody) as { response?: string };
        const base64Payload = parsed.response ?? '';
        const checksum = crypto.createHash('sha256').update(base64Payload + secret).digest('hex');
        const expected = `${checksum}###${saltIndex}`;
        const a = Buffer.from(xVerify, 'utf8');
        const b = Buffer.from(expected, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
      } catch {
        // fall through to standard HMAC check
      }
    }
    return verifyHmacSignature(rawBody, xVerify, secret);
  }

  const signature = getHeader('x-razorpay-signature') || getHeader('x-webhook-signature') || getHeader('x-verify');
  return verifyHmacSignature(rawBody, signature, secret);
}

// ---------- RFC-6238 TOTP 2FA & AES-256-GCM SECRET ENCRYPTION ----------

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecretBase32(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildTotpUri(params: { secret: string; email: string; issuer?: string }): string {
  const issuer = params.issuer ?? 'KRN TRADER';
  const label = encodeURIComponent(`${issuer}:${params.email}`);
  return `otpauth://totp/${label}?secret=${params.secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

export function computeTotpCode(secretBase32: string, timestampMs: number = Date.now(), stepSeconds = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  token: string,
  timestampMs: number = Date.now(),
  windowSteps = 1,
): boolean {
  const clean = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secretBase32) return false;
  const tokenBuf = Buffer.from(clean, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpCode(secretBase32, timestampMs + delta * 30_000);
    const candBuf = Buffer.from(candidate, 'utf8');
    if (crypto.timingSafeEqual(tokenBuf, candBuf)) return true;
  }
  return false;
}

export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function hashBackupCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

const EPHEMERAL_ENC_KEY = crypto.randomBytes(32);

function getTwoFactorKey(): Buffer {
  const envKey = process.env['TWO_FACTOR_ENCRYPTION_KEY']?.trim();
  const isPlaceholder =
    !envKey ||
    /^(DUMMY_|PLACEHOLDER_|YOUR_|MY_|REPLACE_|CHANGE_ME)/i.test(envKey) ||
    /PLACEHOLDER|REPLACE_WITH/i.test(envKey);
  if (isPlaceholder) return EPHEMERAL_ENC_KEY;
  if (/^[0-9a-fA-F]{64}$/.test(envKey)) return Buffer.from(envKey, 'hex');
  return crypto.createHash('sha256').update(envKey).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getTwoFactorKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format');
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getTwoFactorKey(),
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]);
  return dec.toString('utf8');
}

// ---------- PERIOD ANALYTICS BUCKETING ----------

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export function buildPeriodSalesBuckets(
  ordersList: { totalCents: number; paymentStatus: string; status: string; createdAt: Date | string }[],
  period: ReportPeriod,
  now: Date = new Date(),
): { label: string; revenueCents: number; orderCount: number; paidOrderCount: number }[] {
  const map = new Map<string, { label: string; revenueCents: number; orderCount: number; paidOrderCount: number }>();

  const formatBucket = (d: Date): string => {
    if (period === 'yearly') return String(d.getFullYear());
    if (period === 'monthly') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (period === 'weekly') {
      const start = new Date(d);
      start.setDate(d.getDate() - d.getDay());
      return `Wk ${start.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}`;
    }
    return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
  };

  const count = period === 'daily' ? 14 : period === 'weekly' ? 8 : period === 'monthly' ? 12 : 3;
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now);
    if (period === 'daily') d.setDate(d.getDate() - i);
    else if (period === 'weekly') d.setDate(d.getDate() - i * 7);
    else if (period === 'monthly') d.setMonth(d.getMonth() - i);
    else d.setFullYear(d.getFullYear() - i);
    const label = formatBucket(d);
    if (!map.has(label)) {
      map.set(label, { label, revenueCents: 0, orderCount: 0, paidOrderCount: 0 });
    }
  }

  for (const o of ordersList) {
    const label = formatBucket(new Date(o.createdAt));
    const bucket = map.get(label);
    if (!bucket) continue;
    bucket.orderCount += 1;
    if (o.paymentStatus === 'successful' || o.status === 'paid' || o.status === 'delivered') {
      bucket.paidOrderCount += 1;
      bucket.revenueCents += o.totalCents;
    }
  }

  return Array.from(map.values());
}

export function isValidEpubMagicBytes(buf: Buffer): boolean {
  // EPUB files are ZIP archives starting with PK\x03\x04
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

export function isValidPdfMagicBytes(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

