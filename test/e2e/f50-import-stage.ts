import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
  statuspageOrigin,
  StatuspageStandIn,
} from '../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { ImportServer, type IServedImport, serveForImport } from './f50-import-server.ts';
import type { HeadlessBrowser } from './headless-browser.ts';

/** Sends every call for Statuspage to the stand-in, so that the real command line reaches no real host. */
const preload = `const { fetch: send } = globalThis;
globalThis.fetch = (address, options) =>
  send(String(address).replace(${JSON.stringify(statuspageOrigin)}, process.env.STATUSPAGE_STAND_IN), options);
`;

/** `stainlex status serve` as a user has it, in an empty folder, before a stand-in for Statuspage (F50, task 1808). */
export class ImportStage extends ImportServer {
  private constructor(
    readonly statuspage: StatuspageStandIn,
    served: IServedImport,
  ) {
    super(served);
  }

  /** @param account - what Statuspage holds; the recorded page unless said otherwise. */
  static async open(account: IStandInAccount = readRecordedAccount()): Promise<ImportStage> {
    const statuspage = await StatuspageStandIn.start(account);
    const environment = { STATUSPAGE_STAND_IN: statuspage.localOrigin };
    return new ImportStage(statuspage, await serveForImport({ preload, environment }));
  }

  /** Types the key and presses the button, as a person does. */
  async giveKey(browser: HeadlessBrowser): Promise<void> {
    await this.sendKey(browser, standInKey);
  }

  /** Stops everything, and deletes what it made. */
  override async close(): Promise<void> {
    await super.close();
    await this.statuspage.close();
  }
}
