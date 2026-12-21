import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  customers,
  deliveries,
  downloadTokens,
  ebooks,
  emailLogs,
  emailTemplates,
  orderItems,
  orders,
  revisionHistory,
  websiteSettings,
  whatsappLogs,
  whatsappTemplates,
} from '../db/schema.ts';
import {
  canDeliverOrder,
  formatMoney,
  generateDownloadTokenPair,
  renderTemplate,
} from '../lib/domain.ts';
import { evaluateIntegrationEnv, getSafeChannelStatus } from './envConfig.ts';

export async function logAudit(params: {
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? '',
      metadata: params.metadata ?? {},
      ipAddress: params.ipAddress ?? '',
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function logRevision(params: {
  entityType: string;
  entityId: string;
  action: string;
  adminEmail: string;
  adminName: string;
  previousValue?: Record<string, unknown> | null;
  updatedValue?: Record<string, unknown> | null;
}) {
  try {
    await db.insert(revisionHistory).values({
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      adminEmail: params.adminEmail,
      adminName: params.adminName,
      previousValue: params.previousValue ?? null,
      updatedValue: params.updatedValue ?? null,
    });
  } catch (err) {
    console.error('Failed to write revision history:', err);
  }
}

export async function getSettingValue<T extends Record<string, unknown>>(
  key: string,
  fallback: T,
): Promise<T> {
  const [row] = await db
    .select()
    .from(websiteSettings)
    .where(eq(websiteSettings.key, key))
    .limit(1);
  return (row?.value as T | undefined) ?? fallback;
}

export function getChannelConfigurationStatus() {
  return getSafeChannelStatus();
}

/**
 * Dispatches email via Resend API when real RESEND_API_KEY is set, otherwise SMTP
 * via nodemailer when real SMTP credentials are set, otherwise keeps email in
 * mock_disabled mode without sending any outbound request.
 */
export async function sendEmailNotification(params: {
  to: string;
  subject: string;
  body: string;
  templateKey: string;
  orderId?: number | null;
}): Promise<{ sent: boolean; error?: string }> {
  const env = evaluateIntegrationEnv();
  const fromEmail = env.email.fromAddress;

  if (!env.resend.configured && env.smtp.configured) {
    const { sendSmtpEmail } = await import('./advancedServices.ts');
    return sendSmtpEmail(params);
  }

  if (!env.resend.apiKey) {
    const error = 'Email service in mock_disabled mode (missing or dummy placeholder RESEND_API_KEY / SMTP credentials). No real email was sent.';
    await db.insert(emailLogs).values({
      recipient: params.to,
      subject: params.subject,
      templateKey: params.templateKey,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: error,
      retryCount: 0,
    });
    return { sent: false, error };
  }

  const resendKey = env.resend.apiKey;

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        text: params.body,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      await db.insert(emailLogs).values({
        recipient: params.to,
        subject: params.subject,
        templateKey: params.templateKey,
        orderId: params.orderId ?? null,
        status: 'failed',
        errorDetails: `Resend HTTP ${resp.status}: ${errText.slice(0, 300)}`,
        retryCount: 0,
      });
      return { sent: false, error: `Email delivery failed (HTTP ${resp.status}).` };
    }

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
    const message = err instanceof Error ? err.message : 'Network error sending email';
    await db.insert(emailLogs).values({
      recipient: params.to,
      subject: params.subject,
      templateKey: params.templateKey,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: message,
      retryCount: 0,
    });
    return { sent: false, error: message };
  }
}

/**
 * Dispatches WhatsApp template message via Meta Cloud API when configured.
 * Honors WhatsApp opt-in requirements and logs honest status when credentials are absent.
 */
export async function sendWhatsAppNotification(params: {
  toPhone: string;
  messageType: string;
  content: string;
  orderId?: number | null;
  optInConfirmed: boolean;
}): Promise<{ sent: boolean; error?: string }> {
  if (!params.optInConfirmed) {
    const error = 'Customer has not opted in to WhatsApp notifications.';
    await db.insert(whatsappLogs).values({
      recipientPhone: params.toPhone,
      messageType: params.messageType,
      content: params.content,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: error,
      retryCount: 0,
    });
    return { sent: false, error };
  }

  const waEnv = evaluateIntegrationEnv().whatsapp;
  const phoneId = waEnv.phoneNumberId;
  const accessToken = waEnv.accessToken;
  if (!phoneId || !accessToken) {
    const error = 'WhatsApp Business API in mock_disabled mode (missing or dummy placeholder credentials). No real message was sent.';
    await db.insert(whatsappLogs).values({
      recipientPhone: params.toPhone,
      messageType: params.messageType,
      content: params.content,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: error,
      retryCount: 0,
    });
    return { sent: false, error };
  }

  try {
    const normalizedPhone = params.toPhone.replace(/[^0-9]/g, '');
    const resp = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: normalizedPhone,
        type: 'text',
        text: { body: params.content },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      await db.insert(whatsappLogs).values({
        recipientPhone: params.toPhone,
        messageType: params.messageType,
        content: params.content,
        orderId: params.orderId ?? null,
        status: 'failed',
        errorDetails: `WhatsApp HTTP ${resp.status}: ${errText.slice(0, 300)}`,
        retryCount: 0,
      });
      return { sent: false, error: `WhatsApp delivery failed (HTTP ${resp.status}).` };
    }
    await db.insert(whatsappLogs).values({
      recipientPhone: params.toPhone,
      messageType: params.messageType,
      content: params.content,
      orderId: params.orderId ?? null,
      status: 'sent',
      errorDetails: '',
      retryCount: 0,
    });
    return { sent: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error sending WhatsApp message';
    await db.insert(whatsappLogs).values({
      recipientPhone: params.toPhone,
      messageType: params.messageType,
      content: params.content,
      orderId: params.orderId ?? null,
      status: 'failed',
      errorDetails: message,
      retryCount: 0,
    });
    return { sent: false, error: message };
  }
}

