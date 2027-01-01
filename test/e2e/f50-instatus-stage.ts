import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { testOnlySmtpCertificate } from '../../packages/monitor-runners/src/services/test-only-smtp-tls.spec-support.js';
import type { IJsonObject } from '../../packages/status-server/src/interfaces/i-json-value.js';
import { instatusPerson } from '../../packages/status-server/src/test-support/instatus-people-world.spec-support.js';
import {
  type IInstatusAccount,
  instatusOrigin,
  instatusRecordedMs,
  InstatusStandIn,
  readInstatusAccount,
} from '../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import { toMailSender } from '../../packages/status/src/services/mail-sender.function.js';
import {
  findFreePort,
  ImportServer,
  type IServedImport,
  serveForImport,
} from './f50-import-server.ts';
import { instatusTestCertificate, instatusTestHosts } from './f50-instatus-certificate.ts';
import { InstatusPublicPage } from './f50-instatus-public-page.ts';
import { MailProvider } from './f50-mail-provider.ts';
import { FolderPageStore } from './f50-page-store.ts';

/** Who the emails would come from. */
const mailFrom = 'Larkmoor <status@larkmoor.example>';

/** The words of a postmortem that nobody has published. */
export const draftWords = 'The draft that blames the wick maker.';

/** The component that the page at Instatus does not show. */
export const hiddenComponent = { id: 'cm0fog0000000000000000000', name: 'Fog Relay' };

/** What a call to any other host is answered with, and what the log then says. */
export const strayCall = 'A call that leaves this machine';

/**
 * Leads the calls of the real command line to this machine, **from outside of it, since no setting of the product can**: those to the API by
 * `fetch`, as for Statuspage. For the public page it answers in place of the DNS with a public address, and changes where the
 * connection ends. So every check of the guarded fetch runs, and so does the one of the certificate. Any other host is refused.
 */
export const instatusPreload = `import { Resolver } from 'node:dns/promises';
import { syncBuiltinESMExports } from 'node:module';
import tls from 'node:tls';

const hosts = ${JSON.stringify(Object.values(instatusTestHosts))};
for (const name of ['resolveTxt', 'resolveNs', 'resolve6']) Resolver.prototype[name] = async () => [];
Resolver.prototype.resolve4 = async (name) => (hosts.includes(name) ? ['1.0.0.1'] : []);

const { connect } = tls;
const lookup = (_name, _options, callback) =>
  setImmediate(callback, null, [{ address: '127.0.0.1', family: 4 }]);
tls.connect = (options, ...rest) =>
  hosts.includes(options?.servername)
    ? connect({ ...options, port: Number(process.env.INSTATUS_PAGE_PORT), lookup }, ...rest)
    : connect(options, ...rest);
syncBuiltinESMExports();

const { fetch: send } = globalThis;
globalThis.fetch = async (address, options) => {
  const { origin, pathname, search } = new URL(String(address));
  if (origin === ${JSON.stringify(instatusOrigin)}) {
    return send(process.env.INSTATUS_STAND_IN + pathname + search, options);
  }
  process.stderr.write(${JSON.stringify(strayCall)} + ': ' + origin + '\\n');
  throw new Error('No such host');
};
`;

/** @returns an update of an incident that is a postmortem nobody has published, in the form of the one that was. */
function createDraft(incidents: readonly IJsonObject[]): IJsonObject {
  const updates = incidents.flatMap((one) => one.updates as readonly IJsonObject[]);
  const published = updates.find(({ status }) => status === 'POSTMORTEM');
  if (published === undefined) throw new Error('No postmortem was recorded.');
  const text = JSON.stringify(published).replaceAll(
    'A full disk slowed the checkout down.',
    draftWords,
  );
  return { ...(JSON.parse(text) as IJsonObject), id: 'cm0draft00000000000000000' };
}

/**
 * Makes the recorded account one that has something to hide: a hidden component, which two incidents name, and the draft of a postmortem,
 * beside the two private incidents it has. Everything happened as long ago as on the day of the recording.
 */
