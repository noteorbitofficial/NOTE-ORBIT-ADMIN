import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateIntegrationEnv,
  getSafeChannelStatus,
  isPlaceholderEnvValue,
  readRealEnvValue,
} from './envConfig';

test('isPlaceholderEnvValue rejects empty and dummy placeholders while accepting real values', () => {
  assert.equal(isPlaceholderEnvValue(undefined), true);
  assert.equal(isPlaceholderEnvValue(''), true);
  assert.equal(isPlaceholderEnvValue('   '), true);
  assert.equal(isPlaceholderEnvValue('DUMMY_RAZORPAY_KEY_ID'), true);
  assert.equal(isPlaceholderEnvValue('PLACEHOLDER_WHATSAPP_TOKEN'), true);
  assert.equal(isPlaceholderEnvValue('YOUR_SMTP_PASSWORD'), true);
  assert.equal(isPlaceholderEnvValue('MY_GEMINI_API_KEY'), true);
  assert.equal(isPlaceholderEnvValue('REPLACE_WITH_REAL_KEY'), true);
  assert.equal(isPlaceholderEnvValue('smtp.example.com'), true);
  assert.equal(isPlaceholderEnvValue('real_prod_value_123'), false);
});

test('evaluateIntegrationEnv puts dummy or missing credentials in mock_disabled mode', () => {
  const dummyEnv = {
    RAZORPAY_KEY_ID: 'DUMMY_RAZORPAY_KEY_ID',
    RAZORPAY_KEY_SECRET: 'DUMMY_RAZORPAY_KEY_SECRET',
    RAZORPAY_WEBHOOK_SECRET: 'DUMMY_RAZORPAY_WEBHOOK_SECRET',
    CASHFREE_APP_ID: 'DUMMY_CASHFREE_APP_ID',
    CASHFREE_SECRET_KEY: 'DUMMY_CASHFREE_SECRET_KEY',
    CASHFREE_WEBHOOK_SECRET: 'DUMMY_CASHFREE_WEBHOOK_SECRET',
    PHONEPE_MERCHANT_ID: 'DUMMY_PHONEPE_MERCHANT_ID',
    PHONEPE_SALT_KEY: 'DUMMY_PHONEPE_SALT_KEY',
    RESEND_API_KEY: 'DUMMY_RESEND_API_KEY',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'DUMMY_SMTP_USER',
    SMTP_PASS: 'DUMMY_SMTP_PASS',
    WHATSAPP_PHONE_NUMBER_ID: 'DUMMY_WHATSAPP_PHONE_NUMBER_ID',
    WHATSAPP_ACCESS_TOKEN: 'DUMMY_WHATSAPP_ACCESS_TOKEN',
    TWO_FACTOR_ENCRYPTION_KEY: 'DUMMY_TWO_FACTOR_ENCRYPTION_KEY',
  };

  const snap = evaluateIntegrationEnv(dummyEnv);
  assert.equal(snap.razorpay.mode, 'mock_disabled');
  assert.equal(snap.razorpay.configured, false);
  assert.equal(snap.razorpay.webhookSecret, null);
  assert.equal(snap.cashfree.mode, 'mock_disabled');
  assert.equal(snap.phonepe.mode, 'mock_disabled');
  assert.equal(snap.email.mode, 'mock_disabled');
  assert.equal(snap.email.activeProvider, 'mock_disabled');
  assert.equal(snap.whatsapp.mode, 'mock_disabled');
  assert.equal(snap.twoFactor.mode, 'ephemeral_fallback');
  assert.equal(readRealEnvValue(dummyEnv, 'RAZORPAY_KEY_ID'), null);
});

test('evaluateIntegrationEnv activates live mode only when all required real credentials exist', () => {
  const liveEnv = {
    RAZORPAY_KEY_ID: 'rzp_test_realkey123',
    RAZORPAY_KEY_SECRET: 'actual_secret_value_abc',
    RAZORPAY_WEBHOOK_SECRET: 'actual_wh_secret_xyz',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_USER: 'orders@krntrader.store',
    SMTP_PASS: 'app_specific_password_val',
    WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
    WHATSAPP_ACCESS_TOKEN: 'wa_test_live_token_999000111',
  };

  const snap = evaluateIntegrationEnv(liveEnv);
  assert.equal(snap.razorpay.mode, 'live');
  assert.equal(snap.razorpay.configured, true);
  assert.equal(snap.email.mode, 'live');
  assert.equal(snap.email.activeProvider, 'smtp');
  assert.equal(snap.smtp.port, 465);
  assert.equal(snap.whatsapp.mode, 'live');
  assert.equal(snap.cashfree.mode, 'mock_disabled');

  const safe = getSafeChannelStatus(liveEnv);
  assert.equal(safe.razorpay, true);
  assert.equal(safe.email, true);
  assert.equal(safe.cashfree, false);
  assert.equal(JSON.stringify(safe).includes('actual_secret_value_abc'), false);
});
