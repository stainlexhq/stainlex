import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
  statuspageOrigin,
  StatuspageStandIn,
} from '../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { type IProcessPlace, TestProcess } from './f50-cli-process.ts';
import type { HeadlessBrowser } from './headless-browser.ts';

/** Sends every call for Statuspage to the stand-in, so that the real command line reaches no real host. */
const preload = `const { fetch: send } = globalThis;
globalThis.fetch = (address, options) =>
  send(String(address).replace(${JSON.stringify(statuspageOrigin)}, process.env.STATUSPAGE_STAND_IN), options);
`;

/** @returns a port that nothing uses now. */
async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** `stainlex status serve` as a user has it, in an empty folder, before a stand-in for Statuspage (F50, task 1808). */
export class ImportStage {
  private constructor(
    readonly statuspage: StatuspageStandIn,
    /** Where the admin is, without a slash at the end. */
    readonly address: string,
    /** Where commands run. */
    readonly place: IProcessPlace,
    private readonly server: TestProcess,
  ) {}

  /** @param account - what Statuspage holds; the recorded page unless said otherwise. */
  static async open(account: IStandInAccount = readRecordedAccount()): Promise<ImportStage> {
    const statuspage = await StatuspageStandIn.start(account);
    const folder = await mkdtemp(join(tmpdir(), 'stainlex-import-'));
    // Browsers keep a secure cookie without HTTPS for this name only.
    const address = `http://localhost:${String(await findFreePort())}`;
    await writeFile(
      join(folder, 'status.yml'),
      `publicUrl: https://status.example.com\nadminUrl: ${address}\npublishTo: ./page\n`,
    );
    const preloadPath = join(folder, 'preload.mjs');
    await writeFile(preloadPath, preload);
    const place = {
      folder,
      environment: {
        NODE_OPTIONS: `--import ${pathToFileURL(preloadPath).href}`,
        STATUSPAGE_STAND_IN: statuspage.localOrigin,
      },
    };
    const flags = ['--admin-port', new URL(address).port, '--state', 'status.sqlite'];
    const server = TestProcess.startStatus(['serve', ...flags, '--format', 'json'], place);
    await server.readDocument();
    return new ImportStage(statuspage, address, place, server);
  }

  /** What the server has written by now. */
  get log(): string {
    return this.server.stdout + this.server.stderr;
  }

  /** Runs a `status` command beside the server. @returns what it printed. */
  async run(
    args: readonly string[],
    environment: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    const place = { ...this.place, environment: { ...this.place.environment, ...environment } };
    const command = TestProcess.startStatus([...args, '--state', 'status.sqlite'], place);
    const { exitCode, stderr, stdout } = await command.ended;
    if (exitCode !== 0) throw new Error(`It ended with ${String(exitCode)}: ${stdout}${stderr}`);
    return stdout;
  }

  /** Signs an owner in with a link of the host. */
  async signIn(browser: HeadlessBrowser): Promise<void> {
    const printed = await this.run(['sign-in-link', '--email', 'ada@example.com']);
    await browser.goTo(printed.trim().split('\n').at(-1) ?? '');
    await browser.evaluate("document.querySelector('.door button').click()");
    await browser.waitFor("location.pathname === '/set-up' && document.readyState === 'complete'");
  }

  /** Types the key and presses the button, as a person does. */
  async giveKey(browser: HeadlessBrowser): Promise<void> {
    await browser.evaluate(`(() => {
      document.querySelector('[name="apiKey"]').value = ${JSON.stringify(standInKey)};
      document.querySelector('.form-send button').click();
    })()`);
  }

  /** Stops everything, and deletes what it made. */
  async close(): Promise<void> {
    await this.server.kill();
    await this.statuspage.close();
    await rm(this.place.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
