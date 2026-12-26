import { execFile } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { IResourceModel, ISdkModel } from '@stainlex/sdk-model';

import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import { buildAcmeTargetInputs } from '../../packages/core/src/services/acme-model.spec-support.js';
import type {
  IDocsMethod,
  IDocsResource,
  IDocsSdkJson,
} from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { planDocsSiteSeed } from '../../tools/seed-docs-site-cache.mjs';
import { buildEnvironment, repositoryRoot } from './docs-site-e2e-support.ts';
import { parseCliReport } from './e2e-support.js';

/** The docs fixtures of task 1562: a real spec each, with its three SDKs, the docs site and the published spec. */
export const docsFixtureNames = ['petstore-v3', 'spotify', 'honcho'];

/** The SDK languages of every docs fixture. */
export const sdkLanguages = ['typescript', 'python', 'go'];

/** The built CLI, and the preload that lets it build the targets that are previews until task 1568. */
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
const previewTargetsPreload = pathToFileURL(
  join(repositoryRoot, 'test/support/preview-targets-shipped.mts'),
).href;

/** A `build` of a real API with its checks: installs, compilers and the site. */
const cliTimeoutMs = 1_200_000;

/** Room for a report with every finding of a real API, and for a failed site build's output. */
const outputLimitBytes = 64 * 1024 * 1024;

/** One project in a scratch folder, as a user has it. */
export interface IDocsProject {
  /** The scratch folder, which holds everything the project's builds write; delete it at the end. */
  readonly root: string;
  /** The project: `stainlex.yml` and `.stainlex/workspace.json`. */
  readonly directory: string;
  /** Where the docs site is written. */
  readonly sitePath: string;
}

/** How one `stainlex build` ended. */
export interface IDocsCliRun {
  /** The exit code. */
  readonly exitCode: number;
  /** What `--format json` printed. */
  readonly report: IJsonReport;
}

/** One page of the API reference the SDK model asks for. */
export interface IExpectedPage {
  /** The language it documents, or `http`. */
  readonly language: string;
  /** Its path below the API reference: empty for the HTTP overview. */
  readonly path: string;
  /** The method's name; absent for an overview and a resource. */
  readonly methodName?: string;
}

/** A proxy that refuses every request and remembers it. */
export interface IDenyAllProxy {
  /** The addresses asked for, in order. */
  readonly requests: readonly string[];
  /** The variables that send a child's requests to it. */
  readonly environment: Readonly<Record<string, string>>;
  /** Stops it. */
  close(): Promise<void>;
}

/**
 * Copies a docs fixture and its spec into a scratch folder outside the checkout, in the checkout's layout, so
 * the workspace file finds the spec. Outside it, the site is no member of the checkout's own pnpm workspace.
 *
 * @param name - one of `docsFixtureNames`.
 * @returns the project.
 */
export function stageDocsProject(name: string): IDocsProject {
  const root = mkdtempSync(join(tmpdir(), `stainlex-docs-proof-${name}-`));
  const directory = join(root, 'docs', name);
  for (const path of [`docs/${name}`, `openapi/${name}`]) {
    cpSync(join(repositoryRoot, 'test/fixtures', path), join(root, path), { recursive: true });
  }
  return { root, directory, sitePath: join(directory, 'out/docs') };
}

/**
 * Deletes a project's scratch folder. Windows can hold a file of a compiler or a server that has just ended.
 *
 * @param project - the project; `undefined` when it was never staged.
 */