export function createFullAccount(): IInstatusAccount {
  const elapsedMs = Date.now() - instatusRecordedMs;
  const recorded = JSON.stringify(readInstatusAccount()).replaceAll(
    /\d{4}-\d\d-\d\dT[\d:.]+Z/gu,
    (time) => new Date(Date.parse(time) + elapsedMs).toISOString(),
  );
  const account = JSON.parse(recorded) as IInstatusAccount;
  const incidents = account.incidents.map((one) =>
    one.id === 'cm0forty00000000000000000'
      ? {
          ...one,
          updates: [...(one.updates as readonly IJsonObject[]), createDraft(account.incidents)],
        }
      : one,
  );
  const people = [
    instatusPerson('ada'),
    instatusPerson('bob', { all: false, components: ['cm0group00000000000000000'] }),
    instatusPerson('cyd', {
      all: false,
      components: ['cm0cardpayments0000000000', hiddenComponent.id],
    }),
  ].map((person) => ({ ...person }));
  return { ...account, incidents, people, unlistedIds: [hiddenComponent.id] };
}

/** `stainlex status serve` as a user has it, which can send emails, before stand-ins for Instatus (F50, task 1910). */
export class InstatusStage extends ImportServer {
  private constructor(
    /** Its API. */
    readonly instatus: InstatusStandIn,
    /** Its public page, and the domain of the team. */
    readonly publicPage: InstatusPublicPage,
    /** Would take the emails. */
    readonly mail: MailProvider,
    served: IServedImport,
  ) {
    super(served);
  }

  /** @param account - what Instatus holds. */
  static async open(account: IInstatusAccount): Promise<InstatusStage> {
    const publicPage = new InstatusPublicPage(account, ['cm0draft00000000000000000']);
    const [instatus, mail, subscriberPort] = await Promise.all([
      InstatusStandIn.start(account, () => Date.now()),
      MailProvider.open(),
      findFreePort(),
      publicPage.open(),
    ]);
    const served = await serveForImport({
      preload: instatusPreload,
      files: { 'hosts.pem': `${instatusTestCertificate}${testOnlySmtpCertificate}` },
      environment: {
        INSTATUS_STAND_IN: instatus.localOrigin,
        INSTATUS_PAGE_PORT: String(publicPage.port),
        NODE_EXTRA_CA_CERTS: 'hosts.pem',
        SMTP_URL: mail.url,
      },
      settings: `subscriberUrl: http://127.0.0.1:${String(subscriberPort)}
trustedProxies: 1
email: { smtpUrl: '{{env.SMTP_URL}}', from: '${mailFrom}' }
`,
      flags: ['--subscriber-port', String(subscriberPort)],
    });
    return new InstatusStage(instatus, publicPage, mail, served);
  }

  /** What readers get. */
  get store(): FolderPageStore {
    return new FolderPageStore(join(this.place.folder, 'page'));
  }

  /** Notes that a test email has passed, as its screen does: from now on nothing but the import itself holds an email back. */
  passTestEmail(): void {
    this.withDatabase((database) =>
      database
        .prepare("INSERT INTO mailTest (channel, passedSender, passedAt) VALUES ('email', ?, ?)")
        .run(toMailSender({ from: mailFrom, smtpUrl: this.mail.url }), Date.now()),
    );
  }

  /** @returns rows of the database, beside the server that has it open. */
  query<TRow>(sql: string): TRow[] {
    return this.withDatabase((database) => database.prepare(sql).all() as TRow[]);
  }

  /** Stops everything, and deletes what it made. */
  override async close(): Promise<void> {
    await super.close();
    await Promise.all([this.instatus.close(), this.publicPage.close(), this.mail.close()]);
  }

  private withDatabase<TResult>(work: (database: DatabaseSync) => TResult): TResult {
    const database = new DatabaseSync(join(this.place.folder, 'status.sqlite'), { timeout: 5_000 });
    try {
      return work(database);
    } finally {
      database.close();
    }
  }
}
