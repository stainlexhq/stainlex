import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';

import { AwsSdkS3ObjectClient } from './aws-sdk.s3-object-client.js';

const accessDenied = new S3ServiceException({
  name: 'AccessDenied',
  $fault: 'client',
  $metadata: { httpStatusCode: 403 },
  message: 'Access Denied',
});

/** Bytes that are not UTF-8 text, as a logo's are. */
const logoBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);

/** When the listed objects were last written. */
const earlier = new Date('2026-12-27T10:00:00.000Z');
const later = new Date('2026-12-28T10:00:00.000Z');

/** @returns the SDK's error for a request S3 answered with this code and status. */
function s3Refusal(name: string, httpStatusCode: number): S3ServiceException {
  return new S3ServiceException({
    name,
    $fault: 'client',
    $metadata: { httpStatusCode },
    message: name,
  });
}

/** Gives pieces of one byte each: 1, 2 and so on. */
async function* givePieces(count: number): AsyncGenerator<Uint8Array> {
  for (let piece = 1; piece <= count; piece += 1) {
    await Promise.resolve();
    yield new Uint8Array([piece]);
  }
}

describe('AwsSdkS3ObjectClient', () => {
  it('reads a NoSuchKey answer as a missing object and rethrows a 403', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send');
    const client = new AwsSdkS3ObjectClient(sdk);

    send.mockRejectedValueOnce(new NoSuchKey({ message: 'missing', $metadata: {} }));
    expect(await client.getObject('bucket', 'state.json')).toBeNull();

    send.mockRejectedValueOnce(accessDenied);
    await expect(client.getObject('bucket', 'state.json')).rejects.toThrow('Access Denied');
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(GetObjectCommand);
  });

  it('lists every page of a prefix', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi
      .spyOn(sdk, 'send')
      .mockResolvedValueOnce({
        $metadata: {},
        Contents: [{ Key: 'a' }],
        NextContinuationToken: 'next',
      } as never)
      .mockResolvedValueOnce({ $metadata: {}, Contents: [{ Key: 'b' }] } as never);

    const keys = await new AwsSdkS3ObjectClient(sdk).listKeys('bucket', 'reports/');

    expect(keys).toEqual(['a', 'b']);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(ListObjectsV2Command);
  });

  it('sends the preconditions and reads a 412 as a refused write', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send');
    const client = new AwsSdkS3ObjectClient(sdk);

    send.mockResolvedValueOnce({ $metadata: {} } as never);
    expect(
      await client.putObjectIf('bucket', 'k', 'body', {
        contentType: 'application/json',
        ifMatch: '"e"',
      }),
    ).toBe(true);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(PutObjectCommand);
    expect((send.mock.calls[0]?.[0] as PutObjectCommand).input.IfMatch).toBe('"e"');

    send.mockRejectedValueOnce(
      new S3ServiceException({
        name: 'PreconditionFailed',
        $fault: 'client',
        $metadata: { httpStatusCode: 412 },
        message: 'At least one of the pre-conditions you specified did not hold',
      }),
    );
    expect(
      await client.putObjectIf('bucket', 'k', 'body', {
        contentType: 'application/json',
        ifNoneMatch: '*',
      }),
    ).toBe(false);

    send.mockRejectedValueOnce(accessDenied);
    await expect(
      client.putObjectIf('bucket', 'k', 'body', {
        contentType: 'application/json',
        ifNoneMatch: '*',
      }),
    ).rejects.toThrow('Access Denied');
  });

  it('reads an object with its ETag and a missing key as null', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send');
    const client = new AwsSdkS3ObjectClient(sdk);

    send.mockResolvedValueOnce({
      $metadata: {},
      ETag: '"abc"',
      Body: { transformToString: () => Promise.resolve('text') },
    } as never);
    expect(await client.readObject('bucket', 'k')).toEqual({ text: 'text', etag: '"abc"' });

    send.mockRejectedValueOnce(new NoSuchKey({ message: 'missing', $metadata: {} }));
    expect(await client.readObject('bucket', 'k')).toBeNull();
  });

  it('reads the bytes of an object and a missing key as null', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send');
    const client = new AwsSdkS3ObjectClient(sdk);
    const bytes = Uint8Array.from([0x89, 0x50, 0xff]);

    send.mockResolvedValueOnce({
      $metadata: {},
      Body: { transformToByteArray: () => Promise.resolve(bytes) },
    } as never);
    expect(await client.readObjectBytes('bucket', 'k')).toEqual(bytes);

    send.mockRejectedValueOnce(new NoSuchKey({ message: 'missing', $metadata: {} }));
    expect(await client.readObjectBytes('bucket', 'k')).toBeNull();
  });

  it('writes bytes with a cache header and a condition', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send').mockResolvedValue({ $metadata: {}, ETag: '"new"' } as never);
    const client = new AwsSdkS3ObjectClient(sdk);

    const etag = await client.writeObject('site', 'assets/logo.png', logoBytes, {
      contentType: 'image/png',
      cacheControl: 'public, max-age=30',
      ifMatch: '"old"',
    });
    await client.writeObject('site', 'emergency/a.json', logoBytes, {
      contentType: 'application/json',
      ifNoneMatch: '*',
    });

    expect(etag).toBe('"new"');
    expect((send.mock.calls[0]?.[0] as PutObjectCommand).input).toEqual({
      Bucket: 'site',
      Key: 'assets/logo.png',
      Body: logoBytes,
      ContentType: 'image/png',
      CacheControl: 'public, max-age=30',
      IfMatch: '"old"',
    });
    expect((send.mock.calls[1]?.[0] as PutObjectCommand).input.IfNoneMatch).toBe('*');
  });

  it.each([
    ['PreconditionFailed', 412],
    ['ConditionalRequestConflict', 409],
    ['NoSuchKey', 404],
  ])('answers null when S3 refuses a condition with %s', async (name, httpStatusCode) => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    vi.spyOn(sdk, 'send').mockRejectedValueOnce(s3Refusal(name, httpStatusCode));

    const etag = await new AwsSdkS3ObjectClient(sdk).writeObject('site', 'k', logoBytes, {
      contentType: 'image/png',
      ifMatch: '"old"',
    });

    expect(etag).toBeNull();
  });

  it.each([
    ['AccessDenied', 403],
    ['NoSuchBucket', 404],
  ])('rejects a write that fails with %s', async (name, httpStatusCode) => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    vi.spyOn(sdk, 'send').mockRejectedValueOnce(s3Refusal(name, httpStatusCode));

    await expect(
      new AwsSdkS3ObjectClient(sdk).writeObject('site', 'k', logoBytes, {
        contentType: 'image/png',
        ifMatch: '"old"',
      }),
    ).rejects.toThrow(name);
  });

  it('lists keys with their entity tags across pages', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi
      .spyOn(sdk, 'send')
      .mockResolvedValueOnce({
        $metadata: {},
        Contents: [{ Key: 'a', ETag: '"1"', LastModified: earlier, Size: 5 }],
        NextContinuationToken: 'next',
      } as never)
      .mockResolvedValueOnce({
        $metadata: {},
        Contents: [{ Key: 'b', ETag: '"2"', LastModified: later, Size: 7 }],
      } as never);

    const objects = await new AwsSdkS3ObjectClient(sdk).listObjects('site', '');

    expect(objects).toEqual([
      { key: 'a', etag: '"1"', modifiedAt: earlier, sizeBytes: 5 },
      { key: 'b', etag: '"2"', modifiedAt: later, sizeBytes: 7 },
    ]);
    expect((send.mock.calls[1]?.[0] as ListObjectsV2Command).input.ContinuationToken).toBe('next');
  });

  it('refuses an answer without an entity tag', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi.spyOn(sdk, 'send');
    const client = new AwsSdkS3ObjectClient(sdk);

    send.mockResolvedValueOnce({ $metadata: {} } as never);
    await expect(
      client.writeObject('site', 'a', logoBytes, { contentType: 'image/png' }),
    ).rejects.toThrow('a without an entity tag');

    send.mockResolvedValueOnce({ $metadata: {}, Contents: [{ Key: 'a' }] } as never);
    await expect(client.listObjects('site', '')).rejects.toThrow('a without an entity tag');
  });

  it('refuses a listing without a modification time', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    vi.spyOn(sdk, 'send').mockResolvedValueOnce({
      $metadata: {},
      Contents: [{ Key: 'a', ETag: '"1"' }],
    } as never);

    await expect(new AwsSdkS3ObjectClient(sdk).listObjects('site', '')).rejects.toThrow(
      'The store listed a without a modification time',
    );
  });

  it('writes an object in pieces, which count once all are there', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi
      .spyOn(sdk, 'send')
      .mockResolvedValueOnce({ $metadata: {}, UploadId: 'upload' } as never)
      .mockResolvedValueOnce({ $metadata: {}, ETag: '"one"' } as never)
      .mockResolvedValueOnce({ $metadata: {}, ETag: '"two"' } as never)
      .mockResolvedValueOnce({ $metadata: {} } as never);

    await new AwsSdkS3ObjectClient(sdk).writePieces('bucket', 'key', givePieces(2), 'type/x');

    const commands = send.mock.calls.map(([command]) => command);
    const target = { Bucket: 'bucket', Key: 'key' };
    expect(commands.map(({ input }) => input)).toEqual([
      { ...target, ContentType: 'type/x' },
      { ...target, UploadId: 'upload', PartNumber: 1, Body: new Uint8Array([1]) },
      { ...target, UploadId: 'upload', PartNumber: 2, Body: new Uint8Array([2]) },
      {
        ...{ ...target, UploadId: 'upload' },
        MultipartUpload: {
          Parts: [
            { PartNumber: 1, ETag: '"one"' },
            { PartNumber: 2, ETag: '"two"' },
          ],
        },
      },
    ]);
    expect(commands[0]).toBeInstanceOf(CreateMultipartUploadCommand);
    expect(commands[1]).toBeInstanceOf(UploadPartCommand);
    expect(commands[3]).toBeInstanceOf(CompleteMultipartUploadCommand);
  });

  it('aborts an upload that a piece of failed, and gives the reason', async () => {
    const sdk = new S3Client({ region: 'eu-west-2' });
    const send = vi
      .spyOn(sdk, 'send')
      .mockResolvedValueOnce({ $metadata: {}, UploadId: 'upload' } as never)
      .mockRejectedValueOnce(accessDenied)
      .mockRejectedValueOnce(new Error('and no abort either'));

    const writing = new AwsSdkS3ObjectClient(sdk).writePieces('b', 'k', givePieces(3), 'type/x');

    await expect(writing).rejects.toBe(accessDenied);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AbortMultipartUploadCommand);
  });
});
