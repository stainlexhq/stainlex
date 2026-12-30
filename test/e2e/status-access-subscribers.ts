import { NodeHttpServerService } from '../../packages/status-runners/src/services/node-http-server.service.js';
import { SubscriberWorld } from '../../packages/status-server/src/test-support/subscriber-world.spec-support.js';
import type { IPublicPage } from './status-access-pages.ts';

/** The address of the subscriber whose pages are looked at. */
const readerAddress = 'reader@example.com';

/** The pages to confirm, change and leave, on this machine (F50, task 1798): the subscriber port over a real database. */
export class StatusAccessSubscribers {
  private constructor(
    /** The pages. */
    readonly pages: readonly IPublicPage[],
    /** Where the port is, without a slash at the end. */
    readonly address: string,
    private readonly world: SubscriberWorld,
    /** Stops the server and deletes the database. */
    readonly close: () => Promise<void>,
  ) {}

  /** Signs one reader up who has confirmed and one who has not, and serves their pages. */
  static async open(): Promise<StatusAccessSubscribers> {
    const world = await SubscriberWorld.open();
    const token = await world.subscribe(readerAddress, ['paymentsapi1']);
    await world.signUp('new@example.com');
    const { linkToken = '' } =
      (await world.listSubscribers()).find(({ linkToken: other }) => other !== token) ?? {};
    const server = await new NodeHttpServerService(world.handler).listen(0, '127.0.0.1');
    const pages = [
      { name: 'Confirm', path: `/confirm/${linkToken}` },
      { name: 'Change what you get', path: `/manage/${token}` },
      { name: 'Leave', path: `/leave/${token}` },
      { name: 'A link that leads nowhere', path: '/nothing-here' },
    ];
    const address = `http://127.0.0.1:${String(server.port)}`;
    return new StatusAccessSubscribers(pages, address, world, async () => {
      await server.close();
      await world.close();
    });
  }

  /** Gives the page another look, as the settings do. */
  async setLook(accentColour: string | null, theme = 'auto'): Promise<void> {
    await this.world.access.server.database.writeBatch([
      {
        sql: `UPDATE page SET settingsJson = json_set(settingsJson, '$.accentColour', ?1, '$.theme', ?2)`,
        values: [accentColour, theme],
      },
    ]);
  }
}
