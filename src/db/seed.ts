import 'dotenv/config';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminPermissions,
  adminRoles,
  adminUsers,
  auditLogs,
  banners,
  categories,
  coupons,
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
  reviews,
  revisionHistory,
  seoSettings,
  upiQrConfigs,
  websitePages,
  websiteSettings,
  whatsappLogs,
  whatsappTemplates,
} from './schema.ts';
import { generateDownloadTokenPair } from '../lib/domain.ts';

async function seed() {
  console.log('Seeding NOTEORBIT PostgreSQL database...');

  // 1. Permissions
  const permDefs = [
    { key: 'dashboard:read', label: 'View Dashboard', module: 'Dashboard' },
    { key: 'ebooks:read', label: 'View eBooks', module: 'Catalog' },
    { key: 'ebooks:write', label: 'Manage eBooks', module: 'Catalog' },
    { key: 'categories:write', label: 'Manage Categories', module: 'Catalog' },
    { key: 'orders:read', label: 'View Orders', module: 'Orders' },
    { key: 'orders:write', label: 'Update Orders', module: 'Orders' },
    { key: 'orders:refund', label: 'Process Refunds', module: 'Orders' },
    { key: 'customers:read', label: 'View Customers', module: 'Customers' },
    { key: 'customers:write', label: 'Suspend/Edit Customers', module: 'Customers' },
    { key: 'payments:read', label: 'View Payments', module: 'Payments' },
    { key: 'payments:write', label: 'Configure Gateways', module: 'Payments' },
    { key: 'promotions:write', label: 'Manage Coupons & Banners', module: 'Promotions' },
    { key: 'delivery:read', label: 'View Delivery Logs', module: 'Delivery' },
    { key: 'delivery:write', label: 'Configure Delivery & Channels', module: 'Delivery' },
    { key: 'cms:write', label: 'Manage Website CMS', module: 'CMS' },
    { key: 'reports:read', label: 'View Sales Reports', module: 'Reports' },
    { key: 'security:write', label: 'Manage Admin Users & Security', module: 'Security' },
  ];
  for (const p of permDefs) {
    await db.insert(adminPermissions).values(p).onConflictDoNothing();
  }

  // 2. Roles
  const roleDefs = [
    {
      key: 'super_admin',
      name: 'Super Admin',
      description: 'Full unrestricted access to store operations, security, and team permissions.',
      permissions: ['*'],
    },
    {
      key: 'admin',
      name: 'Admin',
      description: 'Full operational access excluding system security policy changes.',
      permissions: [
        'dashboard:read', 'ebooks:*', 'categories:*', 'orders:*', 'customers:*',
        'payments:*', 'promotions:*', 'delivery:*', 'cms:*', 'reports:read',
      ],
    },
    {
      key: 'manager',
      name: 'Manager',
      description: 'Manages catalog, orders, customers, promotions, and analytics reports.',
      permissions: [
        'dashboard:read', 'ebooks:read', 'ebooks:write', 'orders:read', 'orders:write',
        'customers:read', 'payments:read', 'promotions:write', 'delivery:read', 'reports:read',
      ],
    },
    {
      key: 'editor',
      name: 'Editor',
      description: 'Manages eBook content, categories, homepage sections, pages, media, and SEO.',
      permissions: ['dashboard:read', 'ebooks:read', 'ebooks:write', 'categories:write', 'cms:write', 'promotions:write'],
    },
    {
      key: 'support_staff',
      name: 'Support Staff',
      description: 'Handles order lookups, customer inquiries, and delivery retries.',
      permissions: ['dashboard:read', 'orders:read', 'customers:read', 'delivery:read', 'payments:read'],
    },
  ];
  for (const r of roleDefs) {
    await db.insert(adminRoles).values(r).onConflictDoNothing();
  }

  const allRoles = await db.select().from(adminRoles);
  const roleMap = Object.fromEntries(allRoles.map((r) => [r.key, r.id]));

  // 3. Initial Admin Users
  await db
    .insert(adminUsers)
    .values([
      {
        email: 'noteorbit.official@gmail.com',
        name: 'Aarav Mehta',
        phone: '+91 98201 44120',
        avatarUrl: '/src/assets/images/avatar_admin_profile_1797837478660.jpg',
        roleId: roleMap.super_admin,
        status: 'active',
        twoFactorEnabled: true,
      },
      {
        email: 'priya.ops@noteorbit.store',
        name: 'Priya Nair',
        phone: '+91 98450 11208',
        avatarUrl: '',
        roleId: roleMap.manager,
        status: 'active',
        twoFactorEnabled: false,
      },
      {
        email: 'rohan.editorial@noteorbit.store',
        name: 'Rohan Kapoor',
        phone: '+91 98111 77832',
        avatarUrl: '',
        roleId: roleMap.editor,
        status: 'active',
        twoFactorEnabled: false,
      },
    ])
    .onConflictDoNothing();

  // Check if catalog already seeded
  const [{ ebookCount }] = await db.select({ ebookCount: sql<number>`count(*)::int` }).from(ebooks);
  if (ebookCount > 0) {
    console.log('Catalog already seeded; skipping duplicate seed data.');
    return;
  }

  // 4. Categories
  const insertedCategories = await db
    .insert(categories)
    .values([
      {
        name: 'Engineering & Architecture',
        slug: 'engineering-architecture',
        description: 'Distributed systems, backend engineering, cloud infrastructure, and performance playbooks.',
        imageUrl: '/src/assets/images/cover_system_design_1797837476576.jpg',
        sortOrder: 1,
        isVisible: true,
      },
      {
        name: 'Product & Strategy',
        slug: 'product-strategy',
        description: 'SaaS monetization, discovery frameworks, and executive operating manuals.',
        imageUrl: '/src/assets/images/cover_product_strategy_1797837477804.jpg',
        sortOrder: 2,
        isVisible: true,
      },
      {
        name: 'Finance & Investing',
        slug: 'finance-investing',
        description: 'Personal wealth architecture, capital allocation, and founder unit economics.',
        imageUrl: '/src/assets/images/cover_financial_mastery_1797837479266.jpg',
        sortOrder: 3,
        isVisible: true,
      },
      {
        name: 'Design Systems',
        slug: 'design-systems',
        description: 'UI architecture, typographic scales, accessible components, and design tokens.',
        imageUrl: '/src/assets/images/cover_design_systems_1797837478218.jpg',
        sortOrder: 4,
        isVisible: true,
      },
    ])
    .returning();

  const catMap = Object.fromEntries(insertedCategories.map((c) => [c.slug, c.id]));

  // Subcategory
  await db
    .insert(categories)
    .values({
      parentId: catMap['engineering-architecture'],
      name: 'Cloud & DevOps',
      slug: 'cloud-devops',
      description: 'Container orchestration, observability, and zero-downtime deployment guides.',
      sortOrder: 5,
      isVisible: true,
    })
    .onConflictDoNothing();

  // 5. eBooks
  const insertedEbooks = await db
    .insert(ebooks)
    .values([
      {
        title: 'Distributed Systems Field Guide',
        slug: 'distributed-systems-field-guide',
        subtitle: 'Practical patterns for resilient, high-throughput backend architectures',
        description: 'A rigorous, diagram-rich handbook covering consensus algorithms, idempotent event pipelines, backpressure, sharding strategies, and incident playbooks used in production SaaS platforms.',
        authorName: 'Vikram Deshmukh',
        authorBio: 'Principal Systems Architect with 14 years building payment and messaging infrastructure.',
        isbn: '978-93-5550-101-4',
        categoryId: catMap['engineering-architecture'],
        regularPriceCents: 129900,
        discountPriceCents: 89900,
        coverUrl: '/src/assets/images/cover_system_design_1797837476576.jpg',
        pdfStorageKey: 'private/ebooks/distributed-systems-v2.pdf',
        pdfOriginalName: 'Distributed-Systems-Field-Guide.pdf',
        pdfSizeBytes: 14_820_410,
        sampleExcerpt: 'Chapter 1: Every reliable distributed system begins with explicit failure boundaries and idempotent state transitions.',
        pageCount: 342,
        tags: ['architecture', 'backend', 'distributed', 'postgres'],
        status: 'published',
        isFeatured: true,
        isBestseller: true,
        isAvailable: true,
        maxDownloads: 5,
        totalSales: 412,
        revenueCents: 37038800,
        ratingAvg: '4.90',
        ratingCount: 84,
      },
      {
        title: 'The SaaS Operating Playbook',
        slug: 'saas-operating-playbook',
        subtitle: 'From first paying customer to predictable recurring revenue',
        description: 'Actionable frameworks for pricing experiments, onboarding activation, churn diagnostics, and quarterly planning built for bootstrapped founders and product leaders.',
        authorName: 'Ananya Sharma',
        authorBio: 'VP of Product advising B2B software teams across India, Singapore, and Europe.',
        isbn: '978-93-5550-102-1',
        categoryId: catMap['product-strategy'],
        regularPriceCents: 99900,
        discountPriceCents: 69900,
        coverUrl: '/src/assets/images/cover_product_strategy_1797837477804.jpg',
        pdfStorageKey: 'private/ebooks/saas-operating-playbook.pdf',
        pdfOriginalName: 'SaaS-Operating-Playbook.pdf',
        pdfSizeBytes: 9_441_220,
        sampleExcerpt: 'Chapter 1: Activation is not account creation; it is the first moment a buyer realizes measurable value.',
        pageCount: 256,
        tags: ['saas', 'product', 'pricing', 'growth'],
        status: 'published',
        isFeatured: true,
        isBestseller: true,
        isAvailable: true,
        maxDownloads: 5,
        totalSales: 318,
        revenueCents: 22228200,
        ratingAvg: '4.80',
        ratingCount: 61,
      },
      {
        title: 'Calm Capital Architecture',
        slug: 'calm-capital-architecture',
        subtitle: 'Long-term wealth systems, asset allocation, and cashflow clarity',
        description: 'A no-noise manual for building durable personal and business balance sheets with tax-aware compounding, emergency buffers, and disciplined rebalancing rules.',
        authorName: 'Siddharth Rao',
        authorBio: 'Registered investment strategist and educator focused on technology professionals.',
        isbn: '978-93-5550-103-8',
        categoryId: catMap['finance-investing'],
        regularPriceCents: 79900,
        discountPriceCents: 54900,
        coverUrl: '/src/assets/images/cover_financial_mastery_1797837479266.jpg',
        pdfStorageKey: 'private/ebooks/calm-capital-architecture.pdf',
        pdfOriginalName: 'Calm-Capital-Architecture.pdf',
        pdfSizeBytes: 7_310_890,
        sampleExcerpt: 'Chapter 1: Liquidity buys decision quality during every market downturn.',
        pageCount: 214,
        tags: ['finance', 'investing', 'wealth', 'taxes'],
        status: 'published',
        isFeatured: true,
        isBestseller: false,
        isAvailable: true,
        maxDownloads: 5,
        totalSales: 267,
        revenueCents: 14658300,
        ratingAvg: '4.75',
        ratingCount: 49,
      },
      {
        title: 'Swiss Design Systems at Scale',
        slug: 'swiss-design-systems-at-scale',
        subtitle: 'Tokens, grids, accessibility, and multi-brand component libraries',
        description: 'Learn how to architect cohesive light and dark UI systems with semantic design tokens, crisp typographic hierarchy, and zero-drift handoff between Figma and React.',
        authorName: 'Meera Iyer',
        authorBio: 'Staff Design Technologist leading enterprise design systems.',
        isbn: '978-93-5550-104-5',
        categoryId: catMap['design-systems'],
        regularPriceCents: 109900,
        discountPriceCents: 79900,
        coverUrl: '/src/assets/images/cover_design_systems_1797837478218.jpg',
        pdfStorageKey: 'private/ebooks/swiss-design-systems.pdf',
        pdfOriginalName: 'Swiss-Design-Systems.pdf',
        pdfSizeBytes: 22_140_500,
        sampleExcerpt: 'Chapter 1: Good interface rhythm starts with a mathematical spacing scale, not decoration.',
        pageCount: 288,
        tags: ['design', 'ui', 'tokens', 'accessibility'],
        status: 'published',
        isFeatured: true,
        isBestseller: true,
        isAvailable: true,
        maxDownloads: 5,
        totalSales: 204,
        revenueCents: 16299600,
        ratingAvg: '4.92',
        ratingCount: 38,
      },
      {
        title: 'PostgreSQL Performance Manual',
        slug: 'postgresql-performance-manual',
        subtitle: 'Indexing internals, query planning, and zero-downtime migrations',
        description: 'Draft manuscript currently under final technical review covering B-Tree vs GIN indexes, MVCC vacuum tuning, connection pooling, and row-level security.',
        authorName: 'Vikram Deshmukh',
        authorBio: 'Principal Systems Architect.',
        isbn: '978-93-5550-105-2',
        categoryId: catMap['engineering-architecture'],
        regularPriceCents: 119900,
        discountPriceCents: null,
        coverUrl: '/src/assets/images/cover_system_design_1797837476576.jpg',
        pdfStorageKey: '',
        pdfOriginalName: '',
        pdfSizeBytes: 0,
        sampleExcerpt: 'Preview available soon.',
        pageCount: 310,
        tags: ['postgres', 'sql', 'indexing'],
        status: 'draft',
        isFeatured: false,
        isBestseller: false,
        isAvailable: false,
        maxDownloads: 5,
        totalSales: 0,
        revenueCents: 0,
        ratingAvg: '0.00',
        ratingCount: 0,
      },
    ])
    .returning();

  // 6. Customers
  const insertedCustomers = await db
    .insert(customers)
    .values([
      { name: 'Karan Malhotra', email: 'karan.m@example.com', phone: '+91 98200 11223', status: 'active', whatsappOptIn: true, totalOrders: 3, totalSpentCents: 239700 },
      { name: 'Neha Kulkarni', email: 'neha.k@example.com', phone: '+91 97650 33445', status: 'active', whatsappOptIn: true, totalOrders: 2, totalSpentCents: 159800 },
      { name: 'Arjun Verma', email: 'arjun.v@example.com', phone: '+91 98112 55667', status: 'active', whatsappOptIn: false, totalOrders: 2, totalSpentCents: 144800 },
      { name: 'Divya Menon', email: 'divya.m@example.com', phone: '+91 99001 77889', status: 'active', whatsappOptIn: true, totalOrders: 1, totalSpentCents: 89900 },
      { name: 'Rahul Sengupta', email: 'rahul.s@example.com', phone: '+91 98300 99001', status: 'active', whatsappOptIn: true, totalOrders: 1, totalSpentCents: 69900 },
      { name: 'Sneha Joshi', email: 'sneha.j@example.com', phone: '+91 98922 44331', status: 'suspended', whatsappOptIn: false, totalOrders: 1, totalSpentCents: 54900 },
    ])
    .returning();

  // 7. Coupons
  const insertedCoupons = await db
    .insert(coupons)
    .values([
      {
        code: 'LAUNCH20',
        description: '20% off launch promotion across all published eBooks.',
        discountType: 'percentage',
        discountValue: 20,
        minPurchaseCents: 49900,
        maxDiscountCents: 40000,
        startsAt: new Date(Date.now() - 15 * 86400_000),
        expiresAt: new Date(Date.now() + 60 * 86400_000),
        usageLimit: 500,
        perCustomerLimit: 1,
        usedCount: 42,
        isActive: true,
      },
      {
        code: 'READER150',
        description: 'Flat ₹150 off engineering and design bundles.',
        discountType: 'fixed',
        discountValue: 15000,
        minPurchaseCents: 79900,
        maxDiscountCents: null,
        startsAt: new Date(Date.now() - 10 * 86400_000),
        expiresAt: new Date(Date.now() + 30 * 86400_000),
        usageLimit: 200,
        perCustomerLimit: 2,
        usedCount: 19,
        categoryId: catMap['engineering-architecture'],
        isActive: true,
      },
      {
        code: 'EARLYBIRD',
        description: 'Expired pre-order coupon archived for reporting.',
        discountType: 'percentage',
        discountValue: 30,
        minPurchaseCents: 50000,
        maxDiscountCents: 50000,
        startsAt: new Date(Date.now() - 90 * 86400_000),
        expiresAt: new Date(Date.now() - 10 * 86400_000),
        usageLimit: 100,
        perCustomerLimit: 1,
        usedCount: 88,
        isActive: false,
      },
    ])
    .returning();

  // 8. Orders, Order Items, Payments, Deliveries, Download Tokens (spread across last 28 days)
  const dayMs = 86400_000;
  const orderSpecs = [
    { num: 'NO-2026-1001', cust: 0, book: 0, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'razorpay', daysAgo: 0, disc: 0 },
    { num: 'NO-2026-1002', cust: 1, book: 1, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'phonepe', daysAgo: 0, disc: 13980 },
    { num: 'NO-2026-1003', cust: 2, book: 3, status: 'paid', payStatus: 'successful', delivStatus: 'pending', method: 'cashfree', daysAgo: 1, disc: 0 },
    { num: 'NO-2026-1004', cust: 3, book: 0, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'razorpay', daysAgo: 2, disc: 0 },
    { num: 'NO-2026-1005', cust: 4, book: 2, status: 'pending', payStatus: 'pending', delivStatus: 'pending', method: 'upi_qr', daysAgo: 2, disc: 0 },
    { num: 'NO-2026-1006', cust: 0, book: 3, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'razorpay', daysAgo: 4, disc: 0 },
    { num: 'NO-2026-1007', cust: 5, book: 2, status: 'refunded', payStatus: 'refunded', delivStatus: 'revoked', method: 'cashfree', daysAgo: 6, disc: 0 },
    { num: 'NO-2026-1008', cust: 1, book: 0, status: 'failed', payStatus: 'failed', delivStatus: 'pending', method: 'phonepe', daysAgo: 8, disc: 0 },
    { num: 'NO-2026-1009', cust: 2, book: 1, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'razorpay', daysAgo: 12, disc: 0 },
    { num: 'NO-2026-1010', cust: 0, book: 1, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'razorpay', daysAgo: 16, disc: 0 },
    { num: 'NO-2026-1011', cust: 3, book: 2, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'phonepe', daysAgo: 21, disc: 0 },
    { num: 'NO-2026-1012', cust: 4, book: 3, status: 'delivered', payStatus: 'successful', delivStatus: 'delivered', method: 'cashfree', daysAgo: 25, disc: 15000 },
  ];

  for (let i = 0; i < orderSpecs.length; i++) {
    const s = orderSpecs[i];
    const cust = insertedCustomers[s.cust];
    const book = insertedEbooks[s.book];
    const unitPrice = book.discountPriceCents ?? book.regularPriceCents;
    const tax = Math.round(((unitPrice - s.disc) * 18) / 100);
    const total = unitPrice - s.disc + tax;
    const createdAt = new Date(Date.now() - s.daysAgo * dayMs);

    const [ord] = await db
      .insert(orders)
      .values({
        orderNumber: s.num,
        customerId: cust.id,
        status: s.status,
        subtotalCents: unitPrice,
        discountCents: s.disc,
        taxCents: tax,
        totalCents: total,
        currency: 'INR',
        couponId: s.disc > 0 ? insertedCoupons[0].id : null,
        paymentMethod: s.method,
        paymentStatus: s.payStatus,
        deliveryStatus: s.delivStatus,
        notes: s.method === 'upi_qr' ? 'Manual UPI QR — awaiting bank/gateway verification before delivery.' : '',
        createdAt,
        updatedAt: createdAt,
      })
      .returning();

    await db.insert(orderItems).values({
      orderId: ord.id,
      ebookId: book.id,
      titleSnapshot: book.title,
      unitPriceCents: unitPrice,
      quantity: 1,
    });

    await db.insert(payments).values({
      transactionId: `TXN_${s.method.toUpperCase()}_${10000 + i}`,
      orderId: ord.id,
      customerId: cust.id,
      amountCents: total,
      currency: 'INR',
      method: s.method === 'upi_qr' ? 'upi_qr' : 'upi',
      gateway: s.method,
      utrReference: s.method === 'upi_qr' ? '435190827411' : `UTR${990001 + i}`,
      status: s.payStatus,
      verifiedByWebhook: s.payStatus === 'successful' || s.payStatus === 'refunded',
      gatewayResponse: {
        gateway: s.method,
        verified: s.payStatus === 'successful',
        capture_mode: s.method === 'upi_qr' ? 'manual_verification_required' : 'auto_webhook',
      },
      reconciledAt: s.payStatus === 'successful' ? createdAt : null,
      createdAt,
      updatedAt: createdAt,
    });

    if (s.payStatus === 'successful' || s.status === 'refunded') {
      await db.insert(deliveries).values({
        orderId: ord.id,
        customerId: cust.id,
        status: s.delivStatus,
        emailSent: s.delivStatus === 'delivered',
        whatsappSent: s.delivStatus === 'delivered' && cust.whatsappOptIn,
        retryCount: s.delivStatus === 'pending' ? 1 : 0,
        lastError: s.delivStatus === 'pending' ? 'Email SMTP credentials not yet configured in environment.' : '',
        deliveredAt: s.delivStatus === 'delivered' ? createdAt : null,
        createdAt,
        updatedAt: createdAt,
      });

      const pair = generateDownloadTokenPair();
      await db.insert(downloadTokens).values({
        tokenHash: pair.tokenHash,
        orderId: ord.id,
        ebookId: book.id,
        customerId: cust.id,
        maxDownloads: book.maxDownloads,
        downloadsUsed: s.delivStatus === 'delivered' ? 1 : 0,
        expiresAt: new Date(Date.now() + 7 * dayMs),
        revokedAt: s.status === 'refunded' ? createdAt : null,
        lastDownloadedAt: s.delivStatus === 'delivered' ? createdAt : null,
      });
    }
  }

  // Webhook Event Log
  await db
    .insert(paymentWebhookEvents)
    .values([
      {
        idempotencyKey: 'evt_rzp_demo_001',
        gateway: 'razorpay',
        eventType: 'payment.captured',
        payload: { order_number: 'NO-2026-1001', amount_cents: 106082 },
        signatureValid: true,
        processed: true,
      },
      {
        idempotencyKey: 'evt_phpe_demo_002',
        gateway: 'phonepe',
        eventType: 'PAYMENT_ERROR',
        payload: { order_number: 'NO-2026-1008', reason: 'ISSUER_DECLINED' },
        signatureValid: true,
        processed: true,
      },
    ])
    .onConflictDoNothing();

  // 9. Payment Gateways
  await db
    .insert(paymentGatewayConfigs)
    .values([
      {
        gateway: 'razorpay',
        displayName: 'Razorpay',
        isEnabled: true,
        mode: 'test',
        publicKeyId: '',
        secretConfiguredEnv: 'RAZORPAY_KEY_SECRET',
        webhookEndpoint: '/api/webhooks/payments/razorpay',
        currency: 'INR',
        supportedMethods: ['upi', 'card', 'netbanking', 'wallet'],
        lastTestStatus: 'credentials_required',
      },
      {
        gateway: 'cashfree',
        displayName: 'Cashfree Payments',
        isEnabled: true,
        mode: 'test',
        publicKeyId: '',
        secretConfiguredEnv: 'CASHFREE_SECRET_KEY',
        webhookEndpoint: '/api/webhooks/payments/cashfree',
        currency: 'INR',
        supportedMethods: ['upi', 'card', 'netbanking'],
        lastTestStatus: 'credentials_required',
      },
      {
        gateway: 'phonepe',
        displayName: 'PhonePe Payment Gateway',
        isEnabled: true,
        mode: 'test',
        publicKeyId: '',
        secretConfiguredEnv: 'PHONEPE_SALT_KEY',
        webhookEndpoint: '/api/webhooks/payments/phonepe',
        currency: 'INR',
        supportedMethods: ['upi', 'card'],
        lastTestStatus: 'credentials_required',
      },
      {
        gateway: 'custom',
        displayName: 'Custom Gateway Adapter',
        isEnabled: false,
        mode: 'test',
        publicKeyId: '',
        secretConfiguredEnv: 'CUSTOM_GATEWAY_SECRET',
        webhookEndpoint: '/api/webhooks/payments/custom',
        currency: 'INR',
        supportedMethods: ['upi', 'card'],
        lastTestStatus: 'untested',
      },
    ])
    .onConflictDoNothing();

  // 10. UPI QR Config
  await db.insert(upiQrConfigs).values({
    label: 'Primary Store UPI QR',
    upiId: 'noteorbit@icici',
    merchantName: 'NOTEORBIT Digital Publishing',
    qrImageUrl: '',
    instructions: 'Scan using any UPI app (GPay, PhonePe, Paytm). After payment, submit your order reference. Digital delivery triggers only after server-side payment verification.',
    isEnabled: true,
    isDefault: true,
  });

  // 11. Banners & Popups
  await db.insert(banners).values([
    {
      title: 'Precision digital handbooks for builders',
      subtitle: 'Instant verified delivery, clean typography, and lifetime edition updates across engineering, product, finance, and design.',
      ctaLabel: 'Explore Catalog',
      ctaLink: '#catalog',
      desktopImageUrl: '/src/assets/images/banner_hero_storefront_1797837478972.jpg',
      mobileImageUrl: '/src/assets/images/banner_hero_storefront_1797837478972.jpg',
      sortOrder: 1,
      isActive: true,
    },
    {
      title: 'Launch Offer: Save 20% with code LAUNCH20',
      subtitle: 'Valid on orders above ₹499 across all published titles.',
      ctaLabel: 'Shop Bestsellers',
      ctaLink: '#bestsellers',
      desktopImageUrl: '/src/assets/images/cover_system_design_1797837476576.jpg',
      sortOrder: 2,
      isActive: true,
    },
  ]);

  await db.insert(popups).values({
    title: 'Get 20% off your first eBook',
    message: 'Use coupon LAUNCH20 at checkout on any published engineering, SaaS, finance, or design handbook.',
    ctaLabel: 'Browse Catalog',
    ctaLink: '#catalog',
    frequency: 'once',
    targeting: 'homepage',
    isActive: false,
  });

  // 12. Reviews
  await db.insert(reviews).values([
    {
      ebookId: insertedEbooks[0].id,
      customerId: insertedCustomers[0].id,
      authorName: 'Karan Malhotra',
      rating: 5,
      title: 'Cleared up years of distributed systems confusion',
      body: 'The section on idempotent webhook processing and outbox patterns paid for the book on day one.',
      status: 'approved',
      isFeatured: true,
    },
    {
      ebookId: insertedEbooks[1].id,
      customerId: insertedCustomers[1].id,
      authorName: 'Neha Kulkarni',
      rating: 5,
      title: 'Best pricing chapter I have read',
      body: 'Concise, practical, and completely free of fluff. Our team used the activation checklist immediately.',
      status: 'approved',
      isFeatured: true,
    },
    {
      ebookId: insertedEbooks[3].id,
      customerId: insertedCustomers[2].id,
      authorName: 'Arjun Verma',
      rating: 4,
      title: 'Strong token architecture examples',
      body: 'Loved the light/dark contrast token tables. Would appreciate even more chart styling examples.',
      status: 'pending',
      isFeatured: false,
    },
  ]);

  // 13. Email & WhatsApp Templates + Logs
  await db
    .insert(emailTemplates)
    .values([
      {
        key: 'order_confirmation',
        name: 'Order Confirmation',
        subject: 'Order confirmed: {{order_id}} — NOTEORBIT',
        body: 'Hi {{customer_name}},\n\nThank you for your order {{order_id}} totaling {{order_amount}}. We are verifying your payment now.\n\nWarm regards,\nNOTEORBIT',
      },
      {
        key: 'payment_success',
        name: 'Payment Success',
        subject: 'Payment verified for {{order_id}}',
        body: 'Hi {{customer_name}},\n\nYour payment of {{order_amount}} for order {{order_id}} has been verified server-side. Your secure download link will follow shortly.',
      },
      {
        key: 'ebook_delivery',
        name: 'eBook Delivery',
        subject: 'Your eBook is ready: {{ebook_name}}',
        body: 'Hi {{customer_name}},\n\nYour copy of {{ebook_name}} (Order {{order_id}}) is ready.\n\nSecure Download Link (time-limited):\n{{download_link}}\n\nEnjoy reading!\nNOTEORBIT',
      },
      {
        key: 'password_reset',
        name: 'Password Reset',
        subject: 'Reset your NOTEORBIT password',
        body: 'Hi {{customer_name}},\n\nUse the secure link below to reset your password:\n{{download_link}}',
      },
      {
        key: 'refund_notification',
        name: 'Refund Notification',
        subject: 'Refund processed for {{order_id}}',
        body: 'Hi {{customer_name}},\n\nYour refund of {{order_amount}} for order {{order_id}} has been processed and prior download links have been revoked.',
      },
    ])
    .onConflictDoNothing();

  await db.insert(emailLogs).values([
    { recipient: 'karan.m@example.com', subject: 'Your eBook is ready: Distributed Systems Field Guide', templateKey: 'ebook_delivery', status: 'sent' },
    { recipient: 'neha.k@example.com', subject: 'Your eBook is ready: The SaaS Operating Playbook', templateKey: 'ebook_delivery', status: 'sent' },
    { recipient: 'arjun.v@example.com', subject: 'Your eBook is ready: Swiss Design Systems at Scale', templateKey: 'ebook_delivery', status: 'failed', errorDetails: 'SMTP / Resend API key not configured in environment variables.', retryCount: 1 },
  ]);

  await db
    .insert(whatsappTemplates)
    .values([
      {
        key: 'ebook_delivery_wa',
        name: 'eBook Delivery Notification',
        language: 'en_US',
        body: 'Hi {{customer_name}}, your order {{order_id}} for {{ebook_name}} is verified. Download securely: {{download_link}}',
        approvalStatus: 'approved',
      },
      {
        key: 'order_confirmed_wa',
        name: 'Order Confirmed Notification',
        language: 'en_US',
        body: 'Hi {{customer_name}}, we received order {{order_id}} ({{order_amount}}). We will notify you once payment is verified.',
        approvalStatus: 'approved',
      },
    ])
    .onConflictDoNothing();

  await db.insert(whatsappLogs).values([
    { recipientPhone: '+91 98200 11223', messageType: 'ebook_delivery', content: 'Order NO-2026-1001 download link delivered via approved template.', status: 'sent' },
    { recipientPhone: '+91 97650 33445', messageType: 'ebook_delivery', content: 'Order NO-2026-1002 download link delivered via approved template.', status: 'sent' },
    { recipientPhone: '+91 99001 77889', messageType: 'ebook_delivery', content: 'Queued delivery pending Meta Cloud API token.', status: 'failed', errorDetails: 'WHATSAPP_ACCESS_TOKEN not configured.', retryCount: 1 },
  ]);

  // 14. Website Settings (general, branding, logos, header_footer, theme, delivery, email, whatsapp, tax, notifications, legal)
  const settingsEntries = [
    {
      key: 'general',
      groupName: 'general',
      value: {
        siteName: 'NOTEORBIT',
        description: 'Curated digital handbooks for engineers, founders, investors, and designers.',
        supportEmail: 'noteorbit.official@gmail.com',
        phone: '+91 98201 44120',
        announcement: 'New release: Distributed Systems Field Guide (2nd Edition) — Save 20% with code LAUNCH20',
        maintenanceMode: false,
        storefrontVisible: true,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        taxPercent: 18,
        taxLabel: 'GST',
        socialLinks: { twitter: 'https://x.com/noteorbit', instagram: 'https://instagram.com/noteorbit', linkedin: 'https://linkedin.com/company/noteorbit' },
      },
    },
    {
      key: 'branding',
      groupName: 'branding',
      value: {
        siteName: 'NOTEORBIT',
        tagline: 'Ideas engineered to stay on your desk.',
        description: 'Independent digital publishing house delivering concise, high-signal PDF handbooks with verified instant delivery.',
        primaryColor: '#172554',
        secondaryColor: '#2563EB',
        accentColor: '#14B8A6',
        fontFamily: 'Plus Jakarta Sans',
        buttonStyle: 'rounded',
        backgroundColor: '#F8FAFC',
      },
    },
    {
      key: 'logos',
      groupName: 'branding',
      value: {
        mainLogoUrl: '',
        darkLogoUrl: '',
        lightLogoUrl: '',
        faviconUrl: '',
      },
    },
    {
      key: 'header_footer',
      groupName: 'cms',
      value: {
        showAnnouncement: true,
        showSearch: true,
        showAccount: true,
        showCart: true,
        headerLinks: [
          { label: 'Catalog', href: '#catalog' },
          { label: 'Categories', href: '#categories' },
          { label: 'Bestsellers', href: '#bestsellers' },
          { label: 'Reviews', href: '#reviews' },
        ],
        footerAbout: 'NOTEORBIT publishes field-tested digital handbooks with clean typography, verified payment security, and instant delivery.',
        footerCopyright: '© 2026 NOTEORBIT Digital Publishing. All rights reserved.',
        footerQuickLinks: [
          { label: 'About Us', href: '#page:about-us' },
          { label: 'Contact', href: '#page:contact-us' },
          { label: 'FAQ', href: '#page:faq' },
        ],
        footerLegalLinks: [
          { label: 'Privacy Policy', href: '#page:privacy-policy' },
          { label: 'Terms & Conditions', href: '#page:terms-and-conditions' },
          { label: 'Refund Policy', href: '#page:refund-policy' },
        ],
      },
    },
    {
      key: 'theme',
      groupName: 'cms',
      value: {
        mode: 'light',
        primaryColor: '#172554',
        secondaryColor: '#2563EB',
        accentColor: '#14B8A6',
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 'base',
        borderRadius: 'md',
        buttonDesign: 'solid',
        cardStyle: 'bordered',
        layoutWidth: 'wide',
      },
    },
    {
      key: 'delivery',
      groupName: 'delivery',
      value: {
        autoDeliveryEnabled: true,
        linkExpiryHours: 72,
        maxDownloads: 5,
        emailDeliveryEnabled: true,
        whatsappDeliveryEnabled: true,
        maxRetryAttempts: 3,
      },
    },
    {
      key: 'email',
      groupName: 'channels',
      value: {
        provider: 'resend',
        senderName: 'NOTEORBIT Orders',
        senderEmail: 'orders@noteorbit.store',
        smtpHost: '',
        smtpPort: 587,
        secretEnvStatus: 'configured_via_env',
      },
    },
    {
      key: 'whatsapp',
      groupName: 'channels',
      value: {
        enabled: true,
        phoneNumberId: '',
        webhookUrl: '/api/webhooks/whatsapp',
        optInRequired: true,
        secretEnvStatus: 'configured_via_env',
      },
    },
    {
      key: 'security',
      groupName: 'security',
      value: {
        sessionTimeoutMinutes: 60,
        maxLoginAttempts: 5,
        rateLimitPerMinute: 120,
        requireVerifiedWebhookForDelivery: true,
        privatePdfAccessOnly: true,
      },
    },
  ];
  for (const s of settingsEntries) {
    await db.insert(websiteSettings).values(s).onConflictDoNothing();
  }

  // 15. Homepage Sections
  await db
    .insert(homepageSections)
    .values([
      { sectionKey: 'hero', type: 'hero', title: 'High-signal digital handbooks for builders', subtitle: 'Field-tested guides on systems architecture, SaaS strategy, wealth design, and UI craft. Instant verified delivery.', config: { ctaLabel: 'Browse Library', ctaLink: '#catalog' }, sortOrder: 1, isEnabled: true },
      { sectionKey: 'categories', type: 'categories', title: 'Browse by discipline', subtitle: 'Focused collections edited for working professionals.', config: {}, sortOrder: 2, isEnabled: true },
      { sectionKey: 'featured', type: 'featured', title: 'Featured editions', subtitle: 'Handpicked releases with lifetime edition updates.', config: { limit: 4 }, sortOrder: 3, isEnabled: true },
      { sectionKey: 'bestsellers', type: 'bestsellers', title: 'Bestsellers', subtitle: 'Most downloaded titles across engineering and product teams.', config: { limit: 4 }, sortOrder: 4, isEnabled: true },
      { sectionKey: 'promo_banner', type: 'promo_banner', title: 'Launch Promotion', subtitle: 'Apply code LAUNCH20 at checkout for 20% off orders above ₹499.', config: {}, sortOrder: 5, isEnabled: true },
      { sectionKey: 'testimonials', type: 'testimonials', title: 'Reader reviews', subtitle: 'Verified feedback from engineers, designers, and founders.', config: {}, sortOrder: 6, isEnabled: true },
      { sectionKey: 'faq', type: 'faq', title: 'Frequently asked questions', subtitle: 'Everything you need to know about verified checkout and secure PDF delivery.', config: {}, sortOrder: 7, isEnabled: true },
      { sectionKey: 'cta', type: 'cta', title: 'Build your reference shelf today', subtitle: 'Every purchase includes encrypted, time-limited download links sent immediately after payment verification.', config: { ctaLabel: 'Explore Catalog' }, sortOrder: 8, isEnabled: true },
    ])
    .onConflictDoNothing();

  // 16. Pages
  await db
    .insert(websitePages)
    .values([
      { title: 'About Us', slug: 'about-us', content: 'NOTEORBIT is an independent digital publishing studio focused on concise, deeply practical handbooks for software engineers, product leaders, investors, and designers.', status: 'published', metaTitle: 'About NOTEORBIT', metaDescription: 'Learn about NOTEORBIT digital publishing.' },
      { title: 'Contact Us', slug: 'contact-us', content: 'Questions about an order, invoice, or bulk team licensing? Reach our support desk at noteorbit.official@gmail.com or +91 98201 44120.', status: 'published', metaTitle: 'Contact NOTEORBIT', metaDescription: 'Support and licensing contact information.' },
      { title: 'Privacy Policy', slug: 'privacy-policy', content: 'We collect only the customer details necessary to verify payments, deliver purchased eBooks, and issue GST invoices. Payment credentials are handled exclusively by PCI-compliant gateways.', status: 'published', metaTitle: 'Privacy Policy', metaDescription: 'NOTEORBIT privacy commitments.' },
      { title: 'Terms & Conditions', slug: 'terms-and-conditions', content: 'Purchased PDF handbooks are licensed for individual use. Download tokens are time-limited and bound to verified paid orders.', status: 'published', metaTitle: 'Terms & Conditions', metaDescription: 'Store terms and digital license conditions.' },
      { title: 'Refund Policy', slug: 'refund-policy', content: 'If a duplicate charge occurs or a file is corrupted, contact us within 7 days for a full refund through the original payment gateway. Revoked orders invalidate prior download links.', status: 'published', metaTitle: 'Refund Policy', metaDescription: 'NOTEORBIT refund policy.' },
      { title: 'Shipping & Delivery Policy', slug: 'shipping-delivery-policy', content: 'All NOTEORBIT products are digital PDF eBooks. Time-limited download links are delivered automatically after verified server-side payment confirmation via email and optional WhatsApp.', status: 'published', metaTitle: 'Digital Delivery Policy', metaDescription: 'How NOTEORBIT delivers digital eBooks.' },
      { title: 'FAQ', slug: 'faq', content: 'How quickly do I receive my eBook? Immediately after your payment gateway confirms payment server-side. Manual UPI payments remain pending until verified.', status: 'published', metaTitle: 'FAQ', metaDescription: 'Frequently asked questions.' },
    ])
    .onConflictDoNothing();

  // 17. Media Library
  await db.insert(mediaLibrary).values([
    { filename: 'cover_system_design.jpg', originalName: 'Distributed Systems Cover.jpg', folder: 'covers', mimeType: 'image/jpeg', sizeBytes: 428100, storageUrl: '/src/assets/images/cover_system_design_1797837476576.jpg', isPrivate: false },
    { filename: 'cover_product_strategy.jpg', originalName: 'SaaS Playbook Cover.jpg', folder: 'covers', mimeType: 'image/jpeg', sizeBytes: 392400, storageUrl: '/src/assets/images/cover_product_strategy_1797837477804.jpg', isPrivate: false },
    { filename: 'cover_financial_mastery.jpg', originalName: 'Calm Capital Cover.jpg', folder: 'covers', mimeType: 'image/jpeg', sizeBytes: 365200, storageUrl: '/src/assets/images/cover_financial_mastery_1797837479266.jpg', isPrivate: false },
    { filename: 'cover_design_systems.jpg', originalName: 'Swiss Design Systems Cover.jpg', folder: 'covers', mimeType: 'image/jpeg', sizeBytes: 410800, storageUrl: '/src/assets/images/cover_design_systems_1797837478218.jpg', isPrivate: false },
    { filename: 'banner_hero_storefront.jpg', originalName: 'Storefront Hero Banner.jpg', folder: 'banners', mimeType: 'image/jpeg', sizeBytes: 618200, storageUrl: '/src/assets/images/banner_hero_storefront_1797837478972.jpg', isPrivate: false },
    { filename: 'avatar_admin_profile.jpg', originalName: 'Founder Profile Avatar.jpg', folder: 'avatars', mimeType: 'image/jpeg', sizeBytes: 284500, storageUrl: '/src/assets/images/avatar_admin_profile_1797837478660.jpg', isPrivate: false },
  ]);

  // 18. SEO Settings
  await db
    .insert(seoSettings)
    .values([
      {
        targetType: 'global',
        targetKey: 'global',
        metaTitle: 'NOTEORBIT — Digital Handbooks for Builders',
        metaDescription: 'Practical eBooks on engineering, SaaS product strategy, finance, and design systems with verified instant delivery.',
        keywords: 'ebooks, system design, saas playbook, design systems, personal finance',
        canonicalUrl: 'https://noteorbit.store',
        ogImageUrl: '/src/assets/images/banner_hero_storefront_1797837478972.jpg',
        robotsTxt: 'User-agent: *\nAllow: /\nDisallow: /api/admin/\nSitemap: https://noteorbit.store/sitemap.xml',
        structuredData: { '@context': 'https://schema.org', '@type': 'Organization', name: 'NOTEORBIT', url: 'https://noteorbit.store' },
      },
    ])
    .onConflictDoNothing();

  // 19. Revision History & Audit Logs
  await db.insert(revisionHistory).values([
    {
      entityType: 'branding',
      entityId: 'branding',
      action: 'Updated brand palette & tagline',
      adminEmail: 'noteorbit.official@gmail.com',
      adminName: 'Aarav Mehta',
      previousValue: { primaryColor: '#1E293B', secondaryColor: '#3B82F6' },
      updatedValue: { primaryColor: '#172554', secondaryColor: '#2563EB', accentColor: '#14B8A6' },
    },
    {
      entityType: 'ebook',
      entityId: String(insertedEbooks[0].id),
      action: 'Published Distributed Systems Field Guide',
      adminEmail: 'noteorbit.official@gmail.com',
      adminName: 'Aarav Mehta',
      previousValue: { status: 'draft' },
      updatedValue: { status: 'published', discountPriceCents: 89900 },
    },
  ]);

  await db.insert(auditLogs).values([
    {
      actorEmail: 'noteorbit.official@gmail.com',
      actorRole: 'super_admin',
      action: 'INITIALIZE_STORE',
      resourceType: 'system',
      resourceId: 'noteorbit',
      metadata: { seededCategories: 4, seededEbooks: 5, seededOrders: 12 },
      ipAddress: 'internal',
    },
    {
      actorEmail: 'priya.ops@noteorbit.store',
      actorRole: 'manager',
      action: 'COUPON_CREATED',
      resourceType: 'coupon',
      resourceId: 'LAUNCH20',
      metadata: { discountType: 'percentage', discountValue: 20 },
      ipAddress: 'internal',
    },
  ]);

  console.log('NOTEORBIT seed completed successfully.');
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
