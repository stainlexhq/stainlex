import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeHttpRequester } from '@stainlex/monitor';
import {
  createStatusModule,
  type IStatusModuleParts,
  type IStatusStore,
  SchemaStepService,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import type { IClock } from '@stainlex/writer-kit';

import { NodeSqliteStatusDatabase } from '../../../status-runners/src/services/node-sqlite.status-database.js';
import { InMemoryPublishTarget } from '../../../status/src/test-support/in-memory-publish-target.spec-support.js';
import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import { sessionRules } from '../constants/session-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { IOpenRoute, IScreenPostRoute, IScreenRoute, Route } from '../interfaces/i-route.js';
import type { IStatusServerModule } from '../interfaces/i-status-server-module.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { AccessGuardService } from '../services/access-guard.service.js';
import { AdminAssetService } from '../services/admin-asset.service.js';
import { AdminFormService } from '../services/admin-form.service.js';
import { AdminShellService } from '../services/admin-shell.service.js';
import { ApiKeyService } from '../services/api-key.service.js';
import { MemberService } from '../services/member.service.js';
import { PageBrandService } from '../services/page-brand.service.js';
import { RateLimitService } from '../services/rate-limit.service.js';
import { RefusalPageService } from '../services/refusal-page.service.js';
import { RequestForgeryGuardService } from '../services/request-forgery-guard.service.js';
import { RequestHandlerService } from '../services/request-handler.service.js';
import { buildSignedInAnswer } from '../services/return-path.function.js';
import { RouteTableService } from '../services/route-table.service.js';
import type { SessionService } from '../services/session.service.js';
import { WebCryptoSecretSource } from '../services/web-crypto.secret-source.js';
import { createSessionService } from '../session.module.js';
import { createStatusServerModule } from '../status-server.module.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';

/** `adminUrl` of the test's admin. */
export const adminOrigin = 'https://admin.example.com';

/** A clock that a spec moves by hand. */
export class HandClock implements IClock {
  private nowMs = Date.parse('2026-01-01T00:00:00.000Z');

  /** @returns the time it was moved to. */
  now(): Date {
    return new Date(this.nowMs);
  }

  /** @param durationMs - how far to move it; less than zero sets it back. */
  advance(durationMs: number): void {
    this.nowMs += durationMs;
  }
}

/** One request, as a browser sends it from a page of ours unless a header says otherwise. */
export interface ITestRequest {
  /** The method; `GET` when left out. */
  method?: string;
  /** The path. */
  path: string;
  /** The session's cookie, `name=value`. */
  cookie?: string;
  /** The fields of the form; a post without them has no body. */
  form?: Record<string, string> | URLSearchParams | FormData;
  /** Headers over the browser's own; `null` takes one away. */
  headers?: Record<string, string | null>;
  /** The client's IP address. */
  address?: string;
}

/** One admin with its own connection to the database, as a second server or a server after a restart has. */
export interface ITestServer {
  /** The connection. */
  database: NodeSqliteStatusDatabase;
  /** The store over it. */
  store: IStatusStore;
  /** The sessions. */
  sessions: SessionService;
  /** The limits. */
  rateLimits: RateLimitService;
  /** Sends a request through the whole handler. */
  send: (request: ITestRequest) => Promise<Response>;
}

const session = { scope: RouteScope.session } as const;

/** @returns a screen that answers who the guard found. */
function createScreen(path: string, role: MemberRole): IScreenRoute {
  return {
    method: 'GET',
    path,
    role,
    limit: RouteLimit.read,
    ...session,
    handle: (_request, { member }) => Response.json(member),
  };
}

/** @returns the text of one field of a form. */
async function readField(request: Request, name: string): Promise<string> {
  const value = (await request.formData()).get(name);
  return typeof value === 'string' ? value : '';
}

const open = { role: 'none', scope: RouteScope.none } as const;
const post = { method: 'POST', limit: RouteLimit.write, ...session } as const;

/** @returns the forms, with the calls later tasks make of the session service. */
function createForms(sessions: SessionService): readonly IScreenPostRoute[] {
  return [
    {
      ...post,
      path: '/sign-out',
      role: MemberRole.viewer,
      isRecentSignInNeeded: false,
      handle: async (request): Promise<Response> =>
        new Response(null, { headers: { 'Set-Cookie': await sessions.endSession(request) } }),
    },
    {
      ...post,
      path: '/incidents/new',
      role: MemberRole.editor,
      isRecentSignInNeeded: false,
      handle: async (request): Promise<Response> =>
        new Response(await readField(request, 'name'), { status: 201 }),
    },
    {
      ...post,
      path: '/people',
      role: MemberRole.owner,
      isRecentSignInNeeded: true,
      handle: async (request): Promise<Response> => {
        await sessions.endMemberSessions(await readField(request, 'memberId'));
        return new Response(null, { status: 204 });
      },
    },
  ];
}

/** @returns the route that signs in whomever the form names, as a sign-in method does once it has its proof. */
function createSignIn(sessions: SessionService): IOpenRoute {
  return {
    method: 'POST',
    path: '/sign-in/<method>',
    limit: RouteLimit.signIn,
    ...open,
    handle: async (request, { parameters }): Promise<Response> => {
      const memberId = await readField(request, 'memberId');
      const method = parameters.get('method') ?? '';
      const cookies = await sessions.startSession(request, memberId, method);
      return buildSignedInAnswer(request, null, cookies);
    },
  };
}

/** @returns the routes of the test, some of each kind. */
function createRoutes(sessions: SessionService): readonly Route[] {
  return [
    createSignIn(sessions),
    ...createForms(sessions),
    createScreen('/me', MemberRole.viewer),
    createScreen('/incidents/new', MemberRole.editor),
    createScreen('/people', MemberRole.owner),
    {
      method: 'GET',
      path: '/sign-in',
      limit: RouteLimit.signIn,
      ...open,
      handle: () => new Response('sign in'),
    },
    {
      method: 'GET',
      path: '/healthz',
      limit: RouteLimit.open,
      ...open,
      handle: () => new Response('well'),
    },
    {
      method: 'POST',
      path: '/v1/pages/<page>/components',
      role: 'apiKey',
      limit: RouteLimit.api,
      scope: RouteScope.write,
      handle: () => new Response(null, { status: 201 }),
    },
  ];
}

/** @returns the headers a browser sends, with the ones the test changes. */
function toHeaders({ method, cookie, headers, address }: ITestRequest): Headers {
  const all: Record<string, string | null> = {
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-Dest': 'document',
    'X-Forwarded-For': address ?? '192.0.2.1',
    Origin: method === 'POST' ? adminOrigin : null,
    Cookie: cookie === undefined ? null : `theme=dark; ${cookie}`,
    ...headers,
  };
  return new Headers(
    Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null),
  );
}