/**
 * Idempotent digital delivery pipeline.
 * Strictly requires verified successful payment (`canDeliverOrder`).
 */
export async function deliverPaidOrder(orderId: number, baseUrl: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new Error('Order not found');
  if (!canDeliverOrder(order)) {
    throw new Error('Cannot deliver an order before payment is verified as successful.');
  }

  const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
  if (!customer) throw new Error('Customer record missing');

  const items = await db
    .select({
      orderItemId: orderItems.id,
      ebookId: orderItems.ebookId,
      titleSnapshot: orderItems.titleSnapshot,
      maxDownloads: ebooks.maxDownloads,
    })
    .from(orderItems)
    .innerJoin(ebooks, eq(orderItems.ebookId, ebooks.id))
    .where(eq(orderItems.orderId, order.id));

  const deliveryCfg = await getSettingValue('delivery', {
    autoDeliveryEnabled: true,
    linkExpiryHours: 72,
    maxDownloads: 5,
    emailDeliveryEnabled: true,
    whatsappDeliveryEnabled: true,
    maxRetryAttempts: 3,
  });

  const expiresAt = new Date(Date.now() + Number(deliveryCfg.linkExpiryHours || 72) * 3600_000);
  const generatedLinks: string[] = [];

  for (const item of items) {
    const pair = generateDownloadTokenPair();
    await db.insert(downloadTokens).values({
      tokenHash: pair.tokenHash,
      orderId: order.id,
      ebookId: item.ebookId,
      customerId: customer.id,
      maxDownloads: Number(item.maxDownloads || deliveryCfg.maxDownloads || 5),
      downloadsUsed: 0,
      expiresAt,
    });
    generatedLinks.push(`${baseUrl.replace(/\/+$/, '')}/api/downloads/${pair.rawToken}`);
  }

  const mergeVars = {
    customer_name: customer.name,
    order_id: order.orderNumber,
    ebook_name: items.map((i) => i.titleSnapshot).join(', '),
    download_link: generatedLinks[0] ?? '',
    order_amount: formatMoney(order.totalCents, order.currency),
  };

  let emailSent = false;
  let whatsappSent = false;
  const errors: string[] = [];

  if (deliveryCfg.emailDeliveryEnabled) {
    const [tpl] = await db.select().from(emailTemplates).where(eq(emailTemplates.key, 'ebook_delivery')).limit(1);
    const subject = renderTemplate(tpl?.subject ?? 'Your eBook is ready: {{ebook_name}}', mergeVars);
    const body = renderTemplate(
      tpl?.body ?? 'Hi {{customer_name}}, download {{ebook_name}}: {{download_link}}',
      mergeVars,
    );
    const result = await sendEmailNotification({
      to: customer.email,
      subject,
      body,
      templateKey: 'ebook_delivery',
      orderId: order.id,
    });
    emailSent = result.sent;
    if (!result.sent && result.error) errors.push(result.error);
  }

  if (deliveryCfg.whatsappDeliveryEnabled && customer.phone) {
    const [waTpl] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.key, 'ebook_delivery_wa')).limit(1);
    const content = renderTemplate(
      waTpl?.body ?? 'Hi {{customer_name}}, order {{order_id}} ready: {{download_link}}',
      mergeVars,
    );
    const result = await sendWhatsAppNotification({
      toPhone: customer.phone,
      messageType: 'ebook_delivery',
      content,
      orderId: order.id,
      optInConfirmed: customer.whatsappOptIn,
    });
    whatsappSent = result.sent;
    if (!result.sent && result.error) errors.push(result.error);
  }

  const deliveryStatus = emailSent || whatsappSent ? 'delivered' : 'failed';

  const [existing] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).limit(1);
  if (existing) {
    await db
      .update(deliveries)
      .set({
        status: deliveryStatus,
        emailSent: existing.emailSent || emailSent,
        whatsappSent: existing.whatsappSent || whatsappSent,
        retryCount: existing.retryCount + 1,
        lastError: errors.join(' | '),
        deliveredAt: deliveryStatus === 'delivered' ? new Date() : existing.deliveredAt,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, existing.id));
  } else {
    await db.insert(deliveries).values({
      orderId: order.id,
      customerId: customer.id,
      status: deliveryStatus,
      emailSent,
      whatsappSent,
      retryCount: 0,
      lastError: errors.join(' | '),
      deliveredAt: deliveryStatus === 'delivered' ? new Date() : null,
    });
  }

  await db
    .update(orders)
    .set({
      status: deliveryStatus === 'delivered' ? 'delivered' : 'paid',
      deliveryStatus,
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id));

  return { deliveryStatus, emailSent, whatsappSent, linksGenerated: generatedLinks.length, errors };
}
