import { describe, expect, it, vi } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRequestLimits } from '../interfaces/i-request-limits.js';
import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { IApiRoute, IOpenRoute, IScreenRoute, Route } from '../interfaces/i-route.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';
import { AdminAssetService } from './admin-asset.service.js';
import { AdminFormService } from './admin-form.service.js';
import { AdminShellService } from './admin-shell.service.js';
import { ClosedRouteGuardService } from './closed-route-guard.service.js';
import { RequestHandlerService } from './request-handler.service.js';
import { RouteTableService } from './route-table.service.js';

const origin = 'https://admin.example.com';
const nobody: IRouteCaller = { member: null, apiKey: null };
const assets = await AdminAssetService.create();
const shell = new AdminShellService(assets, new AdminFormService());
const quickLimits: IRequestLimits = {
  maxBodyBytes: 256 * 1024,
  bodyTimeoutMs: 20,
  answerTimeoutMs: 20,
};

const openPost: IOpenRoute = {
  method: 'POST',
  path: '/sign-in/<method>',
  role: 'none',
  limit: RouteLimit.signIn,
  scope: RouteScope.none,
  handle: async (request, { clientAddress, parameters }) =>
    new Response(`${await request.text()} ${clientAddress} ${parameters.get('method') ?? ''}`),
};
const ownerScreen: IScreenRoute = {
  method: 'GET',
  path: '/people',
  role: MemberRole.owner,
  limit: RouteLimit.read,
  scope: RouteScope.session,
  handle: (_request, { member }) => new Response(member.name),
};
const writeCall: IApiRoute = {
  method: 'DELETE',
  path: '/v1/pages/<page>/components/<id>',
  role: 'apiKey',
  limit: RouteLimit.api,
  scope: RouteScope.write,
  handle: (_request, { apiKey }) => new Response(apiKey.name),
};

/** A guard that always finds the same caller. */
function createGuard(caller: IRouteCaller): IRouteGuard {
  return { identifyCaller: () => Promise.resolve(caller) };
}

function createHandler(
  routes: readonly Route[],
  guard: IRouteGuard = createGuard(nobody),
  limits?: IRequestLimits,
  reportFailure: (line: string) => void = () => undefined,
): RequestHandlerService {
  return new RequestHandlerService(new RouteTableService(routes), guard, shell, {
    trustedProxies: 1,
    reportFailure,
    limits,
  });
}

/** A post whose body comes in the given pieces; `undefined` as the last one keeps it open for ever. */
function createStreamedPost(pieces: Iterator<Uint8Array | undefined, undefined>): Request {
  const body = new ReadableStream<Uint8Array>(
    {
      pull: (controller): Promise<void> | undefined => {
        const { value, done } = pieces.next();
        if (done === true) {
          controller.close();
        } else if (value === undefined) {
          return new Promise(() => undefined);
        } else {
          controller.enqueue(value);
        }
        return undefined;
      },
    },
    { highWaterMark: 0 },
  );
  return new Request(`${origin}/sign-in/email`, { method: 'POST', body, duplex: 'half' });
}

