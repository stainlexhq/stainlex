import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  buildWebhookHeaders,
  deriveWebhookId,
  isWebhookSecret,
  signStandardWebhook,
} from './standard-webhook-signature.function.js';

/*
 * Reference vector, pasted from the Standard Webhooks libraries (read-only):
 * https://github.com/standard-webhooks/standard-webhooks/blob/main/libraries/go/webhook_test.go (TestWebhookSign) and
 * https://github.com/standard-webhooks/standard-webhooks/blob/main/libraries/javascript/src/webhook.test.ts
 * ("sign function works"). Retrieved 2026-12-18.
 */
const secret = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const messageId = 'msg_p5jXN8AQM9LWM0D4loKWxJek';
const timestampSeconds = 1614265330;
const body = '{"test": 2432232314}';
const expectedSignature = 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=';

describe('standard webhook signature (F48, appendix D.3)', () => {
  it('signs id.timestamp.body so a reference verifier accepts it', async () => {
    expect(await signStandardWebhook(secret, messageId, timestampSeconds, body)).toBe(
      expectedSignature,
    );
  });

  it('signs a multi-byte body over its UTF-8 bytes', async () => {
    const text = '{"label":"caf\u00e9 \u2713 \u{1F680}"}';
    const reference = createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64'))
      .update(Buffer.from(`${messageId}.${timestampSeconds}.${text}`, 'utf8'))
      .digest('base64');
    expect(await signStandardWebhook(secret, messageId, timestampSeconds, text)).toBe(
      `v1,${reference}`,
    );
  });

  it('accepts only whsec_ followed by non-empty base64 as a secret', () => {
    expect(isWebhookSecret(secret)).toBe(true);
    expect(isWebhookSecret('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw')).toBe(false);
    expect(isWebhookSecret('whsec_')).toBe(false);
    expect(isWebhookSecret('whsec_not base64!')).toBe(false);
    expect(isWebhookSecret('')).toBe(false);
  });

  it('stamps the headers from the clock in whole seconds', async () => {
    const clock = { now: (): Date => new Date(timestampSeconds * 1000 + 999) };
    expect(await buildWebhookHeaders(secret, messageId, body, clock)).toEqual({
      'content-type': 'application/json',
      'webhook-id': messageId,
      'webhook-timestamp': String(timestampSeconds),
      'webhook-signature': expectedSignature,
    });
  });

  it('derives the same webhook-id for the same run, channel and check, and another for any change', async () => {
    const id = await deriveWebhookId('run-1', 'ops', 'health');
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveWebhookId('run-1', 'ops', 'health')).toBe(id);
    expect(await deriveWebhookId('run-2', 'ops', 'health')).not.toBe(id);
    expect(await deriveWebhookId('run-1', 'ops', 'login')).not.toBe(id);
    expect(await deriveWebhookId('run-1', 'oncall', 'health')).not.toBe(id);
  });
});
