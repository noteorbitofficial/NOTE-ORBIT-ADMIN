export type IntegrationMode = 'live' | 'mock_disabled';

export interface ServiceEnvStatus {
  configured: boolean;
  mode: IntegrationMode;
  missingOrPlaceholder: string[];
}

export interface IntegrationEnvSnapshot {
  razorpay: ServiceEnvStatus & {
    keyId: string | null;
    keySecret: string | null;
    webhookSecret: string | null;
    webhookConfigured: boolean;
  };
  cashfree: ServiceEnvStatus & {
    appId: string | null;
    secretKey: string | null;
    webhookSecret: string | null;
    webhookConfigured: boolean;
    env: 'sandbox' | 'live';
  };
  phonepe: ServiceEnvStatus & {
    merchantId: string | null;
    saltKey: string | null;
    saltIndex: string;
    webhookConfigured: boolean;
    env: 'sandbox' | 'live';
  };
  customGateway: ServiceEnvStatus & {
    secret: string | null;
    webhookConfigured: boolean;
  };
  resend: ServiceEnvStatus & {
    apiKey: string | null;
  };
  smtp: ServiceEnvStatus & {
    host: string | null;
    port: number;
    user: string | null;
    pass: string | null;
  };
  email: ServiceEnvStatus & {
    fromAddress: string;
    activeProvider: 'resend' | 'smtp' | 'mock_disabled';
  };
  whatsapp: ServiceEnvStatus & {
    phoneNumberId: string | null;
    accessToken: string | null;
    webhookVerifyToken: string | null;
  };
  twoFactor: {
    persistentKeyConfigured: boolean;
    mode: 'persistent' | 'ephemeral_fallback';
  };
  downloadTokenSecretConfigured: boolean;
}

const PLACEHOLDER_PREFIXES = [
  'DUMMY_',
  'PLACEHOLDER_',
  'YOUR_',
  'MY_',
  'REPLACE_',
  'CHANGE_ME',
  'SAMPLE_',
  'MOCK_',
  'FAKE_',
];

const PLACEHOLDER_EXACT = new Set([
  'dummy',
  'placeholder',
  'changeme',
  'replace_me',
  'todo',
  'tbd',
  'none',
  'null',
  'undefined',
  'smtp.example.com',
  'example.com',
]);

/**
 * Returns true when an environment variable is unset, blank, or clearly a dummy
 * placeholder copied from `.env.example`. Placeholder values are NEVER used as
 * active API keys, SMTP credentials, or webhook signing secrets.
 */
