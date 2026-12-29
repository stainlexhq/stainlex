import { NodeHttpServerService } from '../../packages/status-runners/src/services/node-http-server.service.js';
import type { RequestHandlerService } from '../../packages/status-server/src/services/request-handler.service.js';
import { ComponentScreens } from '../../packages/status-server/src/test-support/component-screens.spec-support.js';
import type { HeadlessBrowser } from './headless-browser.ts';

/** The admin of the status page on this machine, over a real database, with the components of the mockups (F50, task 1750). */
export class StatusAdminStage {
  private constructor(
    /** The page behind the screens, to change it as somebody else would. */
    readonly screens: ComponentScreens,
    /** Where the admin is, without a slash at the end. */
    readonly address: string,
    /** Stops the server and deletes the database. */
    readonly close: () => Promise<void>,
  ) {}

  /** Opens it on a free port. */
  static async open(): Promise<StatusAdminStage> {
    const screens = await ComponentScreens.open();
    const { access } = screens;
    let handler: RequestHandlerService | null = null;
    // The admin has to know its own address, port included, so it is built once the port is known.
    const server = await new NodeHttpServerService({
      handle: (request, address): Promise<Response> =>
        handler?.handle(request, address) ?? Promise.resolve(new Response(null, { status: 503 })),
    }).listen(0, '127.0.0.1');
    // Browsers keep a secure cookie without HTTPS for this name only.
    const address = `http://localhost:${String(server.port)}`;
    handler = await access.buildAdminHandler({ adminUrl: address });
    return new StatusAdminStage(screens, address, async () => {
      await server.close();
      await screens.close();
    });
  }

  /**
   * Signs a member in with a link of the host, as a person does: open it, press the button.
   *
   * @param browser - the browser.
   * @param role - the member, whose name is their role.
   */
  async signIn(browser: HeadlessBrowser, role: string): Promise<void> {
    const { access } = this.screens;
    const link = await access
      .buildServerModule()
      .createSignInLinkService(access.server.store)
      .createLink({ email: `${role}@example.com`, adminUrl: this.address });
    await browser.goTo(link.address);
    await browser.evaluate("document.querySelector('.door button').click()");
    // The home screen comes with another task; that it does not say "sign in" is enough here.
    await browser.waitFor("location.pathname === '/' && document.readyState === 'complete'");
  }
}
