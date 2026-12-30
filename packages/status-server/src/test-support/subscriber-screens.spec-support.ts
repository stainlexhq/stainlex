import { subscribersPath } from '../constants/subscribers-path.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { ITestServer } from './admin-access.spec-support.js';
import { ScreenBrowser } from './screen-browser.spec-support.js';
import { readWords } from './sent-page.spec-support.js';
import { mailSender, subscriberOrigin, SubscriberWorld } from './subscriber-world.spec-support.js';

/** The admin beside the subscriber port, on one database: people sign up there, and the team looks here. */
export class SubscriberScreens {
  private constructor(
    /** The port where people sign up, confirm and leave. */
    readonly world: SubscriberWorld,
    /** Sends a request to the admin. */
    readonly send: ITestServer['send'],
  ) {}

  /** Opens both, with a member of each role; a member's id is the role. */
  static async open(): Promise<SubscriberScreens> {
    const world = await SubscriberWorld.open();
    const { access, mailer } = world;
    await access.server.database.writeBatch(
      Object.values(MemberRole).map((role) => ({
        sql: 'INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?2, ?3, ?1, 0)',
        values: [role, `The ${role}`, `${role}@example.com`],
      })),
    );
    const send = await access.openAdmin({
      ...{ email: { ...mailSender, perSecond: 10, perDay: 50_000 } },
      ...{
        subscriberUrl: subscriberOrigin,
        mail: { mailer, runAfterAnswer: (): void => undefined },
      },
    });
    return new SubscriberScreens(world, send);
  }

  /**
   * Signs somebody of the team in, and opens the screen.
   *
   * @param role - who looks.
   * @param query - what stands after the path, with its `?`.
   */
  async openAs(role: MemberRole, query = ''): Promise<ScreenBrowser> {
    const browser = new ScreenBrowser(this.send, await this.world.access.signIn(role));
    await browser.open(`${subscribersPath}${query}`);
    return browser;
  }

  /** Puts somebody's address aside, as a refusal for good does. */
  quarantine(address: string): Promise<void> {
    return this.world.write(
      `UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5 WHERE address = '${address}'`,
    );
  }

  /** Closes the database. */
  close(): Promise<void> {
    return this.world.close();
  }
}

/** @returns what a person reads on a screen, without the menu. */
export function readMain(html: string): string {
  return readWords(html.slice(html.indexOf('<main')));
}
