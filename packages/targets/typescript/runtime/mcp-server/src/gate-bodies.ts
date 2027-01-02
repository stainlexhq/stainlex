import type { ServerResponse } from 'node:http';

import { mayHoldFields, methodFieldPattern, readFieldNames } from './request-rules';

/** What the gate keeps of the forms, JSON and bodies in several parts that code sends. Any other body passes through. */
export const bodyLimits = {
  /** How many bytes one body may have. */
  bodyBytes: 8 * 1024 * 1024,
  /** How many bytes of bodies one run may have under way at once. */
  runBytes: 32 * 1024 * 1024,
};

/** Why a body is not sent, in words for the code that sent it. */
export class BodyRefusal extends Error {}

/** Reads the bodies with fields of one run before they are sent, because a field can choose another HTTP method. */
export class GateBodies {
  private heldBytes = 0;

  /**
   * Reads the body of a request when an API may read fields from it.
   *
   * @param response the answer to the request. The body counts as held until this is over.
   * @param httpMethod the method of the request.
   * @param headers the headers as the API gets them.
   * @returns the bytes of the body as they came, or nothing when it has no fields and is still to be read.
   * @throws BodyRefusal when the body chooses a method, cannot be read, or is too long.
   */
  async read(response: ServerResponse, httpMethod: string, headers: Headers): Promise<Buffer | undefined> {
    if (!mayHoldFields(httpMethod, headers.get('content-type'))) {
      return undefined;
    }
    const body = await this.collect(response);
    const names = await readFieldNames(body, httpMethod, headers);
    if (names === undefined) {
      throw new BodyRefusal(
        'The body of this request cannot be read, so it is not sent. Send valid JSON or a valid form, uncompressed and in UTF-8, with the content type that it has.',
      );
    }
    if (names.some((name) => methodFieldPattern.test(name))) {
      throw new BodyRefusal(
        'A call cannot choose another HTTP method with a field of its body. Call that method itself.',
      );
    }
    return body;
  }

  /** Collects a body, and counts it until its request is answered. */
  private async collect(response: ServerResponse): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let length = 0;
    response.once('close', () => {
      this.heldBytes -= length;
    });
    // Left open when it is refused, or the sender would lose the answer with the connection.
    for await (const chunk of response.req.iterator({ destroyOnReturn: false })) {
      const bytes = chunk as Buffer;
      length += bytes.length;
      this.heldBytes += bytes.length;
      if (length > bodyLimits.bodyBytes) {
        throw new BodyRefusal(
          `A form or JSON may not be larger than ${bodyLimits.bodyBytes / 1024 / 1024} MB. Send less in one call.`,
        );
      }
      if (this.heldBytes > bodyLimits.runBytes) {
        throw new BodyRefusal(
          `The forms and JSON under way are larger than ${bodyLimits.runBytes / 1024 / 1024} MB together. Send fewer at once.`,
        );
      }
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  }
}