/** @returns the web request, as the server of the platform builds it: a form with files is bytes there, too. */
async function toRequest(request: ITestRequest): Promise<Request> {
  const { method = 'GET', path, form } = request;
  const address = `http://admin.invalid${path}`;
  const headers = toHeaders(request);
  if (form === undefined) {
    return new Request(address, { method, headers });
  }
  const sent = new Response(form instanceof FormData ? form : new URLSearchParams(form));
  // A spec that names a type of its own sends the bytes under that one.
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', sent.headers.get('Content-Type') ?? '');
  }
  return new Request(address, { method, headers, body: await sent.arrayBuffer() });
}

/** @returns a way to send requests to a handler, all through the one proxy that every client of a test shares. */
export function createSender(handler: RequestHandlerService): ITestServer['send'] {
  return async (request) => handler.handle(await toRequest(request), '10.0.0.2');
}

/**
 * The admin's access rules over a real SQLite file: the guard of `AccessGuardService` behind the whole request handler,
 * with one member of each role. A spec opens it, sends requests as a browser would, and closes it.
 */
export class AdminAccess {
  /** The time of every server. */
  readonly clock = new HandClock();

  /** What the packages of the status page are built from. */
  readonly parts: IStatusModuleParts = { clock: this.clock, random: new CountingRandom() };

  /** The public store, in memory. */
  readonly publishTarget = new InMemoryPublishTarget();

  private readonly servers: ITestServer[] = [];

  private signInCount = 0;

  private constructor(private readonly folder: string) {}

  /**
   * Opens a new database.
   *
   * @param roles - the members it has, one for each role; a member's id is the role.
   * @returns the access rules over it.
   */
  static async open(
    roles: readonly MemberRole[] = Object.values(MemberRole),
  ): Promise<AdminAccess> {
    const access = new AdminAccess(await mkdtemp(join(tmpdir(), 'admin-access-')));
    const { database } = await access.openServer();
    await new SchemaStepService(database, access.clock).applyPendingSteps();
    await database.writeBatch(
      roles.map((role) => ({
        sql: 'INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?2, ?3, ?1, 0)',
        values: [role, `The ${role}`, `${role}@example.com`],
      })),
    );
    return access;
  }

