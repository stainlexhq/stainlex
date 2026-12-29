import type { CustomFetch } from 'openid-client';

import { collectBytes } from './collect-bytes.function.js';

/** The most a provider's answer may have. Its description, its keys and a token have a few kilobytes each. */
const maxAnswerBytes = 256 * 1024;

/**
 * Keeps a provider, or whoever answers in its place, from filling the memory of the server.
 *
 * @param fetchFromProvider - makes the calls.
 * @returns the same, but it rejects as for a lost connection when an answer has more than 256 KB, without reading the rest.
 */
export function limitAnswerSize(fetchFromProvider: CustomFetch): CustomFetch {
  return async (address, options) => {
    const answer = await fetchFromProvider(address, options);
    if (answer.body === null) {
      return answer;
    }
    const reader = answer.body.getReader();
    try {
      const body = await collectBytes(
        reader,
        maxAnswerBytes,
        () => new TypeError('The answer is too large.'),
      );
      return new Response(body, { status: answer.status, headers: answer.headers });
    } catch (error) {
      // Nobody waits for the rest.
      void reader.cancel().catch(() => undefined);
      throw error;
    }
  };
}
