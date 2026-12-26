import { describe, expect, it } from 'vitest';

import { createRetryingFetch } from './retrying-fetch.mjs';

/** What one attempt gives: a status, a body that breaks off, or a network error. */
type Attempt = number | 'broken body' | Error;

const url = 'https://reference.invalid/file';

/** A scripted server, and what was asked of it. */
interface IFetchScript {
  readonly run: () => Promise<Response>;
  readonly waits: readonly number[];
  readonly countRequests: () => number;
}

/** Answers with each attempt in turn, and records the requests and the waits. */
function createScript(attempts: readonly Attempt[], init?: RequestInit): IFetchScript {
  const waits: number[] = [];
  let requests = 0;
  const fetcher = createRetryingFetch(
    () => {
      const attempt = attempts[requests];
      requests += 1;
      if (attempt instanceof Error) {
        return Promise.reject(attempt);
      }
      if (attempt === 'broken body') {
        const body = new ReadableStream({
          pull: (controller): void => {
            controller.error(new TypeError('terminated'));
          },
        });
        return Promise.resolve(new Response(body));
      }
      return Promise.resolve(
        new Response(`answer ${String(requests)}`, { status: attempt ?? 599 }),
      );
    },
    (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  );
  return {
    run: (): Promise<Response> => fetcher(url, init),
    waits,
    countRequests: (): number => requests,
  };
}

describe('createRetryingFetch', () => {
  it.each([[429], [500], [503], ['broken body' as const], [new TypeError('fetch failed')]])(
    'asks again after %s, and gives the answer whole',
    async (first) => {
      const script = createScript([first, 200]);

      const response = await script.run();

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('answer 2');
      expect(script.waits).toHaveLength(1);
    },
  );

  it.each([[200], [404], [403]])('takes %s as the answer, at once', async (status) => {
    const script = createScript([status]);

    expect((await script.run()).status).toBe(status);
    expect(script.countRequests()).toBe(1);
    expect(script.waits).toEqual([]);
  });

  it('waits longer each time, then gives the last answer', async () => {
    const script = createScript([503, 503, 503, 503, 200]);

    expect((await script.run()).status).toBe(503);
    expect(script.countRequests()).toBe(4);
    expect(script.waits).toEqual([2_000, 8_000, 30_000]);
  });

  it('throws the last network error', async () => {
    const failure = new TypeError('fetch failed');
    const script = createScript([503, failure, failure, failure]);

    await expect(script.run()).rejects.toBe(failure);
  });

  it('does not ask again for a request its caller has stopped', async () => {
    const stopped = new Error('stopped');
    const script = createScript([stopped, 200], { signal: AbortSignal.abort() });

    await expect(script.run()).rejects.toBe(stopped);
    expect(script.countRequests()).toBe(1);
  });
});
