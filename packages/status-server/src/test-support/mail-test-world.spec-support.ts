import type { IStatusEmailConfig, IStatusMail } from '@stainlex/status';

import { testEmailPath } from '../constants/test-email-path.constant.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorSources } from '../interfaces/i-doctor-options.js';
import { DoctorMailService } from '../services/doctor-mail.service.js';
import { DoctorService } from '../services/doctor.service.js';
import { SendSwitchService } from '../services/send-switch.service.js';
import { adminOrigin } from './admin-access.spec-support.js';
import { DeliveryWorld } from './delivery-world.spec-support.js';
import { createDoctorSources, FakeDns } from './doctor-world.spec-support.js';
import { buildReceivedHeaders, type IReceivedMailParts } from './received-mail.spec-support.js';
import { ScreenBrowser } from './screen-browser.spec-support.js';
import { FakeHttpRequester } from './tick-world.spec-support.js';

/** `email` of the test. */
export const testEmailConfig: IStatusEmailConfig = {
  smtpUrl: 'smtps://relay-user:secret@smtp.provider.example',
  from: 'Larkmoor status <status@larkmoor.example>',
  perSecond: 10,
  perDay: 50_000,
};

/** A page with subscribers, a queue and an owner who is about to send the test email. */
export class MailTestWorld {
  /** The records of the domain, as they should be. */
  readonly dns = new FakeDns();

  private constructor(
    /** The queue, and the provider that takes the mail. */
    readonly queue: DeliveryWorld,
    /** `email` of `status.yml`. */
    private readonly email: IStatusEmailConfig,
  ) {
    this.dns.textRecords.set('larkmoor.example', ['google-site=1', 'v=spf1 -all']);
    this.dns.textRecords.set('_dmarc.larkmoor.example', ['v=DMARC1; p=none']);
  }

  /**
   * Opens one.
   *
   * @param peopleCount - how many subscribers it has.
   * @param email - what is different in `email`.
   */
  static async open(
    peopleCount: number,
    email: Partial<IStatusEmailConfig> = {},
  ): Promise<MailTestWorld> {
    const queue = await DeliveryWorld.open(peopleCount);
    await queue.run(
      `INSERT INTO member (id, name, email, role, createdAt) VALUES ('owner', 'Ada', 'ada@example.com', 'owner', 0)`,
    );
    return new MailTestWorld(queue, { ...testEmailConfig, ...email });
  }

  /** @returns the same page, after a change of `email` in `status.yml`. */
  static reopen(queue: DeliveryWorld, email: Partial<IStatusEmailConfig>): MailTestWorld {
    return new MailTestWorld(queue, { ...testEmailConfig, ...email });
  }

  /** What the doctor looks at. */
  get sources(): IDoctorSources {
    const { reader } = this.queue.access.server.store;
    const sources = createDoctorSources(reader, new FakeHttpRequester());
    const { email } = this;
    const subscriberUrl = 'https://status-mail.larkmoor.example';
    return {
      ...sources,
      config: { ...sources.config, email, subscriberUrl },
      dnsLookup: this.dns,
    };
  }

  /** @returns a browser in which the owner has the screen open. */
  async openScreen(): Promise<ScreenBrowser> {
    const { access, provider } = this.queue;
    const { config } = this.sources;
    const send = await access.openAdmin({
      ...{ email: this.email, subscriberUrl: config.subscriberUrl, doctor: this.sources },
      mail: { mailer: provider, runAfterAnswer: () => undefined },
      adminUrl: adminOrigin,
    });
    const browser = new ScreenBrowser(send, await access.signIn('owner'));
    await browser.open(testEmailPath);
    return browser;
  }

  /** Works the queue off as a server does, with the switch of this sender. */
  async sendQueue(): Promise<void> {
    const sendSwitch = new SendSwitchService(this.queue.access.server.store.reader, this.email);
    const sender = this.queue.buildSender(undefined, { sendSwitch });
    if (await sender.hasWork()) await sender.run();
  }

  /** Runs the checks of the mail, and gives what is wrong. */
  async findAll(): Promise<IDoctorFinding[]> {
    const report = await new DoctorService([new DoctorMailService(this.sources)]).run();
    return report.checks.flatMap(({ findings }) => findings);
  }
}

/** @returns the headers of a test email as they arrive. */
export function receive(mail: IStatusMail | undefined, parts: IReceivedMailParts = {}): string {
  return buildReceivedHeaders({
    leaveAddress: mail?.headers?.['List-Unsubscribe'] ?? '',
    ...parts,
  });
}
