import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import type {
  OAuthClientInformationMixed,
  OAuthClientProvider,
  OAuthTokens,
} from '@modelcontextprotocol/client';

import { offlineInstallEnvironment, repositoryRoot, runTool } from './e2e-support.js';
import type {
  ILocalRuntimeModule,
  ILocalWorker,
  IWorkerModule,
  IWranglerConfig,
} from './interfaces/i-mcp-worker.js';

/**
 * What the suite of the generated Cloudflare Worker shares (F31, M9 task 759): the Worker is installed, checked and
 * bundled with its own commands, then run in Cloudflare's local runtime. Nothing is deployed and no account is used.
 */

/** The address the Worker has in the suite. */
export const workerOrigin = 'https://mcp.acme.example';

/** Where the client of the suite is sent back to. */
export const clientRedirectUrl = 'https://assistant.example/callback';

/**
 * Installs the Worker's packages offline from the seeded store, checks its types, and bundles it as a deploy would.
 *
 * @param workerDirectory - `cloudflare-worker`, in a server that is installed and compiled.
 * @throws Error with the output of the step that failed.
 */
export async function buildWorker(workerDirectory: string): Promise<void> {
  const lockfile = join(repositoryRoot, 'tools/seeds/mcp-worker-pnpm-lock.yaml');
  copyFileSync(lockfile, join(workerDirectory, 'pnpm-lock.yaml'));
  const install = 'install --ignore-workspace --frozen-lockfile --offline --ignore-scripts'.split(
    ' ',
  );
  const isWindows = process.platform === 'win32';
  const sdkDirectory = join(workerDirectory, '../../..');
  const settingsPath = join(workerDirectory, '.no-settings');
  mkdirSync(settingsPath);
  const wranglerEnvironment = {
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    // Where wrangler keeps a login: an empty folder, so that it can use none of this machine.
    XDG_CONFIG_HOME: settingsPath,
    WRANGLER_LOG_PATH: join(settingsPath, 'logs'),
  };
  const steps = [
    {
      command: isWindows ? 'cmd.exe' : 'pnpm',
      args: isWindows ? ['/d', '/s', '/c', 'pnpm', ...install] : install,
      environment: offlineInstallEnvironment,
    },
    // The rest of the SDK's `scripts/build`: `installMcpServer` compiles its CommonJS alone, and a bundle takes the other.
    {
      command: process.execPath,
      args: [
        join(workerDirectory, 'node_modules/typescript/bin/tsc'),
        '-p',
        'tsconfig.build.json',
        '--module',
        'esnext',
        '--outDir',
        'dist-esm',
      ],
      directory: sdkDirectory,
    },
    {
      command: process.execPath,
      args: ['scripts/utils/postprocess-files.cjs', 'dist-esm', 'dist'],
      directory: sdkDirectory,
    },
    { command: process.execPath, args: ['node_modules/typescript/bin/tsc'] },
    {
      command: process.execPath,
      args: ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run', '--outdir=bundle'],
      environment: wranglerEnvironment,
    },
  ];
  for (const { command, args, directory = workerDirectory, environment = {} } of steps) {
    const { exitCode, output } = await runTool(command, args, directory, environment);
    if (exitCode !== 0) {
      throw new Error(`${args.join(' ')} exited ${String(exitCode)}:\n${output}`);
    }
  }
}

/** Reads the modules of the bundle: its script, and the texts beside it. */
export function readBundle(workerDirectory: string): readonly IWorkerModule[] {
  const directory = join(workerDirectory, 'bundle');
  return readdirSync(directory)
    .filter((path) => /\.(?:js|md)$/u.test(path) && path !== 'README.md')
    .sort((one, other) => Number(other === 'index.js') - Number(one === 'index.js'))
    .map((path) => ({
      type: path.endsWith('.js') ? 'ESModule' : 'Text',
      path,
      contents: readFileSync(join(directory, path), 'utf8'),
    }));
}

