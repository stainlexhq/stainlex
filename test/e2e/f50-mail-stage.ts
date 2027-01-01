import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { expect } from 'vitest';

import type { IStatusSignInLinkJsonReport } from '../../apps/cli/src/interfaces/i-status-sign-in-link-json-report.js';
import { testOnlySmtpCertificate } from '../../packages/monitor-runners/src/services/test-only-smtp-tls.spec-support.js';
import { toMailSender } from '../../packages/status/src/services/mail-sender.function.js';
import type { TestProcess } from './f50-cli-process.ts';
import { type IArrivedMail, MailProvider } from './f50-mail-provider.ts';
import { apiKey, seededPageId } from './f50-page-seed.ts';
import { type PublicAddress, S3PageStore } from './f50-page-store.ts';
import { expectSuccess, StatusStage, type StoreKind, until } from './f50-support.ts';

/** Who the emails come from. */
const mailFrom = 'Acme status <status@acme.example>';

/** The folder of the backups, beside `status.yml`. */
export const backupFolder = 'backups';

/** The tables of the seed that name people, whose addresses are marks and no addresses. */
const peopleTables = [
  ...['delivery', 'notice', 'subscriber', 'suppression', 'mailTest'],
  ...['mailPause', 'linkedPageRead', 'linkedPage'],
];

/** Has every question to the DNS answered with nothing, so that the doctor of the test email's screen leaves this machine alone. */
const emptyDns = `data:text/javascript,${encodeURIComponent(
  "import { Resolver } from 'node:dns/promises'; for (const name of ['resolveTxt', 'resolveNs', 'resolve4', 'resolve6']) Resolver.prototype[name] = async () => [];",
)}`;

/** What a test wants to be different. */
export interface IMailStageOptions {
  /** `email.perSecond`. */
  readonly perSecond?: number;
  /** The kind of the public store. */
  readonly store?: StoreKind;
}

/** The body of a call that writes an incident. */
type IncidentFields = Readonly<
  Record<string, string | boolean | readonly string[] | Readonly<Record<string, string>>>
>;

/** Finds ports that nobody uses. The server has to know its own addresses before it starts. */
async function findFreePorts(): Promise<[number, number]> {
  const servers = [createServer(), createServer()];
  const ports = await Promise.all(
    servers.map(
      (server) =>
        new Promise<number>((resolve) => {
          server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
        }),
    ),
  );
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return [ports[0] ?? 0, ports[1] ?? 0];
}

/**
 * A page that sends emails, run by the real command (F50, task 1799): its server, its store, a mail provider with everybody's
 * mailbox, and whoever writes incidents by the API.
 */
export class MailStage {
  /** Every process, whose words are the log. */
  private readonly processes: TestProcess[] = [];

  private constructor(
    /** The page. */
    readonly page: StatusStage,
    /** Takes the emails. */
    readonly provider: MailProvider,
    private readonly adminPort: number,
    private readonly subscriberPort: number,
  ) {}

  /** Makes a page without a subscriber, whose server is not started yet. */
  static async open(address: PublicAddress, options: IMailStageOptions = {}): Promise<MailStage> {
    const { perSecond = 10, store = 'a folder' } = options;
    const [page, provider, ports] = await Promise.all([
      StatusStage.open(store, address),
      MailProvider.open(),
      findFreePorts(),
    ]);
    const stage = new MailStage(page, provider, ...ports);
    const certificatePath = join(page.hostFolder, 'provider.pem');
    await writeFile(certificatePath, testOnlySmtpCertificate);
    await writeFile(
      join(page.hostFolder, 'status.yml'),
      `publicUrl: ${address.url}
adminUrl: ${stage.adminUrl}
subscriberUrl: ${stage.subscriberUrl}
publishTo: '${page.store.address}'
backupTo: ./${backupFolder}
trustedProxies: 1
email: { smtpUrl: '{{env.SMTP_URL}}', from: '${mailFrom}', perSecond: ${String(perSecond)}, perDay: 5000 }
`,
    );
    page.hostVariables = {
      SMTP_URL: provider.url,
      NODE_EXTRA_CA_CERTS: certificatePath,
      NODE_OPTIONS: `--import=${emptyDns}`,
    };
    peopleTables.forEach((table) => page.writeRows(`DELETE FROM ${table}`));
    return stage;
  }

  /** The admin. Browsers keep a secure cookie without HTTPS for this name only. */
  get adminUrl(): string {
    return `http://localhost:${String(this.adminPort)}`;
  }

  /** Where people confirm, change and leave. */
  get subscriberUrl(): string {
    return `http://127.0.0.1:${String(this.subscriberPort)}`;
  }

  /** The ports of the server. */
  get ports(): readonly number[] {
    return [this.adminPort, this.subscriberPort];
  }

