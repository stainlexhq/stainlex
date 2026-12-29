import type { IS3Location } from '../interfaces/i-s3-location.js';

/** The scheme of an S3 path. */
const s3PathScheme = 's3://';

const s3PathPattern = /^s3:\/\/([^/]+)\/(.*)$/;

/**
 * Whether a path points into S3; the routing report store sends these to it.
 *
 * @param path - a report file or report directory.
 * @returns `true` for a path that starts with `s3://`.
 */
export function isS3Path(path: string): boolean {
  return path.startsWith(s3PathScheme);
}

/**
 * Splits an `s3://<bucket>/<key>` path, the form both S3 stores take for their `path` and `directory`.
 *
 * @param path - the path from the runner's environment.
 * @returns the bucket and key; throws, naming the expected form and never echoing the path, when it is not one.
 */
export function parseS3Location(path: string): IS3Location {
  const match = s3PathPattern.exec(path);
  if (match === null) {
    throw new Error('the location is not of the form s3://<bucket>/<key>');
  }
  return { bucket: match[1] ?? '', key: match[2] ?? '' };
}