export function removeDocsProject(project: IDocsProject | undefined): void {
  if (project !== undefined) {
    rmSync(project.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

/**
 * Commits the seed's lockfile to the site, as a user has theirs after the first install: `build` then installs
 * exactly those packages, from the seeded store.
 *
 * @param sitePath - the site.
 */
export function addSeedLockfile(sitePath: string): void {
  mkdirSync(sitePath, { recursive: true });
  copyFileSync(
    planDocsSiteSeed(repositoryRoot, sitePath).lockfile,
    join(sitePath, 'pnpm-lock.yaml'),
  );
}

/**
 * Lists the Node arguments that run the built CLI with the docs and OpenAPI targets switched on.
 *
 * @param args - the command line after `stainlex`.
 */
export function toCliArguments(args: readonly string[]): string[] {
  return ['--import', previewTargetsPreload, cliPath, ...args];
}

/**
 * The environment a user's `stainlex` runs in: nothing Vitest set, the seeded Python and Go checks, and a cache
 * of the project's own.
 *
 * @param project - the project.
 */
export function toCliEnvironment(project: IDocsProject): NodeJS.ProcessEnv {
  return {
    ...buildEnvironment,
    ...resolveSeededCheckEnvironment(repositoryRoot),
    STAINLEX_CACHE_DIR: join(project.root, 'cache'),
  };
}

/**
 * Runs the built CLI in a project, as a user does, with `--format json`.
 *
 * @param project - the project.
 * @param args - the command line after `stainlex`.
 * @param environment - variables to set on top.
 * @returns the exit code and the report.
 * @throws {Error} with what it printed, when that is no report.
 */
export async function runDocsCli(
  project: IDocsProject,
  args: readonly string[],
  environment: Readonly<Record<string, string>> = {},
): Promise<IDocsCliRun> {
  const { exitCode, stdout, stderr } = await new Promise<{
    exitCode: number;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    execFile(
      process.execPath,
      toCliArguments([...args, '--format', 'json']),
      {
        cwd: project.directory,
        env: { ...toCliEnvironment(project), ...environment },
        timeout: cliTimeoutMs,
        maxBuffer: outputLimitBytes,
      },
      (error, stdout, stderr) => {
        resolve({
          exitCode: typeof error?.code === 'number' ? error.code : error === null ? 0 : -1,
          stdout,
          stderr,
        });
      },
    );
  });
  if (!stdout.startsWith('{')) {
    throw new Error(`stainlex ${args.join(' ')} printed no report:\n${stdout}\n${stderr}`);
  }
  return { exitCode, report: parseCliReport(stdout) };
}

/**
 * Starts a proxy that refuses everything, for a build that must make no request.
 *
 * @returns the proxy, listening on this machine.
 */
export async function startDenyAllProxy(): Promise<IDenyAllProxy> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? '');
    response.writeHead(403).end();
  });
  server.on('connect', (request, socket) => {
    requests.push(request.url ?? '');
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    requests,
    environment: {
      NODE_USE_ENV_PROXY: '1',
      HTTP_PROXY: url,
      HTTPS_PROXY: url,
      ALL_PROXY: url,
      NO_PROXY: '',
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

/**
 * Builds a docs fixture's SDK model through the real composition root: what the site must show, read without the
 * `sdk.json` the site is built from.
 *
 * @param project - the staged project.
 */
export async function buildDocsModel(project: IDocsProject): Promise<ISdkModel> {
  return (await buildAcmeTargetInputs(project.directory)).model;
}

/**
 * Lists the pages the API reference of a model must have, from the URL scheme of design D223: per language an
 * overview, one page per documented resource and method, and one for the shared models. The language comes first in
 * the path; HTTP has none. Every resource of the docs fixtures has a method, so none is without a page.
 *
 * @param model - the SDK model.
 * @param languages - the site's languages, `http` included.
 */
export function listExpectedPages(model: ISdkModel, languages: readonly string[]): IExpectedPage[] {
  const hasSharedModel = model.models.some(({ resourcePath }) => resourcePath[0] === '$shared');
  const pages = [
    ...model.resources.flatMap((resource) => listResourcePages(resource, 'resources')),
    ...(hasSharedModel ? [{ path: 'resources/$shared' }] : []),
  ];
  return languages.flatMap((language) =>
    [{ path: '' }, ...pages].map((page) => ({
      ...page,
      language,
      path: [...(language === 'http' ? [] : [language]), page.path]
        .filter((segment) => segment !== '')
        .join('/'),
    })),
  );
}

/** Lists a resource's own page, its methods' and its sub-resources', without the language. */
function listResourcePages(
  resource: IResourceModel,
  parentPath: string,
): Array<Omit<IExpectedPage, 'language'>> {
  const path = `${parentPath}/${resource.name}`;
  if (!resource.isDocumented) {
    return [];
  }
  return [
    { path },
    ...resource.methods
      .filter(({ isDocumented }) => isDocumented)
      .map(({ name }) => ({ path: `${path}/methods/${name}`, methodName: name })),
    ...resource.subresources.flatMap((child) => listResourcePages(child, `${path}/subresources`)),
  ];
}

/**
 * Reads the site's `sdk.json`.
 *
 * @param project - the built project.
 */
export function readSdkJson(project: IDocsProject): IDocsSdkJson {
  const path = join(project.sitePath, 'src/stainlex/sdk.json');
  if (!existsSync(path)) {
    throw new Error(`the build wrote no ${path}`);
  }
  return JSON.parse(readFileSync(path, 'utf8')) as IDocsSdkJson;
}

/**
 * Names a docs fixture's spec file.
 *
 * @param name - one of `docsFixtureNames`.
 */
export function resolveSpecFileName(name: string): string {
  return name === 'spotify' ? 'openapi.yml' : 'openapi.json';
}

/**
 * Reads a docs fixture's spec.
 *
 * @param name - one of `docsFixtureNames`.
 */
export function readSpecText(name: string): string {
  const path = join(repositoryRoot, 'test/fixtures/openapi', name, resolveSpecFileName(name));
  return readFileSync(path, 'utf8');
}

/**
 * The methods an SDK language has no sample for yet, per fixture. The proof specs compare them for equality, so a
 * method that gains its sample fails until its entry is deleted.
 */
export const methodsWithoutSample: Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
> = {
  // A file to upload has no sample value in TypeScript and Python.
  typescript: {
    'petstore-v3': ['pets.upload_image'],
    honcho: ['workspaces.sessions.messages.upload'],
  },
  python: {
    'petstore-v3': ['pets.upload_image'],
    honcho: ['workspaces.sessions.messages.upload'],
  },
};

/**
 * Lists the documented methods of `sdk.json`.
 *
 * @param sdk - the site's document.
 * @returns every method, those of the subresources included.
 */
export function listMethods(sdk: IDocsSdkJson): IDocsMethod[] {
  const visit = (resource: IDocsResource): IDocsMethod[] => [
    ...Object.values(resource.methods),
    ...Object.values(resource.subresources).flatMap(visit),
  ];
  return Object.values(sdk.resources).flatMap(visit);
}

/**
 * Names a method as `methodsWithoutSample` does.
 *
 * @param stainlessPath - its path in `sdk.json`, such as `(resource) pets > (method) upload_image`.
 * @returns the name, such as `pets.upload_image`.
 */
export function toMethodName(stainlessPath: string): string {
  return stainlessPath.replace('(resource) ', '').replace(' > (method) ', '.');
}