describe('RequestHandlerService (F50, task 1745)', () => {
  it('refuses a body over 256 KB before reading it all', async () => {
    let sentPieces = 0;
    function* sendPieces(): Generator<Uint8Array, undefined> {
      for (; sentPieces < 1000; sentPieces += 1) {
        yield new Uint8Array(64 * 1024);
      }
      return undefined;
    }
    const handle = vi.fn(openPost.handle);
    const response = await createHandler([{ ...openPost, handle }]).handle(
      createStreamedPost(sendPieces()),
      '10.0.0.2',
    );

    expect(response.status).toBe(413);
    expect(sentPieces).toBeLessThanOrEqual(5);
    expect(handle).not.toHaveBeenCalled();
  });

  it('refuses a body that says it is over 256 KB without reading any of it', async () => {
    const request = createStreamedPost([new Uint8Array(1)].values());
    request.headers.set('Content-Length', String(256 * 1024 + 1));

    expect((await createHandler([openPost]).handle(request, '10.0.0.2')).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  });

  it('gives the route a body of 256 KB, the client address and the values of the path', async () => {
    const body = 'a'.repeat(256 * 1024);
    const request = new Request(`${origin}/sign-in/email`, {
      method: 'POST',
      body,
      headers: { 'X-Forwarded-For': '203.0.113.66, 192.0.2.10' },
    });
    const response = await createHandler([openPost]).handle(request, '10.0.0.2');

    expect(await response.text()).toBe(`${body} 192.0.2.10 email`);
  });

  it('ends a request that takes too long', async () => {
    const reportFailure = vi.fn();
    const slowBody = createStreamedPost([new Uint8Array(1), undefined].values());
    const slowRoute: Route = { ...openPost, handle: () => new Promise<Response>(() => undefined) };
    const post = new Request(`${origin}/sign-in/email`, { method: 'POST' });
    const guard = createGuard(nobody);

    const late = await createHandler([openPost], guard, quickLimits).handle(slowBody, '10.0.0.2');
    expect(late.status).toBe(408);
    const stuck = await createHandler([slowRoute], guard, quickLimits, reportFailure).handle(
      post,
      '10.0.0.2',
    );
    expect(stuck.status).toBe(500);
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(
      'POST /sign-in/<method> failed: answerTimedOut',
    );
  });

  it('sends a policy that allows no inline script', async () => {
    const response = await createHandler([...assets.buildRoutes()]).handle(
      new Request(`${origin}${assets.stylePath}`),
      '10.0.0.2',
    );
    const policy = response.headers.get('Content-Security-Policy')?.split('; ');

    expect(policy).toEqual(
      expect.arrayContaining(["default-src 'none'", "script-src 'self'", "style-src 'self'"]),
    );
    expect(policy?.join()).not.toMatch(/unsafe|nonce|sha256|\*/);
  });

  it('puts the security headers on every answer, over what a route says', async () => {
    const loose: Route = {
      ...openPost,
      path: '/loose',
      handle: () =>
        new Response('', { headers: { 'Content-Security-Policy': "script-src 'unsafe-inline'" } }),
    };
    const broken: Route = {
      ...openPost,
      path: '/broken',
      handle: () => {
        throw new TypeError('secret-value');
      },
    };
    const handler = createHandler([loose, broken]);
    const post = async (path: string): Promise<Response> =>
      handler.handle(new Request(`${origin}${path}`, { method: 'POST' }), '10.0.0.2');

    for (const response of [await post('/loose'), await post('/broken'), await post('/nowhere')]) {
      expect(response.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('answers nothing outside the table', async () => {
    const handler = createHandler([ownerScreen, writeCall]);
    const nowhere = await handler.handle(new Request(`${origin}/..%2fetc`), '10.0.0.2');
    const wrongMethod = await handler.handle(
      new Request(`${origin}/people`, { method: 'PUT', body: 'x' }),
      '10.0.0.2',
    );

    expect(nowhere.status).toBe(404);
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, HEAD');
  });

  it('opens a screen only for a role that is enough, whatever the guard lets through', async () => {
    const statusFor = async (role: MemberRole | null): Promise<number> => {
      const member = role === null ? null : { name: 'Ada', role, formToken: 'token' };
      const handler = createHandler([ownerScreen], createGuard({ ...nobody, member }));
      return (await handler.handle(new Request(`${origin}/people`), '10.0.0.2')).status;
    };

    expect(await statusFor(null)).toBe(401);
    expect(await statusFor(MemberRole.reader)).toBe(403);
    expect(await statusFor(MemberRole.editor)).toBe(403);
    expect(await statusFor(MemberRole.owner)).toBe(200);
  });

  it('answers an API call only for a key whose scope is enough, and says no in JSON', async () => {
    const answerFor = async (scope: 'read' | 'admin' | null): Promise<Response> => {
      const apiKey = scope === null ? null : { name: 'ci', scope: RouteScope[scope] };
      const guard = createGuard({ member: null, apiKey } as IRouteCaller);
      const request = new Request(`${origin}/v1/pages/p/components/c`, { method: 'DELETE' });
      return createHandler([writeCall], guard).handle(request, '10.0.0.2');
    };

    expect((await answerFor('admin')).status).toBe(200);
    expect((await answerFor('read')).status).toBe(403);
    const refused = await answerFor(null);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: 'This needs somebody who is signed in.' });
  });

  it('refuses everyone where a role is needed, and every change, while there are no sessions', async () => {
    const readerScreen: Route = { ...ownerScreen, path: '/', role: MemberRole.reader };
    const handler = createHandler(
      [readerScreen, ownerScreen, writeCall, openPost, ...assets.buildRoutes()],
      new ClosedRouteGuardService(),
    );
    const statusOf = async (method: string, path: string): Promise<number> =>
      (await handler.handle(new Request(`${origin}${path}`, { method }), '10.0.0.2')).status;

    expect(await statusOf('GET', '/')).toBe(403);
    expect(await statusOf('GET', '/people')).toBe(403);
    expect(await statusOf('DELETE', '/v1/pages/p/components/c')).toBe(403);
    expect(await statusOf('POST', '/sign-in/email')).toBe(403);
    expect(await statusOf('GET', '/favicon.ico')).toBe(200);
  });

  it('shows no internals of a failure, and reports the route and the kind of error only', async () => {
    const reportFailure = vi.fn();
    const broken: Route = {
      ...openPost,
      handle: () => Promise.reject(new TypeError('secret-value')),
    };
    const response = await createHandler(
      [broken],
      createGuard(nobody),
      undefined,
      reportFailure,
    ).handle(new Request(`${origin}/sign-in/secret-path`, { method: 'POST' }), '10.0.0.2');

    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/secret|TypeError/);
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(
      'POST /sign-in/<method> failed: TypeError',
    );
  });

  it('sends what a refusal needs, such as Retry-After', async () => {
    const guard: IRouteGuard = {
      identifyCaller: () =>
        Promise.reject(new RequestRefusedException(429, new Map([['Retry-After', '30']]))),
    };
    const response = await createHandler([ownerScreen], guard).handle(
      new Request(`${origin}/people`),
      '10.0.0.2',
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(await response.text()).toContain('Too many requests');
  });
});
