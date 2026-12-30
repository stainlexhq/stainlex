import type { IGcsUploadMetadata } from '../interfaces/i-gcs-upload-metadata.js';
import type { IFakeGcsObject } from './fake-gcs-server.spec-support.js';

/** One part of a `multipart/related` body, its bytes as latin1 text. */
interface IFakeGcsUploadPart {
  contentType: string;
  content: string;
}

/** Reads one part, from the line end after its boundary to the one before the next boundary. */
function readPart(part: string | undefined): IFakeGcsUploadPart {
  const [, contentType, content] =
    /^\r\nContent-Type: ([^\r\n]+)\r\n\r\n([^]*)\r\n$/.exec(part ?? '') ?? [];
  if (contentType === undefined || content === undefined) {
    throw new Error('A part of the multipart upload is missing or malformed');
  }
  return { contentType, content };
}

/**
 * Reads an upload as Cloud Storage does, for {@link FakeGcsServer}: the whole body of a `media` upload, or the
 * metadata and the bytes of a `multipart` one.
 *
 * @param uploadType - the `uploadType` query parameter.
 * @param contentType - the request's `Content-Type`.
 * @param body - the request's body.
 * @returns the object to keep, without its generation.
 * @throws when a `multipart` body is not two parts between its boundaries.
 */
export function readFakeGcsUpload(
  uploadType: string | null,
  contentType: string | undefined,
  body: Buffer,
): Omit<IFakeGcsObject, 'generation'> {
  if (uploadType !== 'multipart') {
    return { bytes: body, contentType: contentType ?? null, cacheControl: null };
  }
  const boundary = String(contentType).replace('multipart/related; boundary=', '');
  // latin1 maps each byte to one character, so the split keeps every byte.
  const [preamble, metadataPart, dataPart, closing] = body
    .toString('latin1')
    .split(`--${boundary}`);
  if (preamble !== '' || closing !== '--\r\n') {
    throw new Error('The multipart upload does not start and end with its boundary');
  }
  const metadata = JSON.parse(
    Buffer.from(readPart(metadataPart).content, 'latin1').toString('utf8'),
  ) as IGcsUploadMetadata;
  const data = readPart(dataPart);
  return {
    bytes: Buffer.from(data.content, 'latin1'),
    contentType: data.contentType,
    cacheControl: metadata.cacheControl,
  };
}
