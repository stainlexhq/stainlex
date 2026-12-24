import { MonitorHistoryInvalidException } from '@stainlex/monitor';

import type { IS3Location } from '../interfaces/i-s3-location.js';
import { parseGcsPath } from './gcs-path.function.js';
import { parseS3Location } from './s3-location.function.js';

/** The scheme of an S3 history location. */
const s3HistoryScheme = 's3://';

/** An S3 path that is a bucket alone, with no slash after it. */
const bareBucketPattern = /^s3:\/\/[^/]+$/;

/**
 * A URL scheme at the start of a value: two characters at least, so a Windows drive (`C:/…`) is a directory, not a
 * scheme.
 */
const urlSchemePattern = /^[a-z][a-z0-9+.-]+:\/\//i;

/**
 * Splits an S3 history location, `s3://<bucket>/<prefix>` or a bare `s3://<bucket>` (the prefix is then empty), as
 * `gs://<bucket>` is accepted with or without its slash.
 *
 * @param history - the `--history` or `STAINLEX_MONITOR_HISTORY` value.
 * @returns the bucket and the key prefix.
 * @throws Error when it has no bucket (`s3:///x`).
 */
export function parseS3HistoryLocation(history: string): IS3Location {
  return parseS3Location(bareBucketPattern.test(history) ? `${history}/` : history);
}

/**
 * Whether a history location is an S3 path, `s3://<bucket>/<prefix>` (the prefix may be empty, and so may the slash
 * before it).
 *
 * @param history - the `--history` or `STAINLEX_MONITOR_HISTORY` value.
 * @returns `true` when it names a bucket in that form.
 */
export function isS3HistoryLocation(history: string): boolean {
  if (!history.startsWith(s3HistoryScheme)) {
    return false;
  }
  try {
    parseS3HistoryLocation(history);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks a history location before anything runs (F48 M17, appendix §C.1), as `requireMonitorLocation` checks the
 * location: a directory, `s3://<bucket>[/<prefix>]` or `gs://<bucket>[/<prefix>]`. Any other URL scheme is refused, so a
 * mistyped store never turns into a directory of that name.
 *
 * @param history - the `--history` or `STAINLEX_MONITOR_HISTORY` value.
 * @returns the same value.
 * @throws MonitorHistoryInvalidException, a usage error (exit `2`), when it is empty, an S3 path with no bucket, a Cloud Storage path with no bucket, or a URL of another scheme.
 */
export function requireRunHistoryLocation(history: string): string {
  const hasScheme = urlSchemePattern.test(history);
  const isDirectory = !hasScheme && history.trim() !== '';
  const isGcsLocation = parseGcsPath(history) !== null;
  if (!isDirectory && !isS3HistoryLocation(history) && !isGcsLocation) {
    throw new MonitorHistoryInvalidException();
  }
  return history;
}
