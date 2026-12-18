import type { IClock } from '@stainlex/writer-kit';

import type { IWebhookHeaders } from '../interfaces/i-webhook-headers.js';

const secretPrefix = 'whsec_';
const encoder = new TextEncoder();

/**
 * Encodes bytes as base64 with `btoa`, so the Workers bundle needs no `Buffer`.
 *
 * @param bytes - the bytes to encode.
 * @returns standard base64 with padding.
 */
function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes));
}

/**
 * Signs a webhook the Standard Webhooks v1 way (appendix D.3, SW-SPEC): HMAC-SHA256 over `id.timestamp.body`, keyed
 * with the base64-decoded part of the secret after `whsec_`, through Web Crypto so it runs in the Workers bundle.
 *
 * @param secret - the signing secret as `whsec_` plus base64.
 * @param webhookId - the `webhook-id`.
 * @param timestampSeconds - the `webhook-timestamp`, Unix seconds.
 * @param body - the exact request body that is sent.
 * @returns `v1,<base64 signature>`.
 */
export async function signStandardWebhook(
  secret: string,
  webhookId: string,
  timestampSeconds: number,
  body: string,
): Promise<string> {
  const keyBytes = Uint8Array.from(
    atob(secret.slice(secretPrefix.length)),
    (char) => char.codePointAt(0) ?? 0,
  );
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${webhookId}.${timestampSeconds}.${body}`),
  );
  return `v1,${toBase64(new Uint8Array(signature))}`;
}

/**
 * Derives the `webhook-id` of one delivery: a SHA-256 hash of the run, the channel and the check, so a retry of the
 * same delivery carries the same id and a receiver can de-duplicate (appendix D.3). Hex has no `.`, which an id must
 * not contain.
 *
 * @param runId - the run's id.
 * @param channel - the alert channel's name.
 * @param check - the check's name.
 * @returns 64 lower-case hex characters.
 */
export async function deriveWebhookId(
  runId: string,
  channel: string,
  check: string,
): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    encoder.encode(JSON.stringify([runId, channel, check])),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Builds the headers of one signed delivery, stamping the time from `IClock`.
 *
 * @param secret - the signing secret as `whsec_` plus base64.
 * @param webhookId - the `webhook-id`, from `deriveWebhookId`.
 * @param body - the exact request body that is sent.
 * @param clock - the only source of the signing time.
 * @returns the four headers; the timestamp is whole seconds.
 */
export async function buildWebhookHeaders(
  secret: string,
  webhookId: string,
  body: string,
  clock: IClock,
): Promise<IWebhookHeaders> {
  const timestampSeconds = Math.floor(clock.now().getTime() / 1000);
  return {
    'content-type': 'application/json',
    'webhook-id': webhookId,
    'webhook-timestamp': String(timestampSeconds),
    'webhook-signature': await signStandardWebhook(secret, webhookId, timestampSeconds, body),
  };
}