  /** The first server. */
  get server(): ITestServer {
    const [first] = this.servers;
    if (first === undefined) {
      throw new Error('AdminAccess.open() starts the first server');
    }
    return first;
  }

  /** @returns one more server on the same file. */
  async openServer(): Promise<ITestServer> {
    const filePath = join(this.folder, 'status.sqlite');
    const database = await NodeSqliteStatusDatabase.open(filePath, 'create');
    // Nobody needs the file after a power cut, and waiting for the disk after each write takes most of a long spec's time.
    await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
    const store = createStatusModule(this.parts).createStore(database);
    const secretSource = new WebCryptoSecretSource();
    const sessions = createSessionService(store, { ...this.parts, secretSource });
    const rateLimits = new RateLimitService(store, this.clock);
    const forgeryGuard = new RequestForgeryGuardService(`${adminOrigin}/`);
    const forms = new AdminFormService();
    const brands = new PageBrandService(store.reader);
    const handler = new RequestHandlerService(
      new RouteTableService(createRoutes(sessions)),
      new AccessGuardService({
        ...{ sessions, forgeryGuard, rateLimits },
        keys: new ApiKeyService(store, { ...this.parts, secretSource }),
        members: new MemberService(store.reader, this.parts.random),
      }),
      new RefusalPageService({
        shell: new AdminShellService(await AdminAssetService.create(), forms, brands),
        ...{ forms, sessions, brands, publicUrl: null },
      }),
      {
        trustedProxies: 1,
        reportFailure: (line): never => {
          throw new Error(line);
        },
      },
    );
    const send = createSender(handler);
    const server: ITestServer = { database, store, sessions, rateLimits, send };
    this.servers.push(server);
    return server;
  }

  /** @returns the module of the admin, as core builds it. */
  buildServerModule(): IStatusServerModule {
    return createStatusServerModule({
      ...this.parts,
      statusModule: createStatusModule(this.parts),
      secretSource: new WebCryptoSecretSource(),
    });
  }

  /**
   * Builds the admin as the module does, over the first server's database.
   *
   * @param options - what the host sets otherwise.
   * @returns its handler.
   */
  buildAdminHandler(options: Partial<IAdminHandlerOptions> = {}): Promise<RequestHandlerService> {
    return this.buildServerModule().createAdminHandler({
      store: this.server.store,
      publishTarget: this.publishTarget,
      guardedFetch: new FakeGuardedFetch(),
      httpRequester: new NodeHttpRequester({ nowMs: (): number => 0 }),
      adminUrl: adminOrigin,
      publicUrl: 'https://status.example.com',
      generator: '0.0.0-test',
      trustedProxies: 0,
      catchUpGate: new SettableGate(),
      reportFailure: () => undefined,
      ...options,
    });
  }

  /**
   * Opens the admin that the module builds, instead of the test's own routes.
   *
   * @param options - what the host sets otherwise.
   * @returns a way to send requests to it.
   */
  async openAdmin(options: Partial<IAdminHandlerOptions> = {}): Promise<ITestServer['send']> {
    return createSender(await this.buildAdminHandler(options));
  }

  /**
   * Signs a member in, each time from another IP address.
   *
   * @param memberId - the member, whose id is their role.
   * @param cookie - the session the browser has already.
   * @returns the cookie of the session, `name=value`.
   */
  async signIn(memberId: string, cookie?: string): Promise<string> {
    this.signInCount += 1;
    const response = await this.server.send({
      method: 'POST',
      path: '/sign-in/test',
      form: { memberId },
      address: `198.51.100.${String(this.signInCount)}`,
      ...(cookie === undefined ? {} : { cookie }),
    });
    const pair = response.headers.get('Set-Cookie')?.split(';')[0];
    if (response.status !== 303 || pair?.startsWith(`${sessionRules.cookieName}=`) !== true) {
      throw new Error(`The sign-in was answered with ${String(response.status)}`);
    }
    return pair;
  }

  /**
   * Opens a screen, and reads from it what every form of the session carries.
   *
   * @param cookie - the session's cookie.
   * @returns the person of the session.
   */
  async readMember(cookie: string): Promise<ISignedInMember> {
    const response = await this.server.send({ path: '/me', cookie });
    return (await response.json()) as ISignedInMember;
  }

  /** Closes every connection and deletes the file. */
  async close(): Promise<void> {
    this.servers.splice(0).forEach(({ database }) => {
      database.close();
    });
    await rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