/**
 * Starts the bundled Worker in Cloudflare's local runtime.
 *
 * @param workerDirectory - the Worker, once `buildWorker` has built it.
 * @param bindings - its variables and secrets.
 * @param answer - answers every request that the Worker sends out.
 * @returns the running Worker.
 */
export function startWorker(
  workerDirectory: string,
  bindings: Readonly<Record<string, string>>,
  answer: (request: Request) => Promise<Response>,
): ILocalWorker {
  const wranglerPath = join(workerDirectory, 'node_modules/wrangler/package.json');
  const { Miniflare, convertV4MiniflareOptions } = createRequire(
    createRequire(wranglerPath).resolve('wrangler'),
  )('miniflare') as ILocalRuntimeModule;
  const settings = JSON.parse(
    readFileSync(join(workerDirectory, 'wrangler.jsonc'), 'utf8'),
  ) as IWranglerConfig;
  const options = convertV4MiniflareOptions({
    modules: readBundle(workerDirectory),
    compatibilityDate: settings.compatibility_date,
    compatibilityFlags: settings.compatibility_flags,
    kvNamespaces: settings.kv_namespaces.map(({ binding }) => binding),
    bindings,
    outboundService: answer,
  });
  return new Miniflare(options);
}

/** The user's side of a sign-in: an MCP client that keeps what it gets, and a browser with cookies. */
export class WorkerUser implements OAuthClientProvider {
  readonly redirectUrl = clientRedirectUrl;
  readonly clientMetadata = {
    client_name: 'Assistant <b>of</b> Eve',
    redirect_uris: [clientRedirectUrl],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  };
  /** The page the client opened last. */
  signInUrl: URL | undefined;
  /** How often the client opened it. */
  signInCount = 0;
  private client: OAuthClientInformationMixed | undefined;
  private savedTokens: OAuthTokens | undefined;
  private verifier = '';
  private readonly cookies = new Map<string, string>();

  /** @param worker - the Worker, which every request of the user goes to. */
  constructor(private readonly worker: ILocalWorker) {}

  /** The client's `fetch`, which reaches the Worker and nothing else. The client knows only Node's own `Response`. */
  readonly fetch = async (url: string | URL, init?: RequestInit): Promise<Response> => {
    const answer = await this.worker.dispatchFetch(String(url), init);
    const { status, headers } = answer;
    const body = await answer.text();
    return new Response(body === '' ? null : body, { status, headers: [...headers] });
  };

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.client;
  }

  saveClientInformation(client: OAuthClientInformationMixed): void {
    this.client = client;
  }

  tokens(): OAuthTokens | undefined {
    return this.savedTokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.savedTokens = tokens;
  }

  redirectToAuthorization(url: URL): void {
    this.signInUrl = url;
    this.signInCount += 1;
  }

  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  invalidateCredentials(): void {
    this.savedTokens = undefined;
  }

  /** Opens an address in the browser, and does not follow a redirect. */
  async open(url: string | URL, form?: Readonly<Record<string, string>>): Promise<Response> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const answer = await this.worker.dispatchFetch(String(url), {
      redirect: 'manual',
      headers: { cookie },
      ...(form === undefined ? {} : { method: 'POST', body: new URLSearchParams(form) }),
    });
    for (const line of answer.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/u.exec(line) ?? [];
      this.cookies.set(name, value);
    }
    return answer;
  }

  /** Opens the sign-in page the client asked for. */
  async openSignIn(): Promise<{ page: string; handle: string; answer: Response }> {
    const answer = await this.open(this.signInUrl ?? '');
    const page = await answer.text();
    return { page, answer, handle: /name="handle" value="([^"]+)"/u.exec(page)?.[1] ?? '' };
  }

  /** Allows the client, with the fields filled in, and gives where the browser is sent. */
  async allow(fields: Readonly<Record<string, string>>): Promise<URL> {
    const { handle } = await this.openSignIn();
    const answer = await this.open(this.signInUrl ?? '', { handle, decision: 'allow', ...fields });
    const location = answer.headers.get('location');
    if (location === null) {
      throw new Error(`no redirect, but ${String(answer.status)}: ${await answer.text()}`);
    }
    return new URL(location);
  }
}
