import {
  hashSubscriberAddress,
  type IBackupStore,
  type IStatusMail,
  type IStatusMailer,
  type IStatusMailOutcome,
  type IStatusStore,
  StatusMailVerdict,
  toMailSender,
} from '@stainlex/status';

import type { IDeliverySenderParts } from '../interfaces/i-delivery-sender-parts.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { DeliverySenderService } from '../services/delivery-sender.service.js';
import type { RequestHandlerService } from '../services/request-handler.service.js';
import { AdminAccess, createSender, type ITestRequest } from './admin-access.spec-support.js';
import { DeliveryWorld } from './delivery-world.spec-support.js';
import { testPage } from './screen-browser.spec-support.js';

/** `publicUrl` of the test: the page with the form. */
export const pageOrigin = 'https://status.example.com';

/** `subscriberUrl` of the test. */
export const subscriberOrigin = 'https://status-mail.example.net';

/** The address most tests sign up with. */
export const readerAddress = 'reader@example.com';

/** The sender of the test. */
export const mailSender = { from: 'status@example.com', smtpUrl: 'smtps://smtp.example.com' };

/** Notes that a test email of a sender has passed, as its screen does. */
export async function passMailTest(
  store: Pick<IStatusStore, 'outsideWrites'>,
  sender: Parameters<typeof toMailSender>[0],
): Promise<void> {
  await store.outsideWrites.write([
    {
      sql: `INSERT INTO mailTest (channel, passedSender, passedAt) VALUES ('email', ?1, 1)
  ON CONFLICT (channel) DO UPDATE SET passedSender = excluded.passedSender, passedAt = excluded.passedAt`,
      values: [toMailSender(sender)],
    },
  ]);
}

/** One subscriber as the database has them. */
export interface ISubscriberTestRow {
  id: string;
  address: string;
  addressHash: string;
  state: string;
  isWholePage: number;
  linkToken: string;
  createdAt: number;
  confirmedAt: number | null;
  consentJson: string;
  quarantinedAt: number | null;
}

/** Keeps the mails instead of sending them. */
export class FakeMailer implements IStatusMailer {
  readonly mails: IStatusMail[] = [];

  /** What the provider says next. */
  outcome: IStatusMailOutcome = { verdict: StatusMailVerdict.accepted, reason: null };

  send(mail: IStatusMail): Promise<IStatusMailOutcome> {
    this.mails.push(mail);
    return Promise.resolve(this.outcome);
  }
}

/** The subscriber port over a real SQLite file, with a page of three components, one of which is archived. */
export class SubscriberWorld {
  /** What the server logged. */
  readonly logLines: string[] = [];

  /** What the team was told. */
  readonly alerts: ITeamAlert[] = [];

  /** Keeps what the server sends. */
  readonly mailer = new FakeMailer();

  /** The work that waits for the answers to leave. */
  private readonly waitingWork: Array<() => Promise<void>> = [];

  private constructor(
    readonly access: AdminAccess,
    private readonly getHandler: () => RequestHandlerService,
  ) {}

