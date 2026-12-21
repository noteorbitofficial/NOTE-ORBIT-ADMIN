import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ---------- RBAC & ADMIN USERS ----------

export const adminRoles = pgTable('admin_roles', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(), // super_admin | admin | manager | editor | support_staff
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminPermissions = pgTable('admin_permissions', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  module: text('module').notNull(),
});

export const adminUsers = pgTable(
  'admin_users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID (null until invited user signs in)
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    roleId: integer('role_id')
      .references(() => adminRoles.id, { onDelete: 'restrict' })
      .notNull(),
    status: text('status').notNull().default('active'), // active | suspended
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    twoFactorSecretEnc: text('two_factor_secret_enc').notNull().default(''), // AES-256-GCM encrypted Base32 secret
    twoFactorBackupCodes: jsonb('two_factor_backup_codes').$type<string[]>().notNull().default([]), // SHA-256 hashed backup codes
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('admin_users_email_idx').on(table.email)],
);

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------- CATALOG ----------

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    parentId: integer('parent_id'),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    isVisible: boolean('is_visible').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('categories_slug_idx').on(table.slug)],
);

export const ebooks = pgTable(
  'ebooks',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    subtitle: text('subtitle').notNull().default(''),
    description: text('description').notNull().default(''),
    authorName: text('author_name').notNull(),
    authorBio: text('author_bio').notNull().default(''),
    isbn: text('isbn').notNull().default(''),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    regularPriceCents: integer('regular_price_cents').notNull().default(0),
    discountPriceCents: integer('discount_price_cents'),
    discountStartsAt: timestamp('discount_starts_at'),
    discountEndsAt: timestamp('discount_ends_at'),
    coverUrl: text('cover_url').notNull().default(''),
    bannerUrl: text('banner_url').notNull().default(''),
    // Private server-side storage keys (NEVER returned publicly in storefront APIs)
    pdfStorageKey: text('pdf_storage_key').notNull().default(''),
    pdfOriginalName: text('pdf_original_name').notNull().default(''),
    pdfSizeBytes: integer('pdf_size_bytes').notNull().default(0),
    epubStorageKey: text('epub_storage_key').notNull().default(''),
    epubOriginalName: text('epub_original_name').notNull().default(''),
    epubSizeBytes: integer('epub_size_bytes').notNull().default(0),
    samplePdfUrl: text('sample_pdf_url').notNull().default(''),
    sampleExcerpt: text('sample_excerpt').notNull().default(''),
    pageCount: integer('page_count').notNull().default(0),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    seoTitle: text('seo_title').notNull().default(''),
    seoDescription: text('seo_description').notNull().default(''),
    status: text('status').notNull().default('draft'), // draft | published | archived
    isFeatured: boolean('is_featured').notNull().default(false),
    isBestseller: boolean('is_bestseller').notNull().default(false),
    isAvailable: boolean('is_available').notNull().default(true),
    stockLimit: integer('stock_limit'), // null = unlimited digital stock
    stockRemaining: integer('stock_remaining'), // null = unlimited digital stock
    maxDownloads: integer('max_downloads').notNull().default(5),
    totalSales: integer('total_sales').notNull().default(0),
    revenueCents: integer('revenue_cents').notNull().default(0),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
    ratingCount: integer('rating_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ebooks_status_idx').on(table.status),
    index('ebooks_category_idx').on(table.categoryId),
  ],
);

// ---------- CUSTOMERS, ORDERS, PAYMENTS ----------

