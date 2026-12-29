import { describe, expect, it } from 'vitest';

import { s3StoreVariables } from '../constants/s3-store-variables.constant.js';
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

describe.each([
  ['page', s3StoreVariables.page, 'STAINLEX_STATUS_S3'],
  ['backup', s3StoreVariables.backup, 'STAINLEX_STATUS_BACKUP_S3'],
])('readS3ClientConfig for the %s store (F50, task 1732)', (_role, store, prefix) => {
  const keys = { [`${prefix}_ACCESS_KEY_ID`]: 'key', [`${prefix}_SECRET_ACCESS_KEY`]: 'secret' };
  const credentials = { accessKeyId: 'key', secretAccessKey: 'secret' };
  const endpoint = 'https://store.example.test';

  it('takes a key pair without an endpoint', () => {
    expect(readS3ClientConfig(keys, store)).toEqual({ followRegionRedirects: true, credentials });
  });

  it('uses the standard AWS credentials when a store has none of its own', () => {
    const otherStores = {
      STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
      STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
      STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'monitor-secret',
    };
    expect(readS3ClientConfig(otherStores, store)).toEqual({ followRegionRedirects: true });
  });

  it('signs for the region auto at an endpoint unless AWS_REGION is set', () => {
    const variables = { ...keys, [`${prefix}_ENDPOINT`]: endpoint };
    const config = { endpoint, forcePathStyle: true, credentials };

    expect(readS3ClientConfig(variables, store)).toEqual({ ...config, region: 'auto' });
    expect(readS3ClientConfig({ ...variables, AWS_REGION: '' }, store).region).toBe('auto');
    expect(readS3ClientConfig({ ...variables, AWS_REGION: 'eu-west-2' }, store)).toEqual({
      ...config,
      region: 'eu-west-2',
    });
  });

  it.each([{}, { [`${prefix}_ENDPOINT`]: endpoint }])(
    'refuses half a key pair by the name of the missing variable',
    (variables) => {
      expect(() =>
        readS3ClientConfig({ ...variables, [`${prefix}_ACCESS_KEY_ID`]: 'key-value' }, store),
      ).toThrow(
        new Error(`${prefix}_SECRET_ACCESS_KEY is not set: set it with its key id, or neither`),
      );
      expect(() =>
        readS3ClientConfig(
          { ...variables, [`${prefix}_SECRET_ACCESS_KEY`]: 'secret-value' },
          store,
        ),
      ).toThrow(
        new Error(`${prefix}_ACCESS_KEY_ID is not set: set it with its secret, or neither`),
      );
    },
  );
});
