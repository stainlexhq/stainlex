/**
 * Test support (not shipped): a `fetch` that asks again when a server or the network fails for a moment, so one 503
 * does not fail a whole CI job (`pnpm reference:fetch`).
 */

/** How long to wait before each further attempt, in milliseconds. */
const retryWaitsMs: readonly number[] = [2_000, 8_000, 30_000];

/** The status of a server that is asked too often. */
const tooManyRequestsStatus = 429;

/** The first status of a fault of the server. */
const firstServerErrorStatus = 500;

/**
 * Makes one attempt and reads its whole body, so that a connection that breaks off is this attempt's error.
 *
 * @returns the response, whose body can still be read.
 */
async function requestWhole(
  fetcher: typeof fetch,
  request: Parameters<typeof fetch>,
): Promise<Response> {
  const response = await fetcher(...request);
  await response.clone().arrayBuffer();
  return response;
}

/**
 * Wraps a `fetch`: a 429, a 5xx and a network error are tried again, up to three times, each after a longer wait. Any
 * other answer, a 404 among them, is given at once.
 *
 * @param fetcher - makes one request.
 * @param wait - waits so many milliseconds.
 * @returns the `fetch`: it gives the last attempt's answer, or throws its error.
 */
export function createRetryingFetch(
  fetcher: typeof fetch,
  wait: (milliseconds: number) => Promise<void>,
): typeof fetch {
  return async (...request) => {
    for (const waitMs of retryWaitsMs) {
      try {
        const response = await requestWhole(fetcher, request);
        if (response.status !== tooManyRequestsStatus && response.status < firstServerErrorStatus) {
          return response;
        }
      } catch (error) {
        if (request[1]?.signal?.aborted === true) {
          throw error;
        }
      }
      await wait(waitMs);
    }
    return requestWhole(fetcher, request);
  };
}
