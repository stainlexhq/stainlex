import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRequestLimits, IUploadLimits } from '../interfaces/i-request-limits.js';
import { collectBytes } from './collect-bytes.function.js';
import { withinTime } from './within-time.function.js';

/**
 * Reads the body of a request into memory, within the limits (F50, design part 3 §15).
 *
 * @param request - the request as it came in.
 * @param limits - the most bytes and the longest time.
 * @returns the same request with a body that is whole; the request itself when it has none. Rejects with
 *   `RequestRefusedException`: 413 for a body over the limit, without reading the rest of it, 408 for one that is too
 *   slow, 400 for one that breaks off.
 */
export async function readRequestBody(
  request: Request,
  limits: Pick<IRequestLimits, 'maxBodyBytes' | 'bodyTimeoutMs'> & Partial<IUploadLimits>,
): Promise<Request> {
  const toLimitError = (): RequestRefusedException =>
    new RequestRefusedException(413, new Map(), limits.tooLargeWords);
  if (request.body === null) {
    return request;
  }
  if (Number(request.headers.get('Content-Length')) > limits.maxBodyBytes) {
    throw toLimitError();
  }
  const reader = request.body.getReader();
  try {
    const body = await withinTime(
      collectBytes(reader, limits.maxBodyBytes, toLimitError),
      limits.bodyTimeoutMs,
      () => new RequestRefusedException(408),
    );
    return new Request(request.url, { method: request.method, headers: request.headers, body });
  } catch (error) {
    // Nobody waits for the rest, and a client that left cannot be told.
    void reader.cancel().catch(() => undefined);
    throw error instanceof RequestRefusedException ? error : new RequestRefusedException(400);
  }
}
