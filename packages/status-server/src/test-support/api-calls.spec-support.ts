import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { RequestHandlerService } from '../services/request-handler.service.js';
import { FakeHttpRequester } from './tick-world.spec-support.js';
import { hashText } from '../services/hash-text.function.js';
import { adminOrigin } from './admin-access.spec-support.js';
import { createDoctorSources } from './doctor-world.spec-support.js';
import { ComponentScreens } from './component-screens.spec-support.js';
import { mailSender, passMailTest, subscriberOrigin } from './subscriber-world.spec-support.js';

/** A key as a spec wants it; a write key that works for a day when nothing is said. */
export interface ITestKey {
  /** `apiToken.id`. */
  id?: string;
  /** `apiToken.scope`. */
  scope?: string;
  /** How long it works from now, in milliseconds. */
  lifetimeMs?: number;
  /** Whether an owner has ended it. */
  isRevoked?: boolean;
}

/** How the API of a spec is opened. */
export interface IApiCallsOptions extends Partial<IAdminHandlerOptions> {
  /** Whether a test email has passed, so that somebody can be asked to confirm. */
  isMailOn?: boolean;
}

/** One call of the API, as a script makes it. */
export interface ITestCall {
  /** The method; `GET` when left out. */
  method?: string;
  /** The path after the page, such as `/components`. */
  path: string;
  /** What is sent as JSON. */
  body?: object;
  /** Headers over the usual ones; `null` takes one away. */
  headers?: Record<string, string | null>;
}

/** What the API answers. */
export interface ITestAnswer<TBody = Record<string, unknown>> {
  /** The status. */
  status: number;
  /** The headers. */
  headers: Headers;
  /** The JSON; `null` for an answer without any. */
  body: TBody;
}

/** The API of an admin with the mockups' components, and keys to call it with. */
export class ApiCalls {
  private constructor(
    /** The page, its components and the database under them. */
    readonly screens: ComponentScreens,
    /** Answers every request; its routes are those of the whole admin. */
    readonly handler: RequestHandlerService,
    /** The key that every call has unless it says otherwise: one that may write. */
    readonly key: string,
    /** What the team was told. */
    readonly alerts: readonly ITeamAlert[] = [],
  ) {}

  /**
   * Opens an admin with a page, a write key and the doctor's call, as `status serve` has them; close it after the test.
   *
   * @param options - whether mail is on, and what the host sets otherwise.
   */
  static async open(options: IApiCallsOptions = {}): Promise<ApiCalls> {
    const { isMailOn = false, ...hostOptions } = options;
    const screens = await ComponentScreens.open();
    const key = await addKey(screens, {});
    const { access } = screens;
    const doctor = createDoctorSources(access.server.store.reader, new FakeHttpRequester());
    if (isMailOn) await passMailTest(access.server.store, mailSender);
    const mail = isMailOn
      ? {
          email: { ...mailSender, perSecond: 10, perDay: 50_000 },
          subscriberUrl: subscriberOrigin,
        }
      : {};
    const alerts: ITeamAlert[] = [];
    const tell = (alert: ITeamAlert): Promise<boolean> => Promise.resolve(alerts.push(alert) > 0);
    const handler = await access.buildAdminHandler({
      doctor,
      alerts: { tell },
      ...mail,
      ...hostOptions,
    });
    return new ApiCalls(screens, handler, key, alerts);
  }

  /** @returns the same API on a second server, with its own connection to the same database. */
  async openSecondServer(): Promise<ApiCalls> {
    const { access } = this.screens;
    const { store } = await access.openServer();
    return new ApiCalls(this.screens, await access.buildAdminHandler({ store }), this.key);
  }

  /** Makes a key, and gives its secret. */
  makeKey(key: ITestKey): Promise<string> {
    return addKey(this.screens, key);
  }

  /** Makes a call. */
  async call<TBody = Record<string, unknown>>(call: ITestCall): Promise<ITestAnswer<TBody>> {
    const { method = 'GET', path, body, headers } = call;
    const all: Record<string, string | null> = {
      Authorization: `OAuth ${this.key}`,
      'Content-Type': body === undefined ? null : 'application/json',
      ...headers,
    };
    const sent = Object.entries(all).filter((one): one is [string, string] => one[1] !== null);
    const request = new Request(`${adminOrigin}/v1/pages/page${path}`, {
      method,
      headers: new Headers(sent),
      body: body === undefined ? null : JSON.stringify(body),
    });
    return toAnswer(await this.handler.handle(request, '192.0.2.9'));
  }

  /** Sends a request as it is, for what {@link call} cannot say. */
  async send<TBody = Record<string, unknown>>(
    path: string,
    init: RequestInit,
  ): Promise<ITestAnswer<TBody>> {
    return toAnswer(
      await this.handler.handle(new Request(`${adminOrigin}${path}`, init), '192.0.2.9'),
    );
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.screens.close();
  }
}

async function toAnswer<TBody>(response: Response): Promise<ITestAnswer<TBody>> {
  const text = await response.text();
  const isJson = response.headers.get('Content-Type') === 'application/json';
  const body = (isJson && text !== '' ? JSON.parse(text) : null) as TBody;
  return { status: response.status, headers: response.headers, body };
}

async function addKey(
  { access }: ComponentScreens,
  { id = 'script', scope = 'write', lifetimeMs = 86_400_000, isRevoked = false }: ITestKey,
): Promise<string> {
  const secret = `secret-of-${id}`;
  const nowMs = access.clock.now().getTime();
  await access.server.store.outsideWrites.write([
    {
      sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt, revokedAt)
        VALUES (?1, ?1, ?2, ?3, 'owner', ?4, ?5, ?6)`,
      values: [
        ...[id, await hashText(secret), scope, nowMs],
        ...[nowMs + lifetimeMs, isRevoked ? nowMs : null],
      ],
    },
  ]);
  return secret;
}