  /**
   * @param isMailOn - whether the server can send mail.
   * @param backupFiles - the private store of the backups; none when left out.
   * @param perDay - how many mails the provider takes in a day.
   * @returns the port of a page that is set up.
   */
  static async open(
    isMailOn = true,
    backupFiles: IBackupStore | null = null,
    perDay?: number,
  ): Promise<SubscriberWorld> {
    const access = await AdminAccess.open([]);
    const component = (id: string, name: string, archivedAt: number | null): typeof testPage => ({
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt, archivedAt)
        VALUES (?1, 'page', ?2, 0, 0, 0, ?3)`,
      values: [id, name, archivedAt] as never[],
    });
    await access.server.database.writeBatch([
      testPage,
      component('paymentsapi1', 'Payments API', null),
      component('webhooks0001', 'Webhooks', null),
      component('oldreports01', 'Old reports', 1),
    ]);
    await passMailTest(access.server.store, mailSender);
    return SubscriberWorld.openBeside(access, isMailOn, backupFiles, perDay);
  }

  /**
   * @param access - a database with a page.
   * @param isMailOn - whether the server can send mail.
   * @param backupFiles - the private store of the backups; none when left out.
   * @param perDay - how many mails the provider takes in a day.
   * @returns the port on that database.
   */
  static async openBeside(
    access: AdminAccess,
    isMailOn = true,
    backupFiles: IBackupStore | null = null,
    perDay?: number,
  ): Promise<SubscriberWorld> {
    let handler: RequestHandlerService | null = null;
    const world = new SubscriberWorld(access, () => {
      if (handler === null) throw new Error('The port is not built.');
      return handler;
    });
    handler = await access.buildServerModule().createSubscriberHandler({
      store: access.server.store,
      publishTarget: access.publishTarget,
      backupFiles,
      publicUrl: pageOrigin,
      subscriberUrl: subscriberOrigin,
      trustedProxies: 1,
      email: isMailOn ? { ...mailSender, ...(perDay === undefined ? {} : { perDay }) } : null,
      alerts: { tell: (alert) => Promise.resolve(world.alerts.push(alert) > 0) },
      runAfterAnswer: (work) => void world.waitingWork.push(work),
      reportFailure: (line) => void world.logLines.push(line),
    });
    return world;
  }

  /** The handler, to walk its routes. */
  get handler(): RequestHandlerService {
    return this.getHandler();
  }

  /** Makes the server one whose test email has not passed. */
  switchOff(): Promise<void> {
    return this.write('DELETE FROM mailTest');
  }

  /** Sends a request, and leaves what it left for later undone. */
  send(request: ITestRequest): Promise<Response> {
    return createSender(this.handler)(request);
  }

  /** Does what the answers so far left for later. */
  async finishWork(): Promise<void> {
    for (const work of this.waitingWork.splice(0)) await work();
  }

  /**
   * Signs up as a browser without a script does, from the public page.
   *
   * @param email - what was typed.
   * @param parts - the components that were ticked; none for the whole page.
   * @param request - what is different about the request.
   */
  async signUp(
    email: string,
    parts: readonly string[] = [],
    request: Partial<ITestRequest> = {},
  ): Promise<Response> {
    const form = new URLSearchParams({ email, what: parts.length === 0 ? 'all' : 'some' });
    parts.forEach((part) => form.append('part', part));
    const response = await this.send({
      ...{ method: 'POST', path: '/subscribe', form },
      ...request,
      headers: { Origin: pageOrigin, 'Sec-Fetch-Site': 'cross-site', ...request.headers },
    });
    await this.finishWork();
    return response;
  }

  /** Presses the button of the open confirm page. */
  async confirm(token: string, headers: Record<string, string | null> = {}): Promise<Response> {
    const page = await (await this.send({ path: `/confirm/${token}` })).text();
    const agreed = /name="agreed" value="([^"]*)"/.exec(page)?.[1] ?? '';
    return this.press(token, agreed, headers);
  }

  /** Sends the form of a confirm page that was opened before. */
  press(
    token: string,
    agreed: string,
    headers: Record<string, string | null> = {},
  ): Promise<Response> {
    return this.send({
      ...{ method: 'POST', path: `/confirm/${token}`, form: { agreed } },
      headers: { Origin: subscriberOrigin, ...headers },
    });
  }

  /**
   * Signs somebody up who confirms at once.
   *
   * @param email - their address.
   * @param parts - the components they want; none for the whole page.
   * @returns the token of their links.
   */
  async subscribe(email: string, parts: readonly string[] = []): Promise<string> {
    await this.signUp(email, parts);
    const { linkToken = '' } =
      (await this.listSubscribers()).find(({ address }) => address === email) ?? {};
    await this.confirm(linkToken);
    return linkToken;
  }

  /** Leaves as a mail program does by itself (RFC 8058): no cookie, no origin, one field. */
  leave(token: string, headers: Record<string, string | null> = {}): Promise<Response> {
    return this.send({
      ...{ method: 'POST', path: `/leave/${token}` },
      form: { 'List-Unsubscribe': 'One-Click' },
      headers: { Origin: null, 'Sec-Fetch-Site': null, 'Sec-Fetch-Dest': null, ...headers },
    });
  }

  /**
   * @param parts - what is different about it.
   * @returns the part of the server that sends the emails.
   */
  createMailPart(parts: Partial<IDeliverySenderParts> = {}): DeliverySenderService {
    return new DeliveryWorld(this.access).buildSender(undefined, {
      mailer: this.mailer,
      reportFailure: (line) => void this.logLines.push(line),
      ...parts,
    });
  }

  /** @returns every subscriber, by when they came. */
  listSubscribers(): Promise<ISubscriberTestRow[]> {
    return this.read<ISubscriberTestRow>('SELECT * FROM subscriber ORDER BY rowid');
  }

  /** @returns one subscriber; throws without exactly one. */
  async readSubscriber(): Promise<ISubscriberTestRow> {
    const [subscriber, ...others] = await this.listSubscribers();
    if (subscriber === undefined || others.length > 0) throw new Error('Not one subscriber.');
    return subscriber;
  }

  /** @returns the rows of a query. */
  read<T extends object>(sql: string): Promise<T[]> {
    return this.access.server.store.reader.readAll<T>({ sql, values: [] });
  }

  /** Writes as an import or a leave would. */
  async write(sql: string): Promise<void> {
    await this.access.server.store.outsideWrites.write([{ sql, values: [] }]);
  }

  /** @returns the hash of an address on the test's page. */
  hash(address: string): Promise<string> {
    return hashSubscriberAddress('k', address);
  }

  /** Closes the database. */
  close(): Promise<void> {
    return this.access.close();
  }
}
