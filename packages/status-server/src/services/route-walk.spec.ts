import { dumpDatabase } from '@stainlex/status/test-support/private-strings';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { Route } from '../interfaces/i-route.js';
import {
  createSender,
  type ITestRequest,
  type ITestServer,
} from '../test-support/admin-access.spec-support.js';
import {
  type IDesignRoute,
  readDesignRoutes,
  toComparedPath,
} from '../test-support/design-routes.spec-support.js';
import { FullAdmin } from '../test-support/full-admin.spec-support.js';
import type { RequestHandlerService } from './request-handler.service.js';

/** Somebody who asks, and what they have with them. */
interface ICaller {
  /** Who it is, for a message. */
  name: string;
  /** The role of their session; none without one. */
  role?: MemberRole;
  /** Whether they signed in more than an hour ago. */
  isSignInOld?: boolean;
  /** The scope of their API key, when that works. */
  keyScope?: string;
  /** What comes with each request of theirs. */
  sent: Pick<ITestRequest, 'cookie' | 'headers'>;
  /** The token of their session's forms. */
  formToken?: string;
}

/** The page a request comes from, as the browser tells it. */
interface ISender {
  /** Which page it is, for a message. */
  name: string;
  /** Whether it is a page of our own. */
  isOwn: boolean;
  /** Whether a link of it, which only opens a page, may lead to us. */
  isVisit: boolean;
  /** The browser's headers. */
  headers: Record<string, string | null>;
}

/** One request of the walk. */
interface IWalkRequest {
  /** The method, which can be another than the route's. */
  method: string;
  /** The route it goes to. */
  route: Route;
  /** Who sends it. */
  caller: ICaller;
  /** The page it comes from. */
  sender: ISender;
  /** The form token in it; none when it is left out. */
  formToken: string | undefined;
}

const evilOrigin = 'https://evil.example';

const ownPage: ISender = { name: 'our own page', isOwn: true, isVisit: true, headers: {} };

