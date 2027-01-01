import {
  createStatusModule,
  type IStatusDatabase,
  type IStatusMail,
  type IStatusMailer,
  type IStatusMailOutcome,
  type LogLine,
  type NoticeReleaseService,
  StatusConfigPart,
  StatusMailVerdict,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';

import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { signUpDayBucket, signUpRates } from '../constants/sign-up-rates.constant.js';
import type { IDeliverySenderParts } from '../interfaces/i-delivery-sender-parts.js';
import { DeliveryHoldService } from '../services/delivery-hold.service.js';
import type { ISignUpDay } from '../interfaces/i-sign-up-day.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertOutcome } from '../interfaces/i-team-alert-outcome.js';
import type { ITeamAlerter } from '../ports/team-alerter.port.js';
import { DeliveryLeaseService } from '../services/delivery-lease.service.js';
import { DeliveryMailService } from '../services/delivery-mail.service.js';
import { DeliveryOutcomeService } from '../services/delivery-outcome.service.js';
import { DeliverySenderService } from '../services/delivery-sender.service.js';
import { DeliverySweepService } from '../services/delivery-sweep.service.js';
import { MailPauseService } from '../services/mail-pause.service.js';
import { MailTroubleService } from '../services/mail-trouble.service.js';
import { toRateBucket } from '../services/rate-limit.service.js';
import { StoppedPartService } from '../services/stopped-part.service.js';
import { TeamAlertService } from '../services/team-alert.service.js';
import { AdminAccess } from './admin-access.spec-support.js';
import { testPage } from './screen-browser.spec-support.js';

/** One row of the queue. */
export interface IDeliveryTestRow {
  /** `notice to person`. */
  line: string;
  state: string;
  attempts: number;
  reason: string | null;
}

/** The team's one channel, which keeps what it was told. */
export class FakeTeamAlerter implements ITeamAlerter {
  readonly channel = 'a test';

  readonly part = StatusConfigPart.slackAlerts;

  readonly alerts: ITeamAlert[] = [];

  /** Whether a message gets through. */
  isReachable = true;

  /** What a message waits for before it arrives. */
  arrival: Promise<void> = Promise.resolve();

  async tell(alert: ITeamAlert): Promise<ITeamAlertOutcome> {
    const { isReachable } = this;
    if (isReachable) this.alerts.push(alert);
    await this.arrival;
    return { isDelivered: isReachable, reason: isReachable ? null : 'no way there' };
  }
}

/** What a provider says when it has taken a message. */
export const accepted: IStatusMailOutcome = { verdict: StatusMailVerdict.accepted, reason: null };

/** A mail provider that takes what it gets, and keeps it. Its answer comes a turn later, so that five are on their way. */
export class FakeProvider implements IStatusMailer {
  readonly mails: IStatusMail[] = [];

  /** Says what to answer to a message; it may take its time, or never answer. */
  answer: (mail: IStatusMail) => Promise<IStatusMailOutcome> | IStatusMailOutcome = () => accepted;

  /** Answers every message with this from now on. */
  answerWith(outcome: IStatusMailOutcome): void {
    this.answer = (): IStatusMailOutcome => outcome;
  }

  async send(mail: IStatusMail): Promise<IStatusMailOutcome> {
    this.mails.push(mail);
    await new Promise((resolve) => setImmediate(resolve));
    return this.answer(mail);
  }

  /** @returns how often each address got a message. */
  countByAddress(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { to } of this.mails) counts.set(to, (counts.get(to) ?? 0) + 1);
    return counts;
  }
}

/** A page with people and a queue in a SQLite file, and any number of senders on it. */
export class DeliveryWorld {
  /** The count of the sign-ups of a page that has not said what its provider takes. */
  readonly signUpDay: ISignUpDay = {
    bucket: toRateBucket(signUpDayBucket),
    rate: signUpRates.pageOfTheDay,
  };

  /** What the senders logged. */
  readonly logLines: string[] = [];

  /** Hears what the team is told. */
  readonly team = new FakeTeamAlerter();

  /** Takes the mail. */
  readonly provider = new FakeProvider();

  /** Says whether the first pass has compared the database with the public page. */
  readonly gate = new SettableGate();

  /** @param access - the database, with a page. */
  constructor(readonly access: AdminAccess) {}

  /**
   * Opens a page with one open incident, `outage`.
   *
   * @param peopleCount - how many subscribers of the whole page it has: `p1@example.com`, `p2@example.com` and so on.
   */
  static async open(peopleCount: number): Promise<DeliveryWorld> {
    const access = await AdminAccess.open([]);
    const world = new DeliveryWorld(access);
    await access.server.database.writeBatch([testPage]);
    await world.run(
      `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt)
        VALUES ('outage', 'page', 'incident', 'investigating', 'Payments fail', 'major', 'person', 0, 0, 0)`,
      `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ${String(peopleCount)})
        INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        SELECT 'p' || value, 'page', 'email', 'p' || value || '@example.com', 'hash' || value, 'active', 1, 't' || value, 0, '{}'
        FROM number`,
    );
    return world;
  }

