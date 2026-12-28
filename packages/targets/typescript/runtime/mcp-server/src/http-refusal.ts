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

/** Refuses a token or a key that the API has refused, so that the client asks its user to sign in again. */
export class TokenRefusal extends HttpRefusal {
  constructor() {
    super(401, 'The API does not accept this token, or no longer. Sign in again.');
  }
}

/** The two headers in which a caller gives settings. */
export interface SettingsHeaders {
  /** A JSON object of environment variables of the API client. */
  environment: string;
  /** A JSON object of the permissions the caller limits itself to. */
  permissions: string;
}

/**
 * Refuses the two settings headers where they are not taken. Ignored, a call would run without what they ask for.
 *
 * @param isSent whether the request has a header of this name.
 * @throws HttpRefusal naming the headers.
 */
export function refuseSettings(
  { environment, permissions }: SettingsHeaders,
  isSent: (name: string) => boolean,
): void {
  const sent = [environment, permissions].filter(isSent);
  if (sent.length > 0) {
    throw new HttpRefusal(
      400,
      `This server does not take the ${sent.join(' and ')} header. Leave it out, and send a credential in a header of its own.`,
    );
  }
}

/** Gives what a request that is refused, or that failed, is answered with: a status, and a JSON-RPC error as JSON. */
export function toErrorAnswer(error: unknown): { status: number; body: string } {
  const { status, code, message } =
    error instanceof HttpRefusal ? error : (
      new HttpRefusal(500, 'The MCP server could not answer this request. Try again.')
    );
  return { status, body: JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }) };
}
