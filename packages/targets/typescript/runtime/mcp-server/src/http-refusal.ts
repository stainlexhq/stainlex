/** Codes of JSON-RPC errors: those the specification fixes, and the one this server gives every other refusal. */
export const errorCodes = { notJson: -32700, notARequest: -32600, refused: -32000 };

/** Why an HTTP request is not answered, in words for whoever sent it. Its message never holds a value of the request. */
export class HttpRefusal extends Error {
  /**
   * @param status the status of the answer.
   * @param message what to change.
   * @param code the code of the JSON-RPC error.
   */
  constructor(
    readonly status: number,
    message: string,
    readonly code: number = errorCodes.refused,
  ) {
    super(message);
  }
}
