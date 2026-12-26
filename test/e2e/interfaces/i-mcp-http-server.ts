import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';

/** The shapes of the end-to-end suite of the generated MCP server's HTTP transport (M9 tasks 751 and 752). */

/** Where a server listens. */
export interface IMcpHttpTarget {
  /** The port on 127.0.0.1. */
  readonly port: number;
  /** The socket or named pipe, in place of the port. */
  readonly socketPath?: string;
}

/** A generated server that serves HTTP. */
export interface IMcpHttpServer extends IMcpHttpTarget {
  /** Its address. */
  readonly url: string;
  /** Reads what it has logged. */
  log(): string;
  /** Asks it to stop, as SIGTERM does. */
  requestStop(): void;
  /** Waits until it has ended, and gives its exit code. */
  waitForExit(): Promise<number | null>;
  /** Ends it at once. */
  kill(): Promise<void>;
}

/** One raw request. */
export interface IMcpRequestOptions {
  readonly method?: string;
  readonly path?: string;
  readonly headers?: OutgoingHttpHeaders;
  readonly body?: string;
}

/** The answer to a raw request. */
export interface IMcpAnswer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** An API on this machine that says who called it. */
export interface IMcpFakeApi {
  readonly url: string;
  /** The `Authorization` header of each request, in order. */
  readonly credentials: string[];
  close(): Promise<void>;
}
