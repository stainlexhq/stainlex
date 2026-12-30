import { createHash } from 'node:crypto';

import type { IGcsObjectWrite } from '../interfaces/i-gcs-object-write.js';
import type { IGcsUpload } from '../interfaces/i-gcs-upload.js';
import type { IGcsUploadMetadata } from '../interfaces/i-gcs-upload-metadata.js';

/**
 * Builds the upload of one object: the data alone, or with its metadata when it has a cache header.
 *
 * @remarks
 * A `media` upload carries no metadata, so a cache header needs a `multipart` one, a `multipart/related` body of the
 * metadata as JSON and then the data (https://docs.cloud.google.com/storage/docs/json_api/v1/objects/insert and
 * https://docs.cloud.google.com/storage/docs/uploading-objects, retrieved 2026-12-29). The boundary is the data's
 * SHA-256, which the data cannot contain, so the same object gives the same request.
 *
 * @param object - the object to write.
 * @returns the upload's kind, `Content-Type` and body.
 */
export function buildGcsUpload(object: IGcsObjectWrite): IGcsUpload {
  const data =
    typeof object.body === 'string' ? new TextEncoder().encode(object.body) : object.body;
  if (object.cacheControl === undefined) {
    return { uploadType: 'media', contentType: object.contentType, body: data };
  }
  const metadata: IGcsUploadMetadata = {
    name: object.name,
    contentType: object.contentType,
    cacheControl: object.cacheControl,
  };
  const boundary = createHash('sha256').update(data).digest('hex');
  const opening = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${object.contentType}`,
    '',
    '',
  ].join('\r\n');
  return {
    uploadType: 'multipart',
    contentType: `multipart/related; boundary=${boundary}`,
    body: Buffer.concat([Buffer.from(opening), data, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  };
}