export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull().default(''),
    status: text('status').notNull().default('active'), // active | suspended | blocked
    blockReason: text('block_reason').notNull().default(''),
    blockedAt: timestamp('blocked_at'),
    whatsappOptIn: boolean('whatsapp_opt_in').notNull().default(false),
    totalOrders: integer('total_orders').notNull().default(0),
    totalSpentCents: integer('total_spent_cents').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('customers_email_idx').on(table.email)],
);

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  discountType: text('discount_type').notNull().default('percentage'), // percentage | fixed
  discountValue: integer('discount_value').notNull(), // percent (1-100) or cents
  minPurchaseCents: integer('min_purchase_cents').notNull().default(0),
  maxDiscountCents: integer('max_discount_cents'),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  usageLimit: integer('usage_limit'),
  perCustomerLimit: integer('per_customer_limit').notNull().default(1),
  firstTimeOnly: boolean('first_time_only').notNull().default(false),
  usedCount: integer('used_count').notNull().default(0),
  categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
  ebookId: integer('ebook_id').references(() => ebooks.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'restrict' })
      .notNull(),
    status: text('status').notNull().default('pending'), // pending | processing | paid | delivered | failed | cancelled | refunded
    subtotalCents: integer('subtotal_cents').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    taxCents: integer('tax_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    couponId: integer('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
    referralCode: text('referral_code').notNull().default(''),
    idempotencyKey: text('idempotency_key'),
    invoiceNumber: text('invoice_number'),
    paymentMethod: text('payment_method').notNull().default('razorpay'), // razorpay | cashfree | phonepe | upi_qr
    paymentStatus: text('payment_status').notNull().default('pending'), // initiated | pending | successful | failed | cancelled | refunded
    deliveryStatus: text('delivery_status').notNull().default('pending'), // pending | delivered | failed | revoked
    verifiedByAdminEmail: text('verified_by_admin_email').notNull().default(''),
    verifiedAt: timestamp('verified_at'),
    abandonedReminderSentAt: timestamp('abandoned_reminder_sent_at'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_customer_idx').on(table.customerId),
    index('orders_status_idx').on(table.status),
    index('orders_created_idx').on(table.createdAt),
    index('orders_idempotency_idx').on(table.idempotencyKey),
    index('orders_invoice_idx').on(table.invoiceNumber),
  ],
);

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  ebookId: integer('ebook_id')
    .references(() => ebooks.id, { onDelete: 'restrict' })
    .notNull(),
  titleSnapshot: text('title_snapshot').notNull(),
  unitPriceCents: integer('unit_price_cents').notNull(),
  quantity: integer('quantity').notNull().default(1),
});

export const couponUsage = pgTable('coupon_usage', {
  id: serial('id').primaryKey(),
  couponId: integer('coupon_id')
    .references(() => coupons.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id')
    .references(() => customers.id, { onDelete: 'cascade' })
    .notNull(),
  discountAppliedCents: integer('discount_applied_cents').notNull(),
  usedAt: timestamp('used_at').defaultNow().notNull(),
});

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    transactionId: text('transaction_id').notNull().unique(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'restrict' })
      .notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('INR'),
    method: text('method').notNull().default('upi'), // upi | card | netbanking | wallet | upi_qr
    gateway: text('gateway').notNull().default('razorpay'), // razorpay | cashfree | phonepe | upi_qr
    gatewayOrderId: text('gateway_order_id').notNull().default(''),
    gatewayPaymentId: text('gateway_payment_id'),
    utrReference: text('utr_reference').notNull().default(''),
    status: text('status').notNull().default('pending'), // initiated | pending | successful | failed | cancelled | refunded
    gatewayResponse: jsonb('gateway_response').$type<Record<string, unknown>>().notNull().default({}),
    isDuplicate: boolean('is_duplicate').notNull().default(false),
    verifiedByWebhook: boolean('verified_by_webhook').notNull().default(false),
    verifiedManuallyBy: text('verified_manually_by').notNull().default(''),
    reconciledAt: timestamp('reconciled_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('payments_order_idx').on(table.orderId),
    index('payments_status_idx').on(table.status),
    index('payments_gateway_pay_idx').on(table.gatewayPaymentId),
  ],
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: serial('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    gateway: text('gateway').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    signatureValid: boolean('signature_valid').notNull().default(false),
    processed: boolean('processed').notNull().default(false),
    errorMessage: text('error_message').notNull().default(''),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('webhook_idempotency_idx').on(table.idempotencyKey)],
);

