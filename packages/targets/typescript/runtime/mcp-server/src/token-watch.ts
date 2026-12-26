import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/** Told the status of the API's answer to one request. */
export type NoteStatus = (status: number) => void;

/** Methods whose requests change nothing, so that making a call again does no harm. */
const safeMethodPattern = /^(?:GET|HEAD|OPTIONS)$/i;

/**
 * Watches, for one HTTP request, whether the API refuses the token its caller sent.
 *
 * An MCP client gets a new token only when the MCP server itself answers 401. As a tool result, a token that has expired
 * would look like a call that fails for ever.
 */
export class TokenWatch {
  private isTokenRefused = false;
  /** Requests that may have changed something. A client that signs in again repeats the whole call, and so them too. */
  private writeCount = 0;

  /**
   * @param token the caller's own, or `null` when every credential that is sent is the caller's.
   * @param askForSignIn answers the HTTP request with 401; gives `false` when its answer has already begun.
   */
  constructor(
    private readonly token: string | null,
    private readonly askForSignIn: () => boolean,
  ) {}

  /**
   * Notes a request to the API that is about to be sent.
   *
   * @param authorization the value of its `Authorization` header, if it has one.
   * @returns what to tell the status of the answer.
   */
  noteRequest(httpMethod: string, authorization: string | null | undefined): NoteStatus {
    const isWrite = !safeMethodPattern.test(httpMethod);
    this.writeCount += isWrite ? 1 : 0;
    return (status) => {
      if (status !== 401) {
        return;
      }
      this.writeCount -= isWrite ? 1 : 0;
      this.isTokenRefused ||= this.token === null || authorization === `Bearer ${this.token}`;
    };
  }

  /** Watches what the API client sends itself, in place of its `fetch`. */
  readonly fetch: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const headers = new Headers(init?.headers ?? request?.headers);
    const noteStatus = this.noteRequest(
      init?.method ?? request?.method ?? 'GET',
      headers.get('authorization'),
    );
    const response = await fetch(input, init);
    noteStatus(response.status);
    return response;
  };

  /**
   * Ends a tool call. When the API refused the token, the HTTP request is answered with 401, and the result is not sent.
   * When that is too late, or would repeat what the call has done, the result says to sign in again instead.
   */
  finish(result: CallToolResult): CallToolResult {
    if (!this.isTokenRefused) {
      return result;
    }
    if (this.writeCount === 0 && this.askForSignIn()) {
      return result;
    }
    const notice =
      'The API no longer accepts the token this call was made with. Sign in again before the next call. Some requests of this call may have taken effect, so check that before you repeat them.';
    return { ...result, isError: true, content: [{ type: 'text', text: notice }, ...result.content] };
  }
}