export function isPlaceholderEnvValue(raw: string | undefined | null): boolean {
  if (raw === undefined || raw === null) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  if (PLACEHOLDER_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
  if (PLACEHOLDER_EXACT.has(trimmed.toLowerCase())) return true;
  if (upper.includes('PLACEHOLDER') || upper.includes('REPLACE_WITH')) return true;
  return false;
}

export function readRealEnvValue(
  env: Record<string, string | undefined>,
  key: string,
): string | null {
  const raw = env[key];
  if (isPlaceholderEnvValue(raw)) return null;
  return raw!.trim();
}

function buildStatus(
  env: Record<string, string | undefined>,
  requiredKeys: string[],
): ServiceEnvStatus {
  const missingOrPlaceholder = requiredKeys.filter((k) => readRealEnvValue(env, k) === null);
  const configured = missingOrPlaceholder.length === 0;
  return {
    configured,
    mode: configured ? 'live' : 'mock_disabled',
    missingOrPlaceholder,
  };
}

/**
 * Evaluates backend integration credentials safely without mutating `env`
 * and without crashing when optional payment or messaging credentials are
 * missing or set to dummy placeholders.
 */
export function evaluateIntegrationEnv(
  env: Record<string, string | undefined> = process.env,
): IntegrationEnvSnapshot {
  const rzKeyId = readRealEnvValue(env, 'RAZORPAY_KEY_ID');
  const rzKeySecret = readRealEnvValue(env, 'RAZORPAY_KEY_SECRET');
  const rzWebhookSecret = readRealEnvValue(env, 'RAZORPAY_WEBHOOK_SECRET');
  const rzStatus = buildStatus(env, ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']);

  const cfAppId = readRealEnvValue(env, 'CASHFREE_APP_ID');
  const cfSecretKey = readRealEnvValue(env, 'CASHFREE_SECRET_KEY');
  const cfWebhookSecret = readRealEnvValue(env, 'CASHFREE_WEBHOOK_SECRET');
  const cfStatus = buildStatus(env, ['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'CASHFREE_WEBHOOK_SECRET']);

  const ppMerchantId = readRealEnvValue(env, 'PHONEPE_MERCHANT_ID');
  const ppSaltKey = readRealEnvValue(env, 'PHONEPE_SALT_KEY');
  const ppSaltIndex = readRealEnvValue(env, 'PHONEPE_SALT_INDEX') ?? '1';
  const ppStatus = buildStatus(env, ['PHONEPE_MERCHANT_ID', 'PHONEPE_SALT_KEY']);

  const customSecret = readRealEnvValue(env, 'CUSTOM_GATEWAY_SECRET');
  const customStatus = buildStatus(env, ['CUSTOM_GATEWAY_SECRET']);

  const resendApiKey = readRealEnvValue(env, 'RESEND_API_KEY');
  const resendStatus = buildStatus(env, ['RESEND_API_KEY']);

  const smtpHost = readRealEnvValue(env, 'SMTP_HOST');
  const smtpUser = readRealEnvValue(env, 'SMTP_USER');
  const smtpPass = readRealEnvValue(env, 'SMTP_PASS');
  const parsedPort = Number(env['SMTP_PORT'] || 587);
  const smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const smtpStatus = buildStatus(env, ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']);

  const emailConfigured = resendStatus.configured || smtpStatus.configured;
  const activeEmailProvider: 'resend' | 'smtp' | 'mock_disabled' = resendStatus.configured
    ? 'resend'
    : smtpStatus.configured
      ? 'smtp'
      : 'mock_disabled';
  const fromAddress = readRealEnvValue(env, 'EMAIL_FROM_ADDRESS') ?? 'orders@krntrader.store';

  const waPhoneId = readRealEnvValue(env, 'WHATSAPP_PHONE_NUMBER_ID');
  const waAccessToken = readRealEnvValue(env, 'WHATSAPP_ACCESS_TOKEN');
  const waVerifyToken = readRealEnvValue(env, 'WHATSAPP_WEBHOOK_VERIFY_TOKEN');
  const waStatus = buildStatus(env, ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN']);

  const twoFactorConfigured = readRealEnvValue(env, 'TWO_FACTOR_ENCRYPTION_KEY') !== null;
  const dlSecretConfigured = readRealEnvValue(env, 'DOWNLOAD_TOKEN_SECRET') !== null;

  return {
    razorpay: {
      ...rzStatus,
      keyId: rzKeyId,
      keySecret: rzKeySecret,
      webhookSecret: rzWebhookSecret,
      webhookConfigured: rzWebhookSecret !== null,
    },
    cashfree: {
      ...cfStatus,
      appId: cfAppId,
      secretKey: cfSecretKey,
      webhookSecret: cfWebhookSecret,
      webhookConfigured: cfWebhookSecret !== null,
      env: env['CASHFREE_ENV'] === 'live' ? 'live' : 'sandbox',
    },
    phonepe: {
      ...ppStatus,
      merchantId: ppMerchantId,
      saltKey: ppSaltKey,
      saltIndex: ppSaltIndex,
      webhookConfigured: ppSaltKey !== null,
      env: env['PHONEPE_ENV'] === 'live' ? 'live' : 'sandbox',
    },
    customGateway: {
      ...customStatus,
      secret: customSecret,
      webhookConfigured: customSecret !== null,
    },
    resend: {
      ...resendStatus,
      apiKey: resendApiKey,
    },
    smtp: {
      ...smtpStatus,
      host: smtpHost,
      port: smtpPort,
      user: smtpUser,
      pass: smtpPass,
    },
    email: {
      configured: emailConfigured,
      mode: emailConfigured ? 'live' : 'mock_disabled',
      missingOrPlaceholder: emailConfigured
        ? []
        : Array.from(new Set([...resendStatus.missingOrPlaceholder, ...smtpStatus.missingOrPlaceholder])),
      fromAddress,
      activeProvider: activeEmailProvider,
    },
    whatsapp: {
      ...waStatus,
      phoneNumberId: waPhoneId,
      accessToken: waAccessToken,
      webhookVerifyToken: waVerifyToken,
    },
    twoFactor: {
      persistentKeyConfigured: twoFactorConfigured,
      mode: twoFactorConfigured ? 'persistent' : 'ephemeral_fallback',
    },
    downloadTokenSecretConfigured: dlSecretConfigured,
  };
}

/**
 * Secret-free summary safe for API responses and startup logs.
 * Contains ONLY boolean flags, mode names, and variable names — never values.
 */
export function getSafeChannelStatus(env: Record<string, string | undefined> = process.env) {
  const snap = evaluateIntegrationEnv(env);
  return {
    razorpay: snap.razorpay.configured,
    cashfree: snap.cashfree.configured,
    phonepe: snap.phonepe.configured,
    custom: snap.customGateway.configured,
    email: snap.email.configured,
    resend: snap.resend.configured,
    smtp: snap.smtp.configured,
    whatsapp: snap.whatsapp.configured,
    modes: {
      razorpay: snap.razorpay.mode,
      cashfree: snap.cashfree.mode,
      phonepe: snap.phonepe.mode,
      custom: snap.customGateway.mode,
      email: snap.email.mode,
      emailProvider: snap.email.activeProvider,
      whatsapp: snap.whatsapp.mode,
      twoFactor: snap.twoFactor.mode,
    },
  };
}

export function logSafeIntegrationStartupSummary() {
  const snap = evaluateIntegrationEnv(process.env);
  const entries = [
    `razorpay=${snap.razorpay.mode}`,
    `cashfree=${snap.cashfree.mode}`,
    `phonepe=${snap.phonepe.mode}`,
    `custom=${snap.customGateway.mode}`,
    `email=${snap.email.mode}(${snap.email.activeProvider})`,
    `whatsapp=${snap.whatsapp.mode}`,
    `2fa_key=${snap.twoFactor.mode}`,
  ];
  console.log(`[envConfig] Integration modes: ${entries.join(' | ')}`);
}
