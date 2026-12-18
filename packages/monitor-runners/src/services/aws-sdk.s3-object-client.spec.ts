import {
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';

import { AwsSdkS3ObjectClient } from './aws-sdk.s3-object-client.js';

const accessDenied = new S3ServiceException({
  name: 'AccessDenied',
  $fault: 'client',
  $metadata: { httpStatusCode: 403 },
  message: 'Access Denied',
});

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
});
