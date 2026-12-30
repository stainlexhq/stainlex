import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

import type { RequestHandlerService } from '@stainlex/status-server';
// By its own path: the commands that need no admin load this package too.
import { securityHeaders } from '@stainlex/status-server/security-headers';

import type { IRunningHttpServer } from '../interfaces/i-running-http-server.js';
import { AfterAnswerService } from './after-answer.service.js';

/** The limits of Node's own parser, before a request reaches the handler (F50, design part 3 §15). */
const connectionLimits = {
  /** The most bytes of the first line and the headers together. */
  maxHeaderSize: 16 * 1024,
  /** How long the headers may take. */
  headersTimeout: 10_000,
  /** How long the whole request may take, also when the answer is sent already. */
  requestTimeout: 30_000,
  /** How often the two are checked. */
  connectionsCheckingInterval: 2_000,
  /** How long a connection stays open for the next request. */
  keepAliveTimeout: 5_000,
};

/** How long a connection may be still, such as one whose client does not read the answer. */
const idleTimeoutMs = 60_000;

/** How long the requests in flight may take once the server closes. */
const closeGraceMs = 10_000;

/**
 * What the address of every request begins with. The server never learns its own name from the `Host` header, which
 * anybody can write; links and return addresses are built from `adminUrl`.
 */
const requestOrigin = 'http://admin.invalid';

/** The status for what Node's parser refuses; everything else is 400. */
const parserErrorStatus: ReadonlyMap<string, string> = new Map([
  ['ERR_HTTP_REQUEST_TIMEOUT', '408 Request Timeout'],
  ['HPE_HEADER_OVERFLOW', '431 Request Header Fields Too Large'],
]);

/**
 * Runs a request handler of the admin on Node (F50, design part 1 §3): the only file that knows `node:http`. It turns a
 * request of Node into a web `Request` and the `Response` back, and decides nothing else.
 */
export class NodeHttpServerService {
  /** The connections with an answer under way, into which nothing else may be written. */
  private readonly answering = new WeakSet<Socket>();

  /**
   * @param handler - answers every request.
   * @param afterAnswer - does the work that a request leaves for after its answer.
   */
  constructor(
    private readonly handler: Pick<RequestHandlerService, 'handle'>,
    private readonly afterAnswer = new AfterAnswerService(),
  ) {}

  /**
   * Starts to listen.
   *
   * @param port - the port; `0` picks a free one.
   * @param host - the address to listen on, such as `0.0.0.0` in a container.
   * @returns the running server; rejects when it cannot listen, such as on a port in use.
   */
  async listen(port: number, host: string): Promise<IRunningHttpServer> {
    const answer = (request: IncomingMessage, response: ServerResponse): void => {
      void this.answer(request, response);
    };
    // Without a `Host` Node would answer by itself, without our headers. The handler never reads it.
    const server = createServer({ ...connectionLimits, requireHostHeader: false }, answer);
    server.setTimeout(idleTimeoutMs);
    server.on('checkExpectation', answer);
    server.on('clientError', (error: NodeJS.ErrnoException, socket: Socket) =>
      this.refuseConnection(error, socket),
    );
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
    const address = server.address();
    return {
      port: typeof address === 'object' && address !== null ? address.port : port,
      close: () => this.close(server),
    };
  }

  /** Answers one request, and never rejects: whatever goes wrong in between ends the connection. */
  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { socket } = request;
    this.answering.add(socket);
    response.once('close', () => this.answering.delete(socket));
    try {
      const webRequest = this.toWebRequest(request);
      if (webRequest === null) {
        response.writeHead(400, Object.fromEntries(securityHeaders)).end();
        return;
      }
      const answer = await this.handle(webRequest, socket.remoteAddress ?? '', response);
      const body = new Uint8Array(await answer.arrayBuffer());
      response.statusCode = answer.status;
      answer.headers.forEach((value, name) => response.appendHeader(name, value));
      response.end(body);
      // The rest of a body nobody wants is thrown away as it comes, or many clients would never read the answer.
      request.removeAllListeners('readable').resume();
    } catch {
      response.destroy();
    }
  }

  /** Has a request handled, and what it leaves for later done once its answer has left or its client has hung up. */
  private handle(
    webRequest: Request,
    connectionAddress: string,
    response: ServerResponse,
  ): Promise<Response> {
    const answered = new Promise<void>((resolve) => {
      response.once('close', resolve);
    });
    return this.afterAnswer.track(answered, () =>
      this.handler.handle(webRequest, connectionAddress),
    );
  }

  /** @returns the request as the web knows it; `null` for a method or an address that no web request can have. */
  private toWebRequest(request: IncomingMessage): Request | null {
    const { method = '', url = '' } = request;
    if (!url.startsWith('/')) {
      return null;
    }
    try {
      const headers = new Headers();
      for (const [name, values = []] of Object.entries(request.headersDistinct)) {
        values.forEach((value) => headers.append(name, value));
      }
      const hasBody = !['GET', 'HEAD'].includes(method);
      return new Request(`${requestOrigin}${url}`, {
        method,
        headers,
        ...(hasBody ? { body: this.toWebStream(request), duplex: 'half' } : {}),
      });
    } catch {
      return null;
    }
  }

  /**
   * @returns the body, read only as fast as the handler asks for it. A handler that stops reading leaves the connection
   *   open, so that the client still gets the answer that says why.
   */
  private toWebStream(request: IncomingMessage): ReadableStream<Uint8Array> {
    const pieces = request[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
    return new ReadableStream(
      {
        pull: async (controller): Promise<void> => {
          const piece = await pieces.next();
          if (piece.done === true) {
            controller.close();
          } else {
            controller.enqueue(piece.value);
          }
        },
      },
      { highWaterMark: 0 },
    );
  }

  /** Says no to what Node's parser could not read or would not wait for, with the headers of every other answer. */
  private refuseConnection(error: NodeJS.ErrnoException, socket: Socket): void {
    if (!socket.writable || this.answering.has(socket)) {
      socket.destroy();
      return;
    }
    const status = parserErrorStatus.get(error.code ?? '') ?? '400 Bad Request';
    const headers = [...securityHeaders].map(([name, value]) => `${name}: ${value}\r\n`);
    socket.end(
      `HTTP/1.1 ${status}\r\n${headers.join('')}Content-Length: 0\r\nConnection: close\r\n\r\n`,
      () => socket.destroy(),
    );
  }

  /** Takes no more requests, and waits for the ones in flight, though not for ever, and for the work they left. */
  private async close(server: Server): Promise<void> {
    const timer = setTimeout(() => server.closeAllConnections(), closeGraceMs);
    try {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    } finally {
      clearTimeout(timer);
    }
    await this.afterAnswer.finish();
  }
}
