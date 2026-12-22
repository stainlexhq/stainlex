import { MonitorHistoryInvalidException } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { isS3HistoryLocation, requireRunHistoryLocation } from './run-history-location.function.js';

describe('requireRunHistoryLocation (F48 M17, task 1213)', () => {
  it('takes a directory, an s3://<bucket>[/<prefix>] path and a gs://<bucket>[/<prefix>] path', () => {
    for (const history of [
      '.stainlex/history',
      'C:\\monitor\\history',
      's3://hist/',
      's3://hist/team',
      's3://hist',
      'gs://hist',
      'gs://hist/team',
    ]) {
      expect(requireRunHistoryLocation(history)).toBe(history);
    }
  });

  it('refuses an empty value, an S3 path with no bucket, a Cloud Storage path with no bucket, and any other scheme, as a usage error', () => {
    for (const history of [
      '',
      '  ',
      's3:///team',
      'gs://',
      'gs:///team',
      'r2://hist',
      'https://hist.example.test/',
    ]) {
      expect(() => requireRunHistoryLocation(history)).toThrow(MonitorHistoryInvalidException);
    }
  });

  it('is a usage error, exit 2', () => {
    expect(new MonitorHistoryInvalidException()).toMatchObject({
      code: 'invalidHistory',
      exitCode: 2,
    });
  });

  it('never echoes the value', () => {
    expect(() => requireRunHistoryLocation('https://user:pass@hist.example.test/')).toThrow(
      'The history location is not usable: give a directory, s3://<bucket>[/<prefix>] or gs://<bucket>[/<prefix>].',
    );
  });

  it('tells an S3 path from a directory', () => {
    expect(isS3HistoryLocation('s3://hist/team')).toBe(true);
    expect(isS3HistoryLocation('history/s3://hist')).toBe(false);
  });
});
