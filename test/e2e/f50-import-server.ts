import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { type IProcessPlace, TestProcess } from './f50-cli-process.ts';
import type { HeadlessBrowser } from './headless-browser.ts';

/** What the server of a test is started with. */
export interface IImportServerOptions {
  /** A module that runs before the command line in each of its processes, and leads its calls to this machine. */
  readonly preload: string;
  /** The variables that the module reads, and those of `status.yml`. */
  readonly environment: Readonly<Record<string, string>>;
  /** More lines of `status.yml`. */
  readonly settings?: string;
  /** More flags of `serve`. */
  readonly flags?: readonly string[];
  /** More files of its folder, each text by its name. */
  readonly files?: Readonly<Record<string, string>>;
}

/** A server that runs, and where. */
export interface IServedImport {
  /** Where the admin is, without a slash at the end. */
  readonly address: string;
  /** Where commands run. */
  readonly place: IProcessPlace;
  readonly server: TestProcess;
}

/** @returns a port that nothing uses now. */
export async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Starts `stainlex status serve` as a user has it, in an empty folder. */
export async function serveForImport(options: IImportServerOptions): Promise<IServedImport> {
  const { environment, files = {}, flags = [], preload, settings = '' } = options;
  const folder = await mkdtemp(join(tmpdir(), 'stainlex-import-'));
  // Browsers keep a secure cookie without HTTPS for this name only.
  const address = `http://localhost:${String(await findFreePort())}`;
  await writeFile(
    join(folder, 'status.yml'),
    `publicUrl: https://status.example.com\nadminUrl: ${address}\npublishTo: ./page\n${settings}`,
  );
  const preloadPath = join(folder, 'preload.mjs');
  for (const [name, text] of Object.entries({ ...files, 'preload.mjs': preload })) {
    await writeFile(join(folder, name), text);
  }
  const place = {
    folder,
    environment: {
      NODE_OPTIONS: `--import ${pathToFileURL(preloadPath).href}`,
      ...environment,
    },
  };
  const usualFlags = ['--admin-port', new URL(address).port, '--state', 'status.sqlite'];
  const server = TestProcess.startStatus(
    ['serve', ...usualFlags, ...flags, '--format', 'json'],
    place,
  );
  await server.readDocument();
  return { address, place, server };
}

/** What a person does at a server into which a page is imported, whichever service it comes from. */
export class ImportServer {
  /** @param served - the server. */
  constructor(private readonly served: IServedImport) {}

  /** Where the admin is, without a slash at the end. */
  get address(): string {
    return this.served.address;
  }

  /** Where commands run. */
  get place(): IProcessPlace {
    return this.served.place;
  }

  /** What the server has written by now. */
  get log(): string {
    return this.served.server.stdout + this.served.server.stderr;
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

  /** Types a key and presses the button, as a person does. */
  async sendKey(browser: HeadlessBrowser, apiKey: string): Promise<void> {
    await browser.evaluate(`(() => {
      document.querySelector('[name="apiKey"]').value = ${JSON.stringify(apiKey)};
      document.querySelector('.form-send button').click();
    })()`);
  }

  /** Stops the server, and deletes what it made. */
  async close(): Promise<void> {
    await this.served.server.kill();
    await rm(this.place.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
