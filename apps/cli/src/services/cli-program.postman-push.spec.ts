import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cliResultSchemaVersion, type IStainlexCore } from '@stainlex/core';
import {
  createDiagnosticsModule,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import type { IMonitorHttpRequest } from '@stainlex/monitor';
import {
  createPostmanModule,
  type IPostmanPushOutcome,
  type IPostmanPushRequest,
  PostmanCollectionNotFoundException,
} from '@stainlex/postman';
import { Ajv } from 'ajv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { postmanPushResultSchema } from '../schemas/postman-result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex postman push` command line: its exit code and what it printed. */
interface IPostmanPushCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/** A function standing in for `IPostmanModule.push`. */
type Push = (request: IPostmanPushRequest) => Promise<IPostmanPushOutcome>;

/** The key the specs put in the environment; it must never be printed. */
const sentinelApiKey = 'PMAK-cli-sentinel-7731';

/** A push to an existing collection that added one request and kept one. */
const updatedOutcome: IPostmanPushOutcome = {
  collectionUid: '12-abc',
  added: ['pets.create'],
  changed: ['pets.list'],
  removed: [],
  kept: ['legacy.ping'],
  unchangedCount: 3,
  isChanged: true,
  isCollectionChanged: false,
  created: null,
  workspaceId: null,
  diagnostics: [],
};

/** A push that created the collection. */
const createdOutcome: IPostmanPushOutcome = {
  ...updatedOutcome,
  collectionUid: '12-new-id',
  added: ['pets.list', 'pets.create'],
  changed: [],
  kept: [],
  unchangedCount: 0,
  created: { id: 'new-id', uid: '12-new-id' },
  workspaceId: 'ws-1',
};

/**
 * Runs `stainlex postman push` against a core whose every method but `postman.push` fails if called.
 *
 * @param args - the global flags and push's flags, after `postman push`.
 * @param push - the push.
 * @param startDirectory - where stainlex runs.
 */
async function runPush(
  args: readonly string[],
  push: Push,
  startDirectory = '/work',
): Promise<IPostmanPushCliRun> {
  const failUncalled = (): never => {
    throw new Error('unexpected');
  };
  const stainlexCore: IStainlexCore = {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: failUncalled,
    lint: failUncalled,
    transformSpec: failUncalled,
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    postman: { ...uncalledWorkspaceWatchAndConformanceMethods.postman, push },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', 'postman', 'push', ...args], startDirectory);
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

/** A push that records what it was asked. */
interface IRecordingPush {
  requests: IPostmanPushRequest[];
  push: Push;
}

/** Records each request and answers its outcome. */
function recordingPush(outcome: IPostmanPushOutcome): IRecordingPush {
  const requests: IPostmanPushRequest[] = [];
  return {
    requests,
    push: (request): Promise<IPostmanPushOutcome> => {
      requests.push(request);
      return Promise.resolve(outcome);
    },
  };
}

/**
 * The real Postman module over a requester that records and refuses every request, and parts that fail if push
 * touches them; so a spec sees push's own checks run before any request.
 *
 * @param sent - receives every request.
 */
function moduleOverRecordingRequester(sent: IMonitorHttpRequest[]): Push {
  const refuse = (): Promise<never> => Promise.reject(new Error('push used a part it must not'));
  const postman = createPostmanModule({
    httpRequester: {
      send: (request) => {
        sent.push(request);
        return refuse();
      },
    },
    timer: { wait: () => Promise.resolve() },
    modelNamingService: { toPascalCase: (name) => name, toCamelCase: (name) => name },
    diagnosticsModule: createDiagnosticsModule(),
    loadApiModel: { load: refuse },
    converter: { convert: refuse },
    fileSystem: {
      makeDirectory: refuse,
      createExclusiveDirectory: refuse,
      writeFile: refuse,
      makeExecutable: refuse,
      rename: refuse,
      remove: refuse,
      exists: refuse,
      listEntries: refuse,
      readFile: refuse,
      copyFile: refuse,
      createTemporaryDirectory: refuse,
      readEntryKind: refuse,
      resolveRealPath: refuse,
      createFile: refuse,
      removeEmptyDirectory: refuse,
    },
    processRunner: { run: refuse },
    toolchain: { resolve: () => 'unused' },
    converterSetupEnvironment: { converterDirectory: 'unused', npmRegistry: null },
  });
  return (request) => postman.push(request);
}

describe('stainlex postman push (F49, task 1412)', () => {
  let startDirectory: string;

  beforeEach(async () => {
    startDirectory = await mkdtemp(join(tmpdir(), 'stainlex-cli-push-'));
    vi.stubEnv('POSTMAN_COLLECTION_UID', '');
    vi.stubEnv('POSTMAN_API_KEY', sentinelApiKey);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(startDirectory, { recursive: true, force: true });
  });

  it('exits 2 with no collection UID and no --create', async () => {
    const { requests, push } = recordingPush(updatedOutcome);

    const { exitCode, stderr } = await runPush([], push);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('--collection <uid> or POSTMAN_COLLECTION_UID');
    expect(requests).toEqual([]);
  });

  it('treats an empty --collection as unset (fix round 1, m6)', async () => {
    const { requests, push } = recordingPush(updatedOutcome);

    const { exitCode, stderr } = await runPush(['--collection', ''], push);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('--collection <uid> or POSTMAN_COLLECTION_UID');
    expect(requests).toEqual([]);
  });

  it('exits 2 for --create without --workspace', async () => {
    const { requests, push } = recordingPush(createdOutcome);

    const { exitCode, stderr } = await runPush(['--create'], push);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('--create needs --workspace <id>');
    expect(requests).toEqual([]);
  });

  it('reads the UID from POSTMAN_COLLECTION_UID', async () => {
    vi.stubEnv('POSTMAN_COLLECTION_UID', '12-from-env');
    const { requests, push } = recordingPush(updatedOutcome);

    await runPush([], push);
    await runPush(['--collection', '12-from-flag'], push);
    await runPush(['--collection', ''], push);

    expect(requests.map((request) => request.collectionUid)).toEqual([
      '12-from-env',
      '12-from-flag',
      '12-from-env',
    ]);
    expect(requests[0]).toMatchObject({
      outputDirectory: 'postman/',
      workspaceId: null,
      apiUrl: 'https://api.postman.com',
      apiKeyVariable: 'POSTMAN_API_KEY',
      apiKey: sentinelApiKey,
      isPruning: false,
      isDryRun: false,
    });
  });

  it('reads the key from --api-key-env and never prints it', async () => {
    vi.stubEnv('ACME_POSTMAN_KEY', 'PMAK-other-sentinel');
    const { requests, push } = recordingPush(updatedOutcome);

    const { stdout, stderr } = await runPush(
      ['--collection', '12-abc', '--api-key-env', 'ACME_POSTMAN_KEY', '--prune', '--dry-run'],
      push,
    );

    expect(requests[0]).toMatchObject({
      apiKeyVariable: 'ACME_POSTMAN_KEY',
      apiKey: 'PMAK-other-sentinel',
      isPruning: true,
      isDryRun: true,
    });
    expect(`${stdout}${stderr}`).not.toContain('PMAK-');
    expect(stdout).toContain(
      'Would push to 12-abc: 1 added, 1 changed, 0 removed, 1 kept, 3 unchanged.',
    );
  });

  it('exits 2 with no key, before any request', async () => {
    vi.stubEnv('POSTMAN_API_KEY', '');
    const sent: IMonitorHttpRequest[] = [];

    const { exitCode, stderr } = await runPush(
      ['--collection', '12-abc'],
      moduleOverRecordingRequester(sent),
      startDirectory,
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('POSTMAN_API_KEY');
    expect(sent).toEqual([]);
  });

  it('refuses with Postman/CollectionFileMissing and names generate', async () => {
    const sent: IMonitorHttpRequest[] = [];

    const { exitCode, stderr } = await runPush(
      ['--collection', '12-abc'],
      moduleOverRecordingRequester(sent),
      startDirectory,
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain(
      'No collection file in postman/: run `stainlex postman generate` first.',
    );
    expect(sent).toEqual([]);
  });

  it('exits 2 naming the files when --out holds two collections', async () => {
    await writeFile(join(startDirectory, 'a.postman_collection.json'), '{}');
    await writeFile(join(startDirectory, 'b.postman_collection.json'), '{}');
    const sent: IMonitorHttpRequest[] = [];

    const { exitCode, stderr } = await runPush(
      ['--collection', '12-abc', '--out', '.'],
      moduleOverRecordingRequester(sent),
      startDirectory,
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('a.postman_collection.json, b.postman_collection.json');
    expect(sent).toEqual([]);
  });

  it('refuses a file that fails the v2.1 schema before any request', async () => {
    await writeFile(join(startDirectory, 'acme.postman_collection.json'), '{ "item": [] }');
    const sent: IMonitorHttpRequest[] = [];

    const { exitCode, stderr } = await runPush(
      ['--collection', '12-abc', '--out', '.'],
      moduleOverRecordingRequester(sent),
      startDirectory,
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('The Postman collection file is invalid');
    expect(sent).toEqual([]);
  });

  it('exits 1 with Postman/CollectionNotFound naming both fixes', async () => {
    const { exitCode, stderr } = await runPush(['--collection', '12-gone'], () =>
      Promise.reject(new PostmanCollectionNotFoundException('12-gone')),
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('import the generated file once in Postman');
    expect(stderr).toContain('--create --workspace <id>');
  });

  it('creates a missing collection with --create and prints its UID', async () => {
    const { requests, push } = recordingPush(createdOutcome);

    const { exitCode, stdout } = await runPush(['--create', '--workspace', 'ws-1'], push);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests[0]).toMatchObject({ collectionUid: null, workspaceId: 'ws-1' });
    expect(stdout).toBe(
      'Created 12-new-id in workspace ws-1 with 2 requests.\nSet POSTMAN_COLLECTION_UID to 12-new-id for the next push.\n',
    );
  });

  it('says when only collection settings or folders changed (fix round 2)', async () => {
    const { stdout } = await runPush(['--collection', '12-abc'], () =>
      Promise.resolve({
        ...updatedOutcome,
        added: [],
        changed: [],
        kept: [],
        unchangedCount: 6,
        isCollectionChanged: true,
      }),
    );

    expect(stdout).toBe(
      [
        'Collection settings or folders changed.',
        'Pushed to 12-abc: 0 added, 0 changed, 0 removed, 0 kept, 6 unchanged.',
        '',
      ].join('\n'),
    );
  });

  it('says what --dry-run would create, and when nothing changed', async () => {
    const wouldCreate = await runPush(['--create', '--workspace', 'ws-1', '--dry-run'], () =>
      Promise.resolve({ ...createdOutcome, collectionUid: null, created: null }),
    );
    const upToDate = await runPush(['--collection', '12-abc'], () =>
      Promise.resolve({ ...updatedOutcome, isChanged: false }),
    );

    expect(wouldCreate.stdout).toBe('Would create in workspace ws-1 with 2 requests.\n');
    expect(upToDate.stdout).toBe('12-abc is already up to date.\n');
  });

  it('prints the kept-request warning when nothing else changed, and counts one request in the singular (final review)', async () => {
    const keptWarning: IDiagnostic = {
      code: 'Postman/RequestKept',
      severity: DiagnosticSeverity.warning,
      message:
        'The remote request "legacy.ping" (GET /ping) matches no generated request; it is kept.',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };

    const upToDate = await runPush(['--collection', '12-abc'], () =>
      Promise.resolve({ ...updatedOutcome, isChanged: false, diagnostics: [keptWarning] }),
    );
    const created = await runPush(['--create', '--workspace', 'ws-1'], () =>
      Promise.resolve({ ...createdOutcome, added: ['pets.list'] }),
    );

    expect(upToDate.stdout).toContain('12-abc is already up to date.');
    expect(upToDate.stdout).toContain('Postman/RequestKept');
    expect(created.stdout).toContain('in workspace ws-1 with 1 request.');
  });

  it('keeps the RequestKept Warnings under --format json, on stderr (fix round 1, I1)', async () => {
    const keptWarning: IDiagnostic = {
      code: 'Postman/RequestKept',
      severity: DiagnosticSeverity.warning,
      message:
        'The remote request "legacy.ping" (GET /ping) matches no generated request; it is kept.',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };

    const { exitCode, stdout, stderr } = await runPush(
      ['--collection', '12-abc', '--format', 'json'],
      recordingPush({ ...updatedOutcome, diagnostics: [keptWarning] }).push,
    );

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toMatchObject({ kept: ['legacy.ping'] });
    expect(JSON.parse(stderr)).toEqual([
      expect.objectContaining({ code: 'Postman/RequestKept', severity: 'warning' }),
    ]);
  });

  it('prints the change report as JSON', async () => {
    const updated = await runPush(
      ['--collection', '12-abc', '--format', 'json'],
      recordingPush(updatedOutcome).push,
    );
    const created = await runPush(
      ['--create', '--workspace', 'ws-1', '--format', 'json'],
      recordingPush(createdOutcome).push,
    );
    const validate = new Ajv({ strict: false }).compile(postmanPushResultSchema);

    const updatedDocument: unknown = JSON.parse(updated.stdout);
    const createdDocument: unknown = JSON.parse(created.stdout);

    expect(validate(updatedDocument)).toBe(true);
    expect(validate(createdDocument)).toBe(true);
    expect(updatedDocument).toEqual({
      schemaVersion: cliResultSchemaVersion,
      added: ['pets.create'],
      changed: ['pets.list'],
      removed: [],
      kept: ['legacy.ping'],
      unchangedCount: 3,
      created: null,
    });
    expect(createdDocument).toMatchObject({ created: { uid: '12-new-id' } });
    expect(updated.stdout).not.toContain('PMAK-');
  });
});
