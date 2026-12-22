import { describe, expect, it } from 'vitest';

import { readS3ClientConfig } from './s3-client-config.function.js';

describe('readS3ClientConfig (F48 M17, task 1250)', () => {
  it('keeps the default AWS endpoint when none is set', () => {
    expect(readS3ClientConfig({})).toEqual({});
    expect(
      readS3ClientConfig({
        STAINLEX_MONITOR_S3_ENDPOINT: '',
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'key',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toEqual({});
  });

  it('takes the endpoint, path-style, and the keys when both are set', () => {
    const endpoint = 'https://store.example.test';
    expect(readS3ClientConfig({ STAINLEX_MONITOR_S3_ENDPOINT: endpoint })).toEqual({
      endpoint,
      forcePathStyle: true,
    });
    expect(
      readS3ClientConfig({
        STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'key',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toEqual({
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: 'key', secretAccessKey: 'secret' },
    });
  });

  it('refuses exactly one key variable, naming the missing one and never a value', () => {
    const endpoint = 'https://store.example.test';
    expect(() =>
      readS3ClientConfig({
        STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'key-value',
      }),
    ).toThrow(/^STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY is not set/u);
    expect(() =>
      readS3ClientConfig({
        STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'secret-value',
      }),
    ).toThrow(/^STAINLEX_MONITOR_S3_ACCESS_KEY_ID is not set/u);
  });
});
