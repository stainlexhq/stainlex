import { describe, expect, it, vi } from 'vitest';

import { WebCryptoSecretSource } from './web-crypto.secret-source.js';

describe('WebCryptoSecretSource (F50, task 1746)', () => {
  it('gives 256 bits of the cryptographic source, each time new ones', () => {
    const draw = vi.spyOn(crypto, 'getRandomValues');
    const source = new WebCryptoSecretSource();
    const secrets = Array.from({ length: 100 }, () => source.createSecret());

    expect(draw).toHaveBeenCalledTimes(100);
    expect(draw.mock.calls.every(([bytes]) => bytes.byteLength === 32)).toBe(true);
    expect(new Set(secrets).size).toBe(100);
    for (const secret of secrets) {
      expect(secret).toMatch(/^[\w-]{43}$/);
    }
    draw.mockRestore();
  });

  it('keeps every bit in the text', () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, index) => 255 - index * 5);
    const draw = vi.spyOn(crypto, 'getRandomValues').mockImplementation((target) => {
      (target as Uint8Array).set(bytes);
      return target;
    });
    const secret = new WebCryptoSecretSource().createSecret();
    draw.mockRestore();

    expect(Buffer.from(secret, 'base64url')).toEqual(Buffer.from(bytes));
  });
});
