import type { ServerResponse } from 'node:http';

import { isForm, methodFieldPattern, readFormNames } from './request-rules';

/** What the gate keeps of the forms that code sends. Any other body passes through as it arrives. */
export const formLimits = {
  /** How many bytes one form may have. */
  formBytes: 8 * 1024 * 1024,
  /** How many bytes of forms one run may have under way at once. */
  runBytes: 32 * 1024 * 1024,
};

/** Why a form is not sent, in words for the code that sent it. */
export class FormRefusal extends Error {}

/** Reads the forms of one run before they are sent, because a field of a form can choose another HTTP method. */
export class GateForms {
  private heldBytes = 0;

  /**
   * Reads the body of a request when it is a form.
   *
   * @param response the answer to the request. Its form counts as held until this is over.
   * @param httpMethod the method of the request.
   * @param headers the headers as the API gets them.
   * @returns the bytes of the form as they came, or nothing when the body is not a form and is still to be read.
   * @throws FormRefusal when the form chooses a method, cannot be read, or is too long.
   */
  async read(response: ServerResponse, httpMethod: string, headers: Headers): Promise<Buffer | undefined> {
    if (!isForm(httpMethod, headers.get('content-type'))) {
      return undefined;
    }
    const form = await this.collect(response);
    const names = await readFormNames(form, httpMethod, headers);
    if (names === undefined) {
      throw new FormRefusal(
        'This form cannot be read, so it is not sent. Send it uncompressed, with the content type and the boundary that it has.',
      );
    }
    if (names.some((name) => methodFieldPattern.test(name))) {
      throw new FormRefusal('A call cannot choose another HTTP method in a form. Call that method itself.');
    }
    return form;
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
      if (length > formLimits.formBytes) {
        throw new FormRefusal(
          `A form may not be larger than ${formLimits.formBytes / 1024 / 1024} MB. Send less in one call.`,
        );
      }
      if (this.heldBytes > formLimits.runBytes) {
        throw new FormRefusal(
          `The forms under way are larger than ${formLimits.runBytes / 1024 / 1024} MB together. Send fewer at once.`,
        );
      }
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  }
}