export const paymentGatewayConfigs = pgTable('payment_gateway_configs', {
  id: serial('id').primaryKey(),
  gateway: text('gateway').notNull().unique(), // razorpay | cashfree | phonepe | custom
  displayName: text('display_name').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(false),
  mode: text('mode').notNull().default('test'), // test | live
  publicKeyId: text('public_key_id').notNull().default(''), // Never store secret keys in DB plaintext
  secretConfiguredEnv: text('secret_configured_env').notNull().default(''), // e.g. RAZORPAY_KEY_SECRET
  webhookEndpoint: text('webhook_endpoint').notNull().default(''),
  currency: text('currency').notNull().default('INR'),
  supportedMethods: jsonb('supported_methods').$type<string[]>().notNull().default(['upi', 'card']),
  lastTestedAt: timestamp('last_tested_at'),
  lastTestStatus: text('last_test_status').notNull().default('untested'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const upiQrConfigs = pgTable('upi_qr_configs', {
  id: serial('id').primaryKey(),
  label: text('label').notNull(),
  upiId: text('upi_id').notNull(),
  merchantName: text('merchant_name').notNull(),
  qrImageUrl: text('qr_image_url').notNull().default(''),
  instructions: text('instructions').notNull().default(''),
  isEnabled: boolean('is_enabled').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ---------- PROMOTIONS & REVIEWS ----------

export const banners = pgTable('banners', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  ctaLabel: text('cta_label').notNull().default('Browse Catalog'),
  ctaLink: text('cta_link').notNull().default('#catalog'),
  desktopImageUrl: text('desktop_image_url').notNull().default(''),
  mobileImageUrl: text('mobile_image_url').notNull().default(''),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const popups = pgTable('popups', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  imageUrl: text('image_url').notNull().default(''),
  ctaLabel: text('cta_label').notNull().default('Claim Offer'),
  ctaLink: text('cta_link').notNull().default('#catalog'),
  frequency: text('frequency').notNull().default('once'), // once | daily | session
  targeting: text('targeting').notNull().default('all'), // all | homepage | catalog
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  isActive: boolean('is_active').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  ebookId: integer('ebook_id')
    .references(() => ebooks.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull(), // 1-5
  title: text('title').notNull().default(''),
  body: text('body').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | rejected
  isFeatured: boolean('is_featured').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------- EMAIL, WHATSAPP & DIGITAL DELIVERY ----------

export const emailTemplates = pgTable('email_templates', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailLogs = pgTable('email_logs', {
  id: serial('id').primaryKey(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  templateKey: text('template_key').notNull().default('custom'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('queued'), // queued | sent | failed
  errorDetails: text('error_details').notNull().default(''),
  retryCount: integer('retry_count').notNull().default(0),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
});

export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  language: text('language').notNull().default('en_US'),
  body: text('body').notNull(),
  approvalStatus: text('approval_status').notNull().default('approved'), // draft | pending | approved
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const whatsappLogs = pgTable('whatsapp_logs', {
  id: serial('id').primaryKey(),
  recipientPhone: text('recipient_phone').notNull(),
  messageType: text('message_type').notNull().default('ebook_delivery'),
  content: text('content').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('queued'), // queued | sent | failed
  errorDetails: text('error_details').notNull().default(''),
  retryCount: integer('retry_count').notNull().default(0),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
});

export const deliveries = pgTable(
  'deliveries',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(), // Idempotent: exactly one delivery record per order
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('pending'), // pending | delivered | failed | revoked
    emailSent: boolean('email_sent').notNull().default(false),
    whatsappSent: boolean('whatsapp_sent').notNull().default(false),
    retryCount: integer('retry_count').notNull().default(0),
    lastError: text('last_error').notNull().default(''),
    deliveredAt: timestamp('delivered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('deliveries_order_uidx').on(table.orderId)],
);

export const downloadTokens = pgTable(
  'download_tokens',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(), // SHA-256 hash — raw token never stored
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    ebookId: integer('ebook_id')
      .references(() => ebooks.id, { onDelete: 'cascade' })
      .notNull(),
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'cascade' })
      .notNull(),
    maxDownloads: integer('max_downloads').notNull().default(5),
    downloadsUsed: integer('downloads_used').notNull().default(0),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    lastDownloadedAt: timestamp('last_downloaded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('download_tokens_order_idx').on(table.orderId)],
);

// ---------- CMS, SETTINGS, SEO, MEDIA, AUDIT ----------

export const websiteSettings = pgTable('website_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  groupName: text('group_name').notNull().default('general'),
  value: jsonb('value').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const homepageSections = pgTable('homepage_sections', {
  id: serial('id').primaryKey(),
  sectionKey: text('section_key').notNull().unique(),
  type: text('type').notNull(), // hero | featured | bestsellers | new_arrivals | categories | promo_banner | testimonials | newsletter | faq | cta
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  sortOrder: integer('sort_order').notNull().default(0),
  isEnabled: boolean('is_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const websitePages = pgTable('website_pages', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  content: text('content').notNull().default(''),
  status: text('status').notNull().default('published'), // draft | published
  metaTitle: text('meta_title').notNull().default(''),
  metaDescription: text('meta_description').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mediaLibrary = pgTable('media_library', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  folder: text('folder').notNull().default('general'),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  storageUrl: text('storage_url').notNull(),
  isPrivate: boolean('is_private').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const seoSettings = pgTable('seo_settings', {
  id: serial('id').primaryKey(),
  targetType: text('target_type').notNull().default('global'), // global | page | ebook
  targetKey: text('target_key').notNull().unique(),
  metaTitle: text('meta_title').notNull().default(''),
  metaDescription: text('meta_description').notNull().default(''),
  keywords: text('keywords').notNull().default(''),
  canonicalUrl: text('canonical_url').notNull().default(''),
  ogImageUrl: text('og_image_url').notNull().default(''),
  robotsTxt: text('robots_txt').notNull().default('User-agent: *\nAllow: /\nDisallow: /api/admin/'),
  structuredData: jsonb('structured_data').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const revisionHistory = pgTable('revision_history', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(), // settings | branding | homepage | page | ebook | banner | theme
  entityId: text('entity_id').notNull(),
  action: text('action').notNull(),
  adminEmail: text('admin_email').notNull(),
  adminName: text('admin_name').notNull(),
  previousValue: jsonb('previous_value').$type<Record<string, unknown>>(),
  updatedValue: jsonb('updated_value').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull().default('admin'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull().default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)],
);

// ---------- ADVANCED ECOMMERCE TABLES (KRN TRADER BACKEND EXPANSION) ----------

export const downloadLogs = pgTable(
  'download_logs',
  {
    id: serial('id').primaryKey(),
    tokenId: integer('token_id').references(() => downloadTokens.id, { onDelete: 'set null' }),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    ebookId: integer('ebook_id').references(() => ebooks.id, { onDelete: 'set null' }),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    fileFormat: text('file_format').notNull().default('pdf'), // pdf | epub
    status: text('status').notNull().default('allowed'), // allowed | denied
    reason: text('reason').notNull().default(''),
    watermarked: boolean('watermarked').notNull().default(false),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('download_logs_customer_idx').on(table.customerId),
    index('download_logs_order_idx').on(table.orderId),
    index('download_logs_created_idx').on(table.createdAt),
  ],
);

export const refunds = pgTable(
  'refunds',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    gateway: text('gateway').notNull(),
    gatewayRefundId: text('gateway_refund_id').notNull().default(''),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('INR'),
    reason: text('reason').notNull().default(''),
    status: text('status').notNull().default('initiated'), // initiated | processed | failed
    gatewayResponse: jsonb('gateway_response').$type<Record<string, unknown>>().notNull().default({}),
    processedByEmail: text('processed_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('refunds_order_idx').on(table.orderId)],
);

export const promotionalOffers = pgTable(
  'promotional_offers',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    badgeText: text('badge_text').notNull().default('LIMITED OFFER'),
    discountType: text('discount_type').notNull().default('percentage'), // percentage | fixed
    discountValue: integer('discount_value').notNull().default(0),
    couponCode: text('coupon_code').notNull().default(''),
    ebookId: integer('ebook_id').references(() => ebooks.id, { onDelete: 'set null' }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    startsAt: timestamp('starts_at'),
    expiresAt: timestamp('expires_at'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('promotional_offers_active_idx').on(table.isActive)],
);

export const affiliates = pgTable(
  'affiliates',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull().default(''),
    code: text('code').notNull().unique(),
    commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }).notNull().default('10.00'),
    upiOrBankDetails: text('upi_or_bank_details').notNull().default(''),
    status: text('status').notNull().default('active'), // active | paused | blocked
    totalReferrals: integer('total_referrals').notNull().default(0),
    totalSalesCents: integer('total_sales_cents').notNull().default(0),
    totalCommissionCents: integer('total_commission_cents').notNull().default(0),
    paidCommissionCents: integer('paid_commission_cents').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('affiliates_code_idx').on(table.code)],
);

export const referralConversions = pgTable(
  'referral_conversions',
  {
    id: serial('id').primaryKey(),
    affiliateId: integer('affiliate_id')
      .references(() => affiliates.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    orderAmountCents: integer('order_amount_cents').notNull(),
    commissionCents: integer('commission_cents').notNull(),
    status: text('status').notNull().default('pending'), // pending | approved | paid | reversed
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('referral_conversions_affiliate_idx').on(table.affiliateId)],
);

export const loginHistory = pgTable(
  'login_history',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    uid: text('uid').notNull().default(''),
    success: boolean('success').notNull().default(false),
    failureReason: text('failure_reason').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    isSuspicious: boolean('is_suspicious').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('login_history_email_idx').on(table.email),
    index('login_history_created_idx').on(table.createdAt),
  ],
);

export const databaseBackups = pgTable('database_backups', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull().unique(),
  checksumSha256: text('checksum_sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  tableCounts: jsonb('table_counts').$type<Record<string, number>>().notNull().default({}),
  status: text('status').notNull().default('completed'), // completed | restored | failed
  createdByEmail: text('created_by_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const announcementCampaigns = pgTable('announcement_campaigns', {
  id: serial('id').primaryKey(),
  campaignType: text('campaign_type').notNull().default('new_product'), // new_product | abandoned_checkout | promo
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  channel: text('channel').notNull().default('email'), // email | whatsapp | both
  ebookId: integer('ebook_id').references(() => ebooks.id, { onDelete: 'set null' }),
  recipientsTargeted: integer('recipients_targeted').notNull().default(0),
  sentCount: integer('sent_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  createdByEmail: text('created_by_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
