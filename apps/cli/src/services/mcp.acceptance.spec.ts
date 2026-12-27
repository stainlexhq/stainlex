import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IStainlexCore } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  runEgressControl,
  startEgressSentinel,
} from '../../../../test/support/egress-sentinel.mts';
import type { IEgressSentinel } from '../../../../test/support/interfaces/i-egress-sentinel.js';
import { convertToStainlessLayout } from '../../../../test/support/stainless-layout-of-acme.mts';
import { hashTree } from '../../../../test/support/tree-manifest.mts';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IMigrateJsonReport } from '../interfaces/i-migrate-json-report.js';
import { resultSchema } from '../schemas/result.schema.js';
import {
  gitRemoteHost,
  goProxyHost,
  installGitPrograms,
  prepareEveryTargetWorkspace,
  preparePartialClone,
  readGit,
  routeToolsThroughSentinel,
  runGitEgressControl,
  runGitProgramControl,
  runGoEgressControl,
  runShellCommands,
} from './mcp-acceptance.spec-support.js';
import {
  addMonitorFiles,
  readExitCode,
  readTexts,
  startAcceptanceSession,
} from './mcp-session.spec-support.js';
import { prepareMcpWorkspace, runGit, withEmptyCache } from './mcp-workspace.spec-support.js';

/** Real toolchains, on a machine other lanes load. */
const runTimeoutMs = 900_000;

const runscopeTests = fileURLToPath(
  new URL('../../../../test/fixtures/runscope/checkout-bucket/tests.json', import.meta.url),
);

/** The tools whose document `schema --result` does not describe (follow-ups, on the M11 names page). */
const toolsWithoutResultSchema = [
  'schema',
  'spec',
  'monitor_init',
  'monitor_import_runscope',
  'monitor_generate',
  'monitor_bundle',
  'monitor_setup',
  'monitor_explain',
  'monitor_schema',
  'monitor_dashboard',
  'postman_setup',
];

/** What a tool that starts a project needs to find there. */
const filesOfNewProjects: Readonly<Record<string, readonly string[]>> = {
  init: ['openapi.yml'],
  workspace_init: ['openapi.yml', 'stainlex.yml'],
};

/** A secret planted where a tool could pick it up; no result may hold it. */
const plantedSecret = 's3cret-planted-7731';

/** A text as one JSON value, or `undefined` when it is not one. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Answers for the calls that would leave the machine from this process, where no proxy stands between. */
function stubNetworkCalls(core: IStainlexCore): IStainlexCore {
  return {
    ...core,
    monitor: {
      ...core.monitor,
      setUpDeno: () =>
        Promise.resolve({
          fetchedUrls: [],
          denoPath: '/cache/deno',
          denoDirectory: '/cache/deno-dir',
          isAlreadySetUp: true,
          diagnostics: [],
        }),
    },
    postman: {
      setUpConverter: () =>
        Promise.resolve({
          converterDirectory: '/cache/postman-converter',
          registryUrl: 'https://registry.npmjs.org/',
          isAlreadySetUp: true,
        }),
      generate: () =>
        Promise.resolve({
          files: ['postman/acme.postman_collection.json'],
          requestCount: 2,
          folderCount: 1,
          endpointsNotInSdk: 0,
          diagnostics: [],
          isFailing: false,
        }),
      push: () =>
        Promise.resolve({
          collectionUid: '12-abc',
          added: [],
          changed: [],
          removed: [],
          kept: [],
          unchangedCount: 2,
          isChanged: false,
          isCollectionChanged: false,
          created: null,
          workspaceId: null,
          diagnostics: [],
        }),
    },
  };
}

