import type { IHttpRequester } from '@stainlex/monitor';
import { ChangeActorKind, createStatusModule, IncidentState } from '@stainlex/status';
import { vi } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { IImportStanding } from '../interfaces/i-import-run.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import { formTokenField } from '../services/admin-form.service.js';
import { ImportStandingService } from '../services/import-standing.service.js';
import { AdminAccess, type ITestRequest, type ITestServer } from './admin-access.spec-support.js';
import {
  createPublicPageRule,
  type IInstatusAccount,
  instatusOrigin,
  instatusPublicHost,
  instatusRecordedMs,
  InstatusStandIn,
  readInstatusAccount,
} from './instatus-stand-in.spec-support.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';
import { readSentForm, readWords } from './sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
  StatuspageStandIn,
} from './statuspage-stand-in.spec-support.js';

/** The day after the trial page was recorded, so that its days are over. */
const startMs = Date.parse('2026-12-31T09:00:00Z');

/** The form for the key of Statuspage, as the first choice and the set-up page lead to it. */
export const statuspageStartPath = '/import?from=statuspage';

/** The same of Instatus. */
export const instatusStartPath = '/import?from=instatus';

/** What stands in a form of the screen that no other has. */
export const importForms = {
  read: 'name="action" value="read"',
  choose: 'name="action" value="choose"',
  apply: 'name="action" value="apply"',
  goOn: 'name="action" value="goOn"',
  otherKey: 'name="action" value="otherKey"',
} as const;

/** @returns another page of the same account. */
export function createOtherPage(
  name: string,
  fields: Partial<IStatuspagePage> = {},
): IStatuspagePage {
  const subdomain = name.toLowerCase().replaceAll(' ', '');
  const id = subdomain.padEnd(12, '0');
  return { ...readRecordedAccount().page, id, name, subdomain, ...fields };
}

/** The admin with an owner, before a stand-in for Statuspage: what a person does on the screen of the import. */
export class ImportScreens {
  /** Whatever failed and was written to the log. */
  readonly log: string[] = [];

  /** Answers for the images, and for the pages of the status hub. */
  readonly guardedFetch = new FakeGuardedFetch();

  /** Ends the server that runs now. */
  private stopping = new AbortController();

  /** What this server does after its answers. */
  private works: Array<Promise<void>> = [];

  private cookie = '';

  /** Sends to the server that runs now; `null` before the first one. */
  private send: ITestServer['send'] | null = null;

  private constructor(
    readonly access: AdminAccess,
    readonly statuspage: StatuspageStandIn,
    /** Answers for Instatus; `null` when a spec does not need it. */
    readonly instatus: InstatusStandIn | null = null,
  ) {
    // Waiting from one question to the next takes no time here.
    const createListener =
      (intervalMs: number) =>
      (path: string): void => {
        access.clock.advance(intervalMs);
        this.onRequest(path);
      };
    statuspage.onRequest = createListener(1_100);
    if (instatus === null) return;
    instatus.onRequest = createListener(3_100);
    this.guardedFetch.rules.set(instatusPublicHost, createPublicPageRule(instatus.account));
  }

  /** @param account - what Statuspage holds; the recorded page unless said otherwise. */
  static async start(account: IStandInAccount = readRecordedAccount()): Promise<ImportScreens> {
    const access = await AdminAccess.open();
    access.clock.advance(startMs - access.clock.now().getTime());
    const screens = new ImportScreens(access, await StatuspageStandIn.start(account));
    await screens.startServer();
    await screens.signIn();
    return screens;
  }

  /** The same with a stand-in for Instatus, a minute after its account was recorded. */
  static async startInstatus(
    account: IInstatusAccount = readInstatusAccount(),
  ): Promise<ImportScreens> {
    const access = await AdminAccess.open();
    const { clock } = access;
    clock.advance(instatusRecordedMs - clock.now().getTime());
    const instatus = await InstatusStandIn.start(account, () => clock.now().getTime());
    const statuspage = await StatuspageStandIn.start(readRecordedAccount());
    const screens = new ImportScreens(access, statuspage, instatus);
    await screens.startServer();
    await screens.signIn();
    return screens;
  }

  /** What the stand-in does when a request comes. */
  onRequest: (path: string) => void = () => undefined;

  /** Waited for before a service gets a request, so that a test can look at the screen in between. */
  beforeRequest: (path: string) => Promise<void> = () => Promise.resolve();

  /** Starts a server over the database, as after a restart. */
  async startServer(options: Partial<IAdminHandlerOptions> = {}): Promise<void> {
    this.stopping = new AbortController();
    this.works = [];
    this.send = await this.access.openAdmin({
      httpRequester: {
        send: async (request, signal) => {
          await this.beforeRequest(new URL(request.url).pathname);
          return this.findStandIn(request.url).send(request, signal);
        },
      },
      guardedFetch: this.guardedFetch,
      stopSignal: this.stopping.signal,
      runInBackground: (work) => void this.works.push(work()),
      reportFailure: (line) => void this.log.push(line),
      ...options,
    });
  }