const senders: readonly ISender[] = [
  ownPage,
  {
    ...{ name: 'a link or a form of another site', isOwn: false, isVisit: true },
    headers: { Origin: evilOrigin, 'Sec-Fetch-Site': 'cross-site' },
  },
  {
    ...{ name: 'a picture on another site', isOwn: false, isVisit: false },
    headers: { Origin: evilOrigin, 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' },
  },
  {
    ...{ name: 'a neighbour of our own host', isOwn: false, isVisit: false },
    headers: { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Dest': 'empty' },
  },
  {
    ...{ name: 'a page that hides its origin', isOwn: false, isVisit: true },
    headers: { Origin: 'null' },
  },
  {
    ...{ name: 'an old browser on another site', isOwn: false, isVisit: true },
    headers: { Origin: evilOrigin, 'Sec-Fetch-Site': null, 'Sec-Fetch-Dest': null },
  },
];

/** The least first; written out here, so that a mistake in the code is no mistake here too. */
const roles: readonly string[] = ['viewer', 'editor', 'owner'];
const keyScopes: readonly string[] = ['read', 'write', 'admin'];

/** What a route answers in place of its own work: that somebody got through to it. */
const reached = 299;

/** @returns what the design asks for of a call of the API. */
function decideKeyStatus({ scope }: Route, { keyScope }: ICaller): number {
  if (keyScope === undefined) return 401;
  return keyScopes.indexOf(keyScope) >= keyScopes.indexOf(scope) ? reached : 403;
}

/** @returns what the design asks for once a request is known to come from a page of ours, or to be a visit. */
function decideMemberStatus({ route, caller, formToken }: IWalkRequest): number {
  if (caller.role === undefined) return 401;
  const isChange = route.method !== 'GET';
  if (isChange && (formToken === undefined || formToken !== caller.formToken)) return 403;
  if (roles.indexOf(caller.role) < roles.indexOf(route.role)) return 403;
  const isRecentNeeded = 'isRecentSignInNeeded' in route && route.isRecentSignInNeeded;
  return isRecentNeeded && caller.isSignInOld === true ? 401 : reached;
}

/** @returns the status the design asks for: {@link reached}, 401 without what the route needs, 403 for everybody else. */
function decideStatus(request: IWalkRequest): number {
  const { route, caller, sender } = request;
  if (route.role === 'apiKey') return decideKeyStatus(route, caller);
  const isAllowedFrom = sender.isOwn || (route.method === 'GET' && sender.isVisit);
  if (!isAllowedFrom) return 403;
  return route.role === 'none' ? reached : decideMemberStatus(request);
}

/** @returns every request to a route: each caller from each page, with the right token and with a wrong one. */
function listRequests(route: Route, callers: readonly ICaller[]): IWalkRequest[] {
  const strangersToken = callers.find(({ formToken }) => formToken !== undefined)?.formToken;
  const methods = route.method === 'GET' ? ['GET', 'HEAD'] : [route.method];
  return callers.flatMap((caller) => {
    const { formToken } = caller;
    const wrongTokens = [undefined, '', strangersToken].filter((token) => token !== formToken);
    const tries = [
      ...senders.map((sender) => ({ sender, formToken })),
      ...wrongTokens.map((token) => ({ sender: ownPage, formToken: token })),
    ];
    return tries.flatMap((one) => methods.map((method) => ({ method, route, caller, ...one })));
  });
}

let admin: FullAdmin;
let handler: RequestHandlerService;
let send: ITestServer['send'];
let clientCount = 0;

beforeEach(async () => {
  admin = await FullAdmin.open();
  handler = await admin.buildHandler({ trustedProxies: 1 });
  send = createSender(handler);
});

afterEach(async () => {
  await admin.access.close();
});

/** Puts {@link reached} in place of the work of every route. Everything before that work stays as it is. */
function replaceWork(): void {
  for (const route of handler.routes) {
    route.handle = (): Response => new Response('reached', { status: reached });
  }
}

/** @returns an address of a route, with anything in its varying parts. */
function toAddress({ path }: Route): string {
  return path.replace(/<[^>]*>/g, 'x');
}

/** Signs one person of each role in. */
async function signInEach(name: string, more: Partial<ICaller> = {}): Promise<ICaller[]> {
  return Promise.all(
    Object.values(MemberRole).map(async (role) => {
      const cookie = await admin.access.signIn(role);
      const { formToken } = await admin.access.readMember(cookie);
      return { name: `${name} ${role}`, role, sent: { cookie }, formToken, ...more };
    }),
  );
}

/** @returns everybody there is: nobody, each role now and after an hour, and each key, with those that are over. */
async function gatherCallers(): Promise<ICaller[]> {
  const early = await signInEach('an hour ago, the', { isSignInOld: true });
  admin.access.clock.advance(sessionRules.recentSignInMs);
  const disabled = await admin.access.signIn(MemberRole.owner);
  const { database } = admin.access.server;
  await database.writeBatch([
    {
      sql: "INSERT INTO member (id, name, role, createdAt, disabledAt) VALUES ('former', 'former', 'owner', 0, 1)",
      values: [],
    },
    {
      sql: "UPDATE session SET memberId = 'former' WHERE freshAt = ?1",
      values: [admin.access.clock.now().getTime()],
    },
  ]);
  const toKey = (secret: string, word: string): ICaller => ({
    name: `the key ${secret}`,
    sent: { headers: { Authorization: `${word} ${secret}` } },
  });
  return [
    { name: 'nobody', sent: {} },
    {
      name: 'somebody with a made-up session',
      sent: { cookie: `${sessionRules.cookieName}=${'A'.repeat(43)}` },
    },
    { name: 'an owner who was switched off', sent: { cookie: disabled } },
    ...early,
    ...(await signInEach('the')),
    ...keyScopes.map((scope) => ({ ...toKey(scope, 'OAuth'), keyScope: scope })),
    { ...toKey('admin', 'Bearer'), name: 'the key admin as Bearer', keyScope: 'admin' },
    ...['over', 'ended', 'unknown'].map((secret) => toKey(secret, 'Bearer')),
  ];
}

/** Sends one request, each from another address, and gives the status. */
async function ask({ method, route, caller, sender, formToken }: IWalkRequest): Promise<number> {
  clientCount += 1;
  const { headers, ...sent } = caller.sent;
  const response = await send({
    ...{ method, path: toAddress(route), ...sent, headers: { ...headers, ...sender.headers } },
    address: `2001:db8:${clientCount.toString(16)}::1`,
    ...(method === 'GET' || method === 'HEAD'
      ? {}
      : { form: formToken === undefined ? {} : { formToken } }),
  });
  return response.status;
}

describe('every route of the admin (F50, task 1775)', () => {
  it('has every route of the design with its role, limit and scope, and no other', async () => {
    const toLines = (routes: ReadonlyArray<Route | IDesignRoute>): string[] =>
      routes
        .map(({ method, path, role, limit, scope }) =>
          [method, toComparedPath(path), role, limit, scope].join(' '),
        )
        .toSorted();

    // The admin's own files each have a route, at the address of its hash. The design has one line for all of them.
    const [ownFiles, others] = [true, false].map((isUncounted) =>
      handler.routes.filter((route) => isUncounted === 'isUncounted' in route),
    );
    expect(
      ownFiles?.map(({ path }) => /^\/assets\/[\da-f]{32}\.(?:css|js|woff2)$/.test(path)),
    ).toEqual(ownFiles?.map(() => true));
    expect(toLines(others ?? [])).toEqual(toLines(await readDesignRoutes()));
  });

  it('calls every route as every role, with no session and from another origin', async () => {
    replaceWork();
    const callers = await gatherCallers();
    const wanted: string[] = [];
    const found: string[] = [];
    for (const route of handler.routes) {
      await admin.clearLimits();
      // Side by side: one after the other, over twenty thousand requests spend most of their time waiting.
      const requests = listRequests(route, callers);
      const statuses = await Promise.all(requests.map(ask));
      requests.forEach((request, index) => {
        const { method, caller, sender, formToken } = request;
        const isTokenRight = formToken !== undefined && formToken === caller.formToken;
        const line = `${method} ${route.path}, ${caller.name}, from ${sender.name}, token ${isTokenRight ? 'right' : 'wrong'}:`;
        wanted.push(`${line} ${String(decideStatus(request))}`);
        found.push(`${line} ${String(statuses[index])}`);
      });
    }

    expect(found.filter((line, index) => line !== wanted[index])).toEqual([]);
    expect(found.length).toBeGreaterThan(handler.routes.length * callers.length);
    // Each route was open to somebody and shut to somebody, or the walk proves nothing.
    for (const { method, path } of handler.routes) {
      const lines = found.filter((line) => line.startsWith(`${method} ${path},`));
      expect(
        lines.some((line) => line.endsWith(` ${String(reached)}`)),
        path,
      ).toBe(true);
      expect(
        lines.some((line) => /40[13]$/.test(line)),
        path,
      ).toBe(true);
    }
  });

  it('answers no other method at any address', async () => {
    replaceWork();
    const callers = await gatherCallers();
    const everyMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
    for (const route of handler.routes) {
      const path = toAddress(route);
      const there = handler.routes.filter((other) => toAddress(other) === path);
      for (const method of everyMethod.filter(
        (one) => !there.some((other) => other.method === one),
      )) {
        for (const caller of callers) {
          expect(
            await ask({ method, route, caller, sender: ownPage, formToken: caller.formToken }),
            `${method} ${path}`,
          ).toBe(405);
        }
      }
    }
  });

  it('counts every route, and answers 429 over its limit', async () => {
    replaceWork();
    const { database } = admin.access.server;
    const callers = await gatherCallers();
    const owner = callers.find(({ name }) => name === 'the owner');
    const key = callers.find(({ keyScope }) => keyScope === 'admin');
    for (const route of handler.routes.filter((one) => !('isUncounted' in one))) {
      await admin.clearLimits();
      const caller = route.role === 'apiKey' ? key : owner;
      const askAgain = async (): Promise<Response> =>
        send({
          ...{ method: route.method, path: toAddress(route), ...caller?.sent },
          ...(route.method === 'GET' ? {} : { form: { formToken: caller?.formToken ?? '' } }),
        });

      expect((await askAgain()).status, route.path).toBe(reached);
      await database.writeBatch([{ sql: 'UPDATE rateCount SET count = 1000000', values: [] }]);
      const answer = await askAgain();
      expect(answer.status, route.path).toBe(429);
      expect(Number(answer.headers.get('Retry-After')), route.path).toBeGreaterThan(0);
    }
  });

  it('asks for a new sign-in before everything only an owner may change, but for the first set-up and a restore', () => {
    const open = handler.routes.filter(
      (route) =>
        route.role === MemberRole.owner && route.method === 'POST' && !route.isRecentSignInNeeded,
    );

    // `POST /` says that an owner has looked at a restored page. The restore signed everybody out.
    expect(open.map(({ path }) => path)).toEqual(['/', '/set-up']);
  });

  it('changes nothing with a GET, and opens every screen with a policy that runs no script of a page', async () => {
    const read = async (): Promise<string> => {
      await admin.clearLimits();
      return dumpDatabase(admin.access.server.database);
    };
    const { publishTarget } = admin.access;
    // The first call of a key in an hour is noted with it, and nothing else is.
    await send({ path: '/v1/pages/x/components', headers: { Authorization: 'Bearer admin' } });
    const before = await read();
    publishTarget.calls.length = 0;
    const opened = await admin.openEveryScreen(handler);
    await admin.access.server.database.writeBatch([
      { sql: "DELETE FROM session WHERE memberId = 'owner'", values: [] },
      { sql: "UPDATE member SET lastSignInAt = NULL WHERE id = 'owner'", values: [] },
    ]);

    expect(await read()).toBe(before);
    expect(
      publishTarget.calls.filter(({ operation }) => ['write', 'delete'].includes(operation)),
    ).toEqual([]);
    const shut = [...opened].filter(
      ([{ path }, answers]) =>
        !/<(?!id>|pageId>)/.test(path) &&
        answers.every(({ response }) => [401, 403, 404].includes(response.status)),
    );
    // Every other route did open, with one of the ids, so the walk saw it. There is no set-up once there is a page.
    expect(shut.map(([{ path }]) => path)).toEqual(['/set-up']);
    for (const [route, answers] of opened) {
      const statuses = answers.map(({ response }) => response.status);
      expect(statuses, route.path).not.toContain(500);
      for (const { response } of answers) {
        const policy = response.headers.get('Content-Security-Policy') ?? '';
        expect(policy.split('; ')).toEqual(
          expect.arrayContaining(["default-src 'none'", "base-uri 'none'"]),
        );
        expect(policy).not.toMatch(/unsafe|\*|https?:/);
        // Only the page that tries the API out may call the server from a script (task 1783).
        expect(policy.includes('connect-src') && route.path !== '/api', route.path).toBe(false);
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
      }
    }
  });

  it('shows the text of a file planted in emergency/ on the change log as text, and lets no viewer decide', async () => {
    for (const { name, role, sent } of await signInEach('the')) {
      const html = await (await send({ path: '/log', ...sent })).text();
      for (const part of ['name', 'message', 'reason', 'unreadable']) {
        expect(html, name).toContain(`&lt;script&gt;window.ran=&#39;emergency.${part}`);
        expect(html, name).not.toContain(`<script>window.ran='emergency.${part}`);
      }
      expect(html).not.toContain('<img src=x');
      expect(html.includes('value="planted00000"'), name).toBe(role !== MemberRole.viewer);
    }
  });

  it('goes by adminUrl, and not by the host that a request names', async () => {
    replaceWork();
    const [owner] = await signInEach('the');
    const request = new Request(`${evilOrigin}/me`, {
      method: 'POST',
      headers: { Origin: evilOrigin, Cookie: owner?.sent.cookie ?? '' },
      body: new URLSearchParams({ formToken: owner?.formToken ?? '' }),
    });

    expect((await handler.handle(request, '192.0.2.1')).status).toBe(403);
  });
});