  /** The ports of this machine that the server calls: the mail provider, and the store when it is no folder. */
  get calledPorts(): readonly number[] {
    const { store } = this.page;
    const addresses = [
      this.provider.url,
      ...(store instanceof S3PageStore ? [store.s3.endpoint] : []),
    ];
    return addresses.map((address) => Number(new URL(address).port));
  }

  /**
   * Starts the server, and waits until it has published all it has.
   *
   * @param limitMs - after how long it counts as never.
   */
  async serve(limitMs?: number): Promise<void> {
    await this.page.serve([
      ...['--admin-port', String(this.adminPort)],
      ...['--subscriber-port', String(this.subscriberPort)],
    ]);
    this.processes.push(this.page.serverProcess);
    await this.page.waitForCatchUp([], limitMs);
  }

  /** Runs a command on the host to its end. @returns what it printed. */
  async run(...args: readonly string[]): Promise<string> {
    const process = this.page.startOnHost(args);
    this.processes.push(process);
    return (await expectSuccess(process)).stdout;
  }

  /** @returns a link that signs an owner in. */
  async createOwnerLink(): Promise<string> {
    const answer = await this.run(
      ...['sign-in-link', '--email', 'markedprivate-owner@example.com', '--role', 'owner'],
      ...['--format', 'json'],
    );
    return (JSON.parse(answer) as IStatusSignInLinkJsonReport).address;
  }

  /** Notes that a test email has passed, as the screen does it. */
  passTestEmail(): void {
    const sender = toMailSender({ from: mailFrom, smtpUrl: this.provider.url });
    this.page.writeRows(
      "INSERT INTO mailTest (channel, passedSender, passedAt) VALUES ('email', ?, ?)",
      ...[sender, Date.now()],
    );
  }

  /** Signs people up who have confirmed: `markedprivate-p1@example.com` and so on. */
  addPeople(count: number): void {
    this.page.writeRows(
      `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ?1)
        INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, confirmedAt, consentJson)
        SELECT 'p' || value, ?2, 'email', 'markedprivate-p' || value || '@example.com', 'hash' || value, 'active', 1,
          'MarkedPrivateToken' || value, 0, 0, '{}' FROM number`,
      ...[count, seededPageId],
    );
  }

  /** @returns the id of a component. */
  findComponent(name: string): string {
    const [row] = this.page.readRows<{ id: string }>(
      'SELECT id FROM component WHERE name = ?',
      name,
    );
    if (row === undefined) throw new Error(`There is no component ${name}.`);
    return row.id;
  }

  /** Writes an incident or a downtime by the API. @returns its id. */
  async write(fields: IncidentFields, id = ''): Promise<string> {
    const answer = await this.call(fields, id);
    expect(answer.status).toBe(id === '' ? 201 : 200);
    return ((await answer.json()) as { id: string }).id;
  }

  /** Calls the API to write an incident. */
  call(fields: IncidentFields, id = ''): Promise<Response> {
    return fetch(
      `${this.adminUrl}/v1/pages/${seededPageId}/incidents${id === '' ? '' : `/${id}`}`,
      {
        method: id === '' ? 'POST' : 'PATCH',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ incident: fields }),
      },
    );
  }

  /** Waits for an email. @returns it. */
  async waitForMail(to: string, subject: string, from = 0): Promise<IArrivedMail> {
    const find = (): IArrivedMail | undefined =>
      this.provider
        .readMails(from)
        .find((mail) => mail.to === to && mail.subject.includes(subject));
    await until(`${to} gets "${subject}"`, () => Promise.resolve(find() !== undefined));
    const mail = find();
    if (mail === undefined) throw new Error('It was there a moment ago.');
    return mail;
  }

  /** Waits until nobody waits for an email any more. */
  async waitForQueue(limitMs?: number): Promise<void> {
    const isEmpty = (): Promise<boolean> => {
      const waiting = this.page.readRows(
        "SELECT 1 FROM notice WHERE finishedAt IS NULL UNION ALL SELECT 1 FROM delivery WHERE state IN ('waiting', 'sending') LIMIT 1",
      );
      return Promise.resolve(waiting.length === 0);
    };
    await until('every email is out', isEmpty, limitMs);
  }

  /** Checks that no address of anybody is in a public file or a line that a process wrote. */
  async expectNoAddress(): Promise<void> {
    await this.page.expectNothingPrivate();
    const log = this.processes.map(({ stderr, stdout }) => stdout + stderr).join('\n');
    expect(findPrivateStrings(log)).toEqual([]);
    expect(log).not.toMatch(/[^\s@]+@example\.com/iu);
  }

  /** Ends everything, and deletes every file. */
  async close(): Promise<void> {
    await this.page.close();
    await this.provider.close();
  }
}