  /** @returns who answers at an address: each takes the calls for its own host only. */
  private findStandIn(url: string): IHttpRequester {
    const { instatus, statuspage } = this;
    return instatus !== null && url.startsWith(instatusOrigin) ? instatus : statuspage;
  }

  /** Stops the server as SIGTERM does, and waits for what is under way. */
  async stopServer(): Promise<void> {
    this.stopping.abort();
    await this.finishWork();
  }

  /** Waits until nothing goes on behind the screen. */
  async finishWork(): Promise<void> {
    await Promise.all(this.works);
  }

  /** Signs the owner in. */
  async signIn(role = MemberRole.owner): Promise<void> {
    this.cookie = await this.access.signIn(role);
  }

  /** Sends a request as the owner. */
  private request(request: ITestRequest): Promise<Response> {
    if (this.send === null) throw new Error('No server runs.');
    return this.send(request);
  }

  /** Opens an address. */
  open(path = '/import'): Promise<Response> {
    return this.request({ path, cookie: this.cookie });
  }

  /** @returns the markup at an address. */
  async readHtml(path?: string): Promise<string> {
    return (await this.open(path)).text();
  }

  /** @returns the words at an address. */
  async readText(path?: string): Promise<string> {
    return readWords(await this.readHtml(path));
  }

  /** Fills in a form of an address and sends it. */
  async post(
    marker: string,
    values: Readonly<Record<string, string>> = {},
    path?: string,
  ): Promise<Response> {
    return this.postSaved(await this.readHtml(path), marker, values);
  }

  /** The same with a screen that was opened before. */
  postSaved(
    html: string,
    marker: string,
    values: Readonly<Record<string, string>> = {},
  ): Promise<Response> {
    const { form, path: action } = readSentForm(html, marker);
    Object.entries(values).forEach(([name, value]) => form.set(name, value));
    return this.request({ method: 'POST', path: action, form, cookie: this.cookie });
  }

  /** The same in a session that began after the screen was opened, once the person has said that they mean it. */
  async postAnew(
    html: string,
    marker: string,
    values: Readonly<Record<string, string>> = {},
  ): Promise<Response> {
    return this.postSaved(html, marker, { ...values, [formTokenField]: await this.readToken() });
  }

  /** Signs the owner out. */
  async signOut(): Promise<void> {
    const form = { [formTokenField]: await this.readToken() };
    await this.request({ method: 'POST', path: '/sign-out', form, cookie: this.cookie });
  }

  /** Tells readers of an incident, as somebody of the team does. */
  async reportIncident(name: string): Promise<void> {
    const { parts, server } = this.access;
    const { incidents } = createStatusModule(parts).createContentServices(server.store);
    const [page] = await this.query<{ id: string }>('SELECT id FROM page');
    const change = {
      ...{ id: 'reported0001', pageId: page?.id ?? '' },
      actor: { kind: ChangeActorKind.member, id: MemberRole.owner },
    };
    await incidents.open(
      { change, seenRevision: null },
      { state: IncidentState.investigating, name, message: 'We look into it.', components: [] },
    );
  }

  /** @returns the token that every form of the session carries. */
  private async readToken(): Promise<string> {
    return (await this.access.readMember(this.cookie)).formToken;
  }

  /** Gives the key, and waits until the reading has ended or asks something. */
  async readAccount(apiKey = standInKey, path = statuspageStartPath): Promise<Response> {
    const answer = await this.post(importForms.read, { apiKey }, path);
    await vi.waitFor(async () => assertAtRest(await this.readHtml()), {
      timeout: 60_000,
      interval: 250,
    });
    return answer;
  }

  /** Presses the one button, and waits until everything is written. */
  async apply(values: Readonly<Record<string, string>> = {}): Promise<Response> {
    const answer = await this.post(importForms.apply, values);
    await this.finishWork();
    return answer;
  }

  /** @returns how far the newest import is, by the database. */
  readStanding(): Promise<IImportStanding> {
    const { access } = this;
    return new ImportStandingService(access.server.store.reader, access.clock).find();
  }

  /** @returns the rows of a query. */
  query<TRow>(sql: string): Promise<TRow[]> {
    return this.access.server.store.reader.readAll<TRow>({ sql, values: [] });
  }

  async close(): Promise<void> {
    await this.stopServer();
    await this.statuspage.close();
    await this.instatus?.close();
    await this.access.close();
  }
}

/** Throws while a screen shows work that goes on. */
function assertAtRest(html: string): void {
  if (html.includes('data-live')) throw new Error('The import still goes on.');
}