  /** Runs statements in one batch, as a part that is not here would. */
  async run(...statements: readonly string[]): Promise<void> {
    await this.access.server.database.writeBatch(statements.map((sql) => ({ sql, values: [] })));
  }

  /** @returns the rows of a query. */
  read<TRow>(sql: string): Promise<TRow[]> {
    return this.access.server.database.readAll<TRow>({ sql, values: [] });
  }

  /**
   * Writes an update of the incident, with its notice, which waits for nothing. It moves the revision, as every change of content does.
   *
   * @param id - the update, also the text of it.
   * @param state - what it says of the incident.
   */
  async addUpdate(id: string, state = 'investigating'): Promise<void> {
    const now = String(this.access.clock.now().getTime());
    await this.run(
      `INSERT INTO incidentUpdate (id, incidentId, state, body, displayAt, createdAt, componentsJson)
        VALUES ('${id}', 'outage', '${state}', 'This is ${id}.', ${now}, ${now}, '[]')`,
      `UPDATE incident SET state = '${state}' WHERE id = 'outage'`,
      `UPDATE page SET revision = revision + 1`,
      `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
        VALUES ('${id}', 'page', 'incident', 'outage', 'update', '${id}', 1, '{"revision":0,"componentIds":[]}', ${now})`,
    );
  }

  /**
   * Writes updates one after the other, each with a delivery for everybody, none of them sent.
   *
   * @param ids - the updates, the oldest first.
   */
  async addWaiting(...ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      this.access.clock.advance(1_000);
      await this.addUpdate(id);
      await this.release();
    }
  }

  /** Makes the deliveries of the notices, without sending any. */
  async release(): Promise<void> {
    await this.createRelease(this.access.server.database).releaseDue('page');
  }

  /**
   * Builds a sender, as a server has one.
   *
   * @param database - its connection; the first server's when left out.
   * @param parts - what is different about it.
   */
  buildSender(
    database: IStatusDatabase = this.access.server.database,
    parts: Partial<IDeliverySenderParts> = {},
  ): DeliverySenderService {
    const { clock } = this.access;
    const statusModule = createStatusModule(this.access.parts);
    const store = statusModule.createStore(database);
    const reportFailure = (line: LogLine): void => void this.logLines.push(line);
    const memory = new StoppedPartService(store, clock);
    const alerts = new TeamAlertService([this.team], memory, null, reportFailure);
    const pauses = new MailPauseService(store.reader, clock);
    return new DeliverySenderService({
      ...{ reader: store.reader, clock, mailer: this.provider },
      noticeRelease: this.createRelease(database),
      leases: new DeliveryLeaseService(store, clock, this.signUpDay),
      rate: { waitForTurn: () => Promise.resolve() },
      holds: new DeliveryHoldService(store.reader, this.gate),
      sweeps: new DeliverySweepService(store, clock),
      // What comes next comes by itself, when a message is over.
      pause: () => new Promise(() => undefined),
      mails: new DeliveryMailService(store.reader, statusModule.createSubscriberMails(), {
        publicUrl: 'https://status.example.com',
        subscriberUrl: 'https://status-mail.example.net',
      }),
      outcomes: new DeliveryOutcomeService(store, pauses, clock),
      ...{ pauses, reportFailure },
      troubles: new MailTroubleService(store.reader, alerts),
      sendSwitch: { isOn: () => Promise.resolve(true) },
      ...parts,
    });
  }

  /** Lets so much time go by that every claim of a dead sender has run out. */
  passLease(): void {
    this.access.clock.advance(deliveryRules.leaseMs);
  }

  /** @returns the queue, by notice and person. */
  readQueue(): Promise<IDeliveryTestRow[]> {
    return this.read<IDeliveryTestRow>(
      "SELECT noticeId || ' to ' || subscriberId AS line, state, attempts, reason FROM delivery ORDER BY 1",
    );
  }

  /** @returns the queue as `notice to person: state`. */
  async readStates(): Promise<string[]> {
    return (await this.readQueue()).map(({ line, state }) => `${line}: ${state}`);
  }

  /** Closes the database. */
  close(): Promise<void> {
    return this.access.close();
  }

  private createRelease(database: IStatusDatabase): NoticeReleaseService {
    const statusModule = createStatusModule(this.access.parts);
    const store = statusModule.createStore(database);
    return statusModule.createClockServices(store, new SettableGate()).noticeRelease;
  }
}