describe('stainlex mcp, F47 acceptance', { timeout: runTimeoutMs }, () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-mcp-acceptance-'));

  afterAll(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** A new empty directory of this file's own. */
  function createDirectory(name: string): string {
    return mkdtempSync(join(root, `${name}-`));
  }

  /** The acme workspace, whose `origin` is a forge address, with what the monitor tools read. */
  function prepareWorkspace(): string {
    const { directory } = prepareMcpWorkspace(createDirectory('acme'));
    runGit(directory, ['remote', 'set-url', 'origin', 'https://github.com/acme/sdk.git']);
    addMonitorFiles(directory, runscopeTests);
    return directory;
  }

  /** The acme workspace as Stainless lays it out, committed, which `init` and `migrate` import. */
  function prepareStainlessWorkspace(): string {
    const { directory } = prepareMcpWorkspace(createDirectory('stainless'));
    convertToStainlessLayout(directory);
    runGit(directory, ['add', '-A']);
    runGit(directory, ['commit', '-m', 'chore: use the Stainless layout']);
    return directory;
  }

  /** A directory with some of the workspace's files and nothing else. */
  function prepareNewProject(workspace: string, files: readonly string[]): string {
    const directory = createDirectory('new');
    for (const file of files) {
      copyFileSync(join(workspace, file), join(directory, file));
    }
    return directory;
  }

  it('f47-acceptance-2: lint reports an unknown key at its place', async () => {
    const directory = prepareWorkspace();
    const configPath = join(directory, 'stainlex.yml');
    appendFileSync(configPath, 'client_setings: {}\n');
    const line = readFileSync(configPath, 'utf8').trimEnd().split('\n').length;
    const session = await startAcceptanceSession(directory);
    const result = await session.call('lint');
    const strict = await session.call('lint', { failOn: 'warning' });

    expect(result.structuredContent).toMatchObject({
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'Config/UndocumentedKey',
          severity: 'warning',
          location: expect.objectContaining({
            config: expect.objectContaining({ file: 'stainlex.yml', line }) as unknown,
          }) as unknown,
        }),
      ]) as unknown,
    });
    expect([readExitCode(result), result.isError]).toEqual([ExitCode.success, false]);
    expect([readExitCode(strict), strict.isError]).toEqual([ExitCode.failed, true]);
    expect(await session.close()).toBe(ExitCode.success);
  });

  it('f47-acceptance-3: build is hidden at read, writes only its output paths at write, and never integrates', async () => {
    const directory = prepareWorkspace();
    const reader = await startAcceptanceSession(directory);
    const { tools } = await reader.client.listTools();
    expect(tools.map(({ name }) => name)).not.toContain('build');
    await expect(reader.call('build')).rejects.toMatchObject({ code: -32602 });
    await reader.close();

    const treeBefore = hashTree(directory);
    const writer = await startAcceptanceSession(directory, ['--allow', 'write']);
    const refused = await writer.call('build', { integrate: true });
    expect(readTexts(refused)[0]).toContain('(mcpToolInputInvalid)');
    expect(hashTree(directory)).toBe(treeBefore);

    const built = await writer.call('build');
    expect(built.structuredContent).toMatchObject({ isFailing: false, failedTargets: [] });
    const outputPath = join(directory, 'out');
    expect(readFileSync(join(outputPath, 'typescript', 'package.json'), 'utf8')).toContain(
      '"acme"',
    );
    rmSync(outputPath, { recursive: true });
    expect(hashTree(directory)).toBe(treeBefore);

    mkdirSync(join(outputPath, 'typescript', '.git'), { recursive: true });
    const notOwned = await writer.call('build');
    expect(notOwned.isError).toBe(true);
    expect(readTexts(notOwned).join('\n')).toContain('outputPathNotOwned');
    await writer.close();
  });

  it('f47-acceptance-4: migrate at read writes nothing and offers no write', async () => {
    const directory = prepareWorkspace();
    const treeBefore = hashTree(directory);
    const session = await startAcceptanceSession(directory);
    const { tools } = await session.client.listTools();
    const properties = tools.find(({ name }) => name === 'migrate')?.inputSchema.properties;
    const result = await session.call('migrate');

    expect(result.isError).toBe(false);
    expect(hashTree(directory)).toBe(treeBefore);
    expect(Object.keys(properties ?? {})).toContain('checkExport');
    expect(properties).not.toHaveProperty('write');
    expect(properties).not.toHaveProperty('out');
    await session.close();
  });

  it('init moves files at write only when git can restore them, and its undo restores them', async () => {
    const directory = prepareStainlessWorkspace();
    const session = await startAcceptanceSession(directory, ['--allow', 'write']);
    const tool = (await session.client.listTools()).tools.find(({ name }) => name === 'init');
    expect(tool?.description).toContain('An import moves and removes files');
    expect(tool?.description).toContain('prints the commands that undo it');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });

    const configPath = join(directory, 'stainless.yml');
    const committed = readFileSync(configPath, 'utf8');
    appendFileSync(configPath, '# not committed\n');
    const treeBefore = hashTree(directory);
    for (const call of [
      { name: 'init', input: {} },
      { name: 'migrate', input: { write: true } },
    ]) {
      const refused = await session.call(call.name, call.input);

      expect(readExitCode(refused), call.name).toBe(ExitCode.usage);
      expect(hashTree(directory), call.name).toBe(treeBefore);
      expect(readTexts(await session.call(call.name, { allowDirty: true }))[0]).toContain(
        `${call.name} has no input named allowDirty`,
      );
    }

    writeFileSync(configPath, committed);
    const statusBefore = readGit(directory, ['status', '--porcelain']);
    const imported = await session.call('init');
    expect(existsSync(configPath)).toBe(false);
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(true);
    const { undo } =
      (imported.structuredContent as Pick<IMigrateJsonReport, 'import'>).import ?? {};
    runShellCommands(undo?.directory ?? '', undo?.commands ?? []);

    expect(readFileSync(configPath, 'utf8')).toBe(committed);
    expect(readGit(directory, ['status', '--porcelain'])).toBe(statusBefore);
    await session.close();
  });

  it('returns identical bytes for two runs of every read tool', async () => {
    const session = await startAcceptanceSession(prepareWorkspace(), ['--toolsets', 'all']);
    for (const { name } of (await session.client.listTools()).tools) {
      const first = readTexts(await session.call(name));

      expect(readTexts(await session.call(name)), name).toEqual(first);
    }
    await session.close();
  });

  it('builds twice in one session', async () => {
    const directory = prepareWorkspace();
    const session = await startAcceptanceSession(directory, ['--allow', 'write']);
    const first = await session.call('build');
    const tree = hashTree(join(directory, 'out'));
    const second = await session.call('build');

    expect(second).toEqual(first);
    expect(first.isError).toBe(false);
    expect(hashTree(join(directory, 'out'))).toBe(tree);
    await session.close();
  });

  it('explain answers a code and a key', async () => {
    const session = await startAcceptanceSession(prepareWorkspace());
    const code = await session.call('explain', { subject: 'Config/UndocumentedKey' });
    const key = await session.call('explain', { subject: 'targets.node' });

    expect(code.structuredContent).toMatchObject({ kind: 'diagnosticCode', configKey: null });
    expect(key.structuredContent).toMatchObject({ kind: 'configKey', diagnostic: null });
    await session.close();
  });

  describe('with the network recorded and refused', () => {
    let sentinel: IEgressSentinel;
    withEmptyCache();

    beforeEach(async () => {
      sentinel = await startEgressSentinel();
      routeToolsThroughSentinel(sentinel, join(createDirectory('modules'), 'cache'));
    });

    afterEach(async () => {
      vi.unstubAllEnvs();
      await sentinel.stop();
    });

    it('prints one JSON value for every servable command', async () => {
      const directory = prepareWorkspace();
      const flags = ['--allow', 'remote', '--toolsets', 'all'];
      const session = await startAcceptanceSession(directory, flags, stubNetworkCalls);
      const validate = new Ajv({ strict: false }).compile(resultSchema);
      const notJson: string[] = [];
      const withoutSchema: string[] = [];
      for (const { name } of (await session.client.listTools()).tools) {
        // `cli-program.adopt.spec.ts` validates adopt's document: it needs a Stainless-generated repository.
        if (name === 'adopt') {
          continue;
        }
        // A tool that only writes files that are not there yet runs beside what it reads.
        const newProjectFiles = filesOfNewProjects[name];
        const caller =
          newProjectFiles === undefined
            ? session
            : await startAcceptanceSession(prepareNewProject(directory, newProjectFiles), flags);
        const [document = ''] = readTexts(await caller.call(name));

        const value = parseJson(document);
        if (value === undefined) {
          notJson.push(`${name}: ${document.slice(0, 300)}`);
        } else if (!validate(value)) {
          withoutSchema.push(name);
        }
      }
      expect(notJson).toEqual([]);
      expect(withoutSchema.sort()).toEqual([...toolsWithoutResultSchema].sort());
      await session.close();
    });

    it('puts no planted secret in any result', async () => {
      const directory = prepareWorkspace();
      for (const name of [
        'ACME_API_KEY',
        'API_BASE_URL',
        'AWS_SECRET_ACCESS_KEY',
        'GITHUB_TOKEN',
        'NPM_TOKEN',
        'POSTMAN_API_KEY',
        'RUNSCOPE_ACCESS_TOKEN',
      ]) {
        vi.stubEnv(name, plantedSecret);
      }
      appendFileSync(join(directory, 'stainlex.yml'), `api_token: ${plantedSecret}\n`);
      const origin = `https://bot:${plantedSecret}@github.com/acme`;
      const flags = ['--allow', 'remote', '--toolsets', 'all'];
      const session = await startAcceptanceSession(directory, flags, stubNetworkCalls);
      for (const url of [`${origin}/sdk.git`, origin]) {
        runGit(directory, ['remote', 'set-url', 'origin', url]);
        for (const { name } of (await session.client.listTools()).tools) {
          const result = await session.call(name);

          expect(readTexts(result).join('\n'), `${name}, origin ${url}`).not.toContain(
            plantedSecret,
          );
          expect(JSON.stringify(result), name).not.toContain(plantedSecret);
        }
      }
      await session.close();
    });

    describe('f47-acceptance-5: the recorder sees what each kind of process asks for', () => {
      it('records the positive-control request', async () => {
        const attempts = await runEgressControl(sentinel);

        expect(attempts.map((attempt) => attempt.source)).toEqual(
          expect.arrayContaining(['proxy', 'process']),
        );
      });

      it('records the blob git fetches for a partial clone', async () => {
        const source = prepareEveryTargetWorkspace(createDirectory('source'));
        const clone = join(createDirectory('clone'), 'workspace');
        const blob = preparePartialClone(source, clone, sentinel);
        expect(sentinel.attempts).toEqual([]);

        await runGitEgressControl(clone, blob);

        expect(sentinel.attempts.map(({ target }) => target)).toContainEqual(
          expect.stringContaining(gitRemoteHost),
        );
      });

      it('records the module Go downloads', async () => {
        await runGoEgressControl(join(createDirectory('go'), 'control'));

        expect(sentinel.attempts).toContainEqual({ source: 'proxy', target: `${goProxyHost}:443` });
      });

      it('records the programs git starts for a filter, a hook and a file-system monitor', async () => {
        const directory = prepareWorkspace();
        const programs = installGitPrograms(directory);
        expect(programs.read()).toEqual([]);

        await runGitProgramControl(directory);

        expect(programs.read()).toEqual(['clean', 'fsmonitor', 'hook', 'smudge']);
      });
    });

    it.each(['read', 'write'])(
      'f47-acceptance-5: no tool reaches the network at --allow %s, with every cache empty',
      async (access) => {
        const directory = prepareEveryTargetWorkspace(createDirectory('targets'));
        addMonitorFiles(directory, runscopeTests);
        const flags = ['--allow', access, '--toolsets', 'all'];
        const session = await startAcceptanceSession(directory, flags);
        for (const { name } of (await session.client.listTools()).tools) {
          const result = await session.call(name);

          expect(sentinel.attempts, name).toEqual([]);
          expect(readExitCode(result), `${name}: ${readTexts(result).join(' ')}`).not.toBe(
            ExitCode.internal,
          );
        }
        await session.close();
      },
    );

    it('f47-acceptance-5: diff and release_status fetch nothing in a partial clone', async () => {
      const source = prepareEveryTargetWorkspace(createDirectory('source'));
      const clone = join(createDirectory('clone'), 'workspace');
      preparePartialClone(source, clone, sentinel);
      const session = await startAcceptanceSession(clone);
      for (const name of ['diff', 'release_status']) {
        const result = await session.call(name);

        expect(sentinel.attempts, name).toEqual([]);
        expect(readExitCode(result), name).not.toBe(ExitCode.internal);
      }
      await session.close();
    });

    it("f47-acceptance-5: no tool starts a program from the repository's own git configuration", async () => {
      const directory = prepareWorkspace();
      const programs = installGitPrograms(directory);
      const session = await startAcceptanceSession(directory, [
        '--allow',
        'write',
        '--toolsets',
        'all',
      ]);
      const started: string[] = [];
      for (const { name } of (await session.client.listTools()).tools) {
        programs.clear();
        await session.call(name);
        started.push(...programs.read().map((program) => `${name}: ${program}`));
      }
      // An import compares files with git, which reads them through their content filter, as Git LFS needs. No hook and no
      // file-system monitor starts, for an import either.
      const importFilters = ['init: clean', 'init: smudge'];
      expect(started.filter((program) => !importFilters.includes(program))).toEqual([]);
      expect(sentinel.attempts).toEqual([]);
      await session.close();
    });
  });
});
