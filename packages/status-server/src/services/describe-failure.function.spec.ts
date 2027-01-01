import { describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { FeedReadTimedOutException } from '../exceptions/feed-read-timed-out.exception.js';
import { describeError, describeFailure } from './describe-failure.function.js';

/** @returns an error with these lines of its way through the code. */
function createError(message: string, ...frames: string[]): Error {
  const error = new TypeError(message);
  error.stack = [`TypeError: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join('\n');
  return error;
}

describe('describeError (F50)', () => {
  it('names the error and the place in our code it came from', () => {
    function failInside(): never {
      throw new RangeError('sentinel-secret');
    }
    expect(failInside).toThrow(RangeError);
    try {
      failInside();
    } catch (error) {
      expect(describeError(error)).toMatch(
        /^RangeError at failInside \(describe-failure\.function\.spec\.ts:\d+\)$/u,
      );
    }
  });

  it('looks past the code of others, but finds stainlex where npm installs it', () => {
    const error = createError(
      'fetch failed',
      'node:internal/deps/undici/undici:14902:13',
      'process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      'async Client.send (/app/node_modules/@aws-sdk/client-s3/dist/index.js:7:9)',
      'async FeedReader.read (file:///app/node_modules/@stainlex/cli/dist/chunk-A1.js:210:7)',
      'async Tick.run (file:///app/node_modules/@stainlex/cli/dist/chunk-A1.js:300:7)',
    );
    expect(describeError(error)).toBe('TypeError at FeedReader.read (chunk-A1.js:210)');
    const onWindows = createError(
      'x',
      String.raw`send (C:\app\node_modules\@aws-sdk\client-s3\index.js:7:9)`,
      'read (C:/app/ours.js:2:1)',
    );
    expect(describeError(onWindows)).toBe('TypeError at read (ours.js:2)');
    const nameless = createError('x', String.raw`C:\Program Files (x86)\stainlex\serve.js:3:1`);
    expect(describeError(nameless)).toBe('TypeError at serve.js:3');
  });

  it.each([
    ['async new Store.<anonymous> (/app/ours.js:2:1)', 'Store.<anonymous> (ours.js:2)'],
    ['Store.#open [as open] (/app/ours.js:2:1)', 'Store.#open (ours.js:2)'],
    [String.raw`open (C:\Program Files (x86)\ours.js:2:1)`, 'open (ours.js:2)'],
    ['async file:///app/ours-2.mjs:2:1', 'ours-2.mjs:2'],
    ['/app/a folder/ours.js:2:1', 'ours.js:2'],
  ])('reads the place in "%s"', (frame, place) => {
    expect(describeError(createError('x', frame))).toBe(`TypeError at ${place}`);
  });

  it.each(['async Promise.all (index 0)', 'open (/app/ours.js:2)', 'open (<anonymous>)', ''])(
    'finds no place in "%s"',
    (frame) => {
      expect(describeError(createError('x', frame))).toBe('TypeError');
    },
  );

  it.each([
    ['the word new', 'new '.repeat(100_000)],
    ['dashes', '-'.repeat(100_000)],
  ])('takes no longer for a line with many times %s', (_what, frame) => {
    const error = createError('x', frame);
    const startedAt = readThreadTimeMs();

    expect(describeError(error)).toBe('TypeError');
    expect(readThreadTimeMs() - startedAt).toBeLessThan(500);
  });

  it('never repeats the text of an error, even one that looks like a place', () => {
    const text = 'no\n    at secretToken (secret.js:1:1)';
    expect(describeError(createError(text, 'read (/app/ours.js:2:1)'))).toBe(
      'TypeError at read (ours.js:2)',
    );
    const changed = createError(text, 'read (/app/ours.js:2:1)');
    changed.message = 'another';
    expect(describeError(changed)).toBe('TypeError');
    expect(describeError('sentinel-secret')).toBe('string');
  });
});

describe('describeFailure (F50)', () => {
  it('repeats only what stainlex wrote for people', () => {
    const refusal = new FeedReadTimedOutException();
    expect(describeFailure(refusal)).toBe(refusal.message);
    expect(describeFailure(createError('sentinel', 'read (/app/ours.js:2:1)'))).toBe(
      'An internal fault: TypeError at read (ours.js:2).',
    );
  });
});
