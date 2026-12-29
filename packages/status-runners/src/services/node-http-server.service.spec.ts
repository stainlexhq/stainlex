import { once } from 'node:events';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { connect } from 'node:net';
import { setTimeout } from 'node:timers/promises';

import type { RequestHandlerService } from '@stainlex/status-server';
import { afterEach, describe, expect, it } from 'vitest';

import type { IRunningHttpServer } from '../interfaces/i-running-http-server.js';
import { AfterAnswerService } from './after-answer.service.js';
import { NodeHttpServerService } from './node-http-server.service.js';

const host = '127.0.0.1';
const servers: IRunningHttpServer[] = [];

/** Starts a server on a free port, which is closed after the test. */
async function listen(handle: RequestHandlerService['handle']): Promise<IRunningHttpServer> {
  const server = await new NodeHttpServerService({ handle }).listen(0, host);
  servers.push(server);
  return server;
}

/** Sends bytes as they are and gives everything that comes back until the server hangs up. */
async function sendRaw(port: number, text: string): Promise<string> {
  const socket = connect(port, host);
  let answer = '';
  socket.setEncoding('utf8').on('data', (piece: string) => (answer += piece));
  socket.write(text);
  await once(socket, 'close');
  return answer;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('NodeHttpServerService (F50, task 1745)', () => {
  it('hands over the method, the address, the headers, the body and the client', async () => {
    const { port } = await listen(async (request, connectionAddress) => {
      const { pathname, search, host: requestHost } = new URL(request.url);
      const parts = [request.method, pathname, search, request.headers.get('x-forwarded-for')];
      const text = [...parts, await request.text(), connectionAddress, requestHost].join(' ');
      const headers = new Headers([
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
      ]);
      return new Response(text, { status: 201, headers });
    });
    const response = await fetch(`http://${host}:${port}/a/b?c=d`, {
      method: 'POST',
      body: 'body',
      headers: { 'X-Forwarded-For': '192.0.2.10' },
    });

    expect(response.status).toBe(201);
    expect(await response.text()).toBe(`POST /a/b ?c=d 192.0.2.10 body ${host} admin.invalid`);
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
  });

  it('gets the answer to a client that is still sending a body nobody reads', async () => {
    const { port } = await listen(() =>
      Promise.resolve(new Response('too large', { status: 413 })),
    );
    const response = await fetch(`http://${host}:${port}/`, {
      method: 'POST',
      body: new Uint8Array(20 * 1024 * 1024),
    });

    expect(response.status).toBe(413);
    expect(await response.text()).toBe('too large');
  });

  it('sends the security headers with what Node itself refuses', async () => {
    const { port } = await listen(() => Promise.resolve(new Response('never')));
    const refusals = [
      ['not http at all\r\n\r\n', '400'],
      [`GET / HTTP/1.1\r\nHost: a\r\nX: ${'a'.repeat(20_000)}\r\n\r\n`, '431'],
      ['TRACE / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n', '400'],
      ['GET http://other.example.com/ HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n', '400'],
    ];

    for (const [text = '', status = ''] of refusals) {
      const answer = await sendRaw(port, text);
      expect(answer.split('\r\n')[0]).toContain(status);
      expect(answer).toContain("Content-Security-Policy: default-src 'none'");
      expect(answer).not.toContain('never');
    }
  });

  it('answers a request without a Host, and never reads another host out of the path', async () => {
    const { port } = await listen((request) =>
      Promise.resolve(new Response(new URL(request.url).host)),
    );

    for (const line of ['GET / HTTP/1.1', 'GET //other.example.com/ HTTP/1.1']) {
      const answer = await sendRaw(port, `${line}\r\nConnection: close\r\n\r\n`);
      expect(answer).toMatch(/^HTTP\/1\.1 200 [^]*admin\.invalid$/);
    }
  });

  it('does what a request leaves for after its answer once that has left, and before it is closed', async () => {
    const afterAnswer = new AfterAnswerService();
    const steps: string[] = [];
    let finishWork: () => void = () => undefined;
    const worked = new Promise<void>((resolve) => (finishWork = resolve));
    const server = await new NodeHttpServerService(
      {
        handle: async (): Promise<Response> => {
          afterAnswer.run(async () => {
            steps.push('work begins');
            await worked;
            steps.push('work ends');
          });
          afterAnswer.run(() => Promise.reject(new Error('a failure nobody caught')));
          // Time enough for work that would not wait.
          await setTimeout(50);
          steps.push('answer');
          return new Response('sent');
        },
      },
      afterAnswer,
    ).listen(0, host);

    expect(await (await fetch(`http://${host}:${server.port}/`)).text()).toBe('sent');
    const closed = server.close().then(() => steps.push('closed'));
    await setTimeout(50);
    expect(steps).toEqual(['answer', 'work begins']);
    finishWork();
    await closed;
    expect(steps).toEqual(['answer', 'work begins', 'work ends', 'closed']);
  });

  it('lets a request in flight finish before it closes', async () => {
    let finish: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (finish = resolve));
    const { port } = await listen(async () => {
      await answered;
      return new Response('done');
    });
    const request = httpRequest({ port, host, agent: false }).end();
    const response = once(request, 'response') as Promise<[IncomingMessage]>;
    await once(request, 'finish');
    // The server has the request once it takes a second one, on another connection.
    await sendRaw(port, 'x\r\n\r\n');
    const closed = servers.splice(0)[0]?.close();
    finish();

    const [message] = await response;
    expect(message.statusCode).toBe(200);
    message.resume();
    await closed;
  });
});
