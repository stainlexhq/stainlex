import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';

import { describe, expect, it } from 'vitest';

import { SecretMask } from '../../runtime/mcp-server/src/secret-mask.js';

/** The template that hides the credentials of a code call (F31, M9 task 778). */

const secret = 'aab-aab-aac';

const createMask = (): SecretMask => {
  const mask = new SecretMask();
  mask.add(secret);
  return mask;
};

describe('SecretMask', () => {
  it('hides a value in a stream wherever the chunks are cut, and keeps the length', async () => {
    // It starts twice before it is whole, which a search that gives up at the first difference misses.
    const input = Buffer.from(`x aab-${secret} y ${secret}${secret} aab-aab`);
    const expected = input.toString().replaceAll(secret, '*'.repeat(secret.length));
    for (let size = 1; size <= input.length; size += 1) {
      const chunks = Array.from({ length: Math.ceil(input.length / size) }, (_, index) =>
        input.subarray(index * size, (index + 1) * size),
      );
      const masked = await text(Readable.from(chunks).pipe(createMask().createStream()));

      expect(masked).toBe(expected);
    }
  });

  it('holds back nothing that cannot be the start of a value', async () => {
    const stream = createMask().createStream();
    stream.write('data: 1\n\n');
    // No more input comes, and what came is there to read.
    await new Promise((resolve) => stream.once('readable', resolve));

    expect(String(stream.read())).toBe('data: 1\n\n');
  });

  it('hides a value as a URL and as JSON write it, and leaves a short one', () => {
    const mask = new SecretMask();
    mask.add('pass word/1"');
    mask.add('eu');

    expect(mask.maskText('a=pass%20word%2F1%22&b="pass word/1\\"" eu')).toBe(
      `a=${'*'.repeat(18)}&b="${'*'.repeat(13)}" eu`,
    );
  });
});
