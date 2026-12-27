import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { StainlessFileScanService } from '@stainlex/config';
import { GitRepositoryService } from '@stainlex/repo';
import { YamlEditService, YamlSourceService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { AdoptionRungOutcome } from '../enums/adoption-rung-outcome.enum.js';
import type { IAdoptionInputCandidate } from '../interfaces/i-adoption-input-candidate.js';
import type { IAdoptionInputPinning } from '../interfaces/i-adoption-input-pinning.js';
import type { IAdoptionInputPinningRequest } from '../interfaces/i-adoption-input-pinning-request.js';
import type { IAdoptionLayout } from '../interfaces/i-adoption-layout.js';
import { AdoptionDatePairingService } from './adoption-date-pairing.service.js';
import { AdoptionInputPinningService } from './adoption-input-pinning.service.js';
import { AdoptionLayoutService } from './adoption-layout.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { MigrationRewriteService } from './migration-rewrite.service.js';
import { NewTargetSetupService } from './new-target-setup.service.js';
import { PreMigrationConfigService } from './pre-migration-config.service.js';
import { StainlessConfigDerivationService } from './stainless-config-derivation.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');
const realConfigs = join(repositoryRoot, 'test', 'fixtures', 'config', 'real');
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-input-pinning-'));
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const layoutService = new AdoptionLayoutService({ gitRepositoryService });
const datePairingService = new AdoptionDatePairingService({ gitRepositoryService });
const stainlessConfigDerivationService = new StainlessConfigDerivationService(
  new MigrationRewriteService(new YamlEditService()),
  new StainlessFileScanService(),
  new NewTargetSetupService(new YamlSourceService(), new YamlEditService()),
);
const service = new AdoptionInputPinningService({
  adoptionDatePairingService: datePairingService,
  preMigrationConfigService: new PreMigrationConfigService(
    gitRepositoryService,
    stainlessConfigDerivationService,
  ),
});

/** The committer seconds of the generated commit before G0, and of G0, in the date-paired fixtures. */
const previousGeneratedSeconds = 1_760_000_000;
const generatedTipSeconds = 1_760_086_400;

/** The pair the endpoint count of rung 3 is read for: an SDK repository and its candidate. */
interface IPinningFixture {
  repositoryPath: string;
  candidate: IAdoptionInputCandidate | null;
  configRepositoryPath: string | null;
}

/** What one ladder run gave. */
interface IPinningRun {
  pinning: IAdoptionInputPinning;
  diagnostics: readonly IDiagnostic[];
}

/** Runs git in a directory, at a fixed author and committer time, and returns stdout, trimmed. */
function git(cwd: string, seconds: number, ...gitArguments: string[]): string {
  const date = `@${String(seconds)} +0000`;
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...gitArguments], {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'customer',
      GIT_AUTHOR_EMAIL: 'customer@example.invalid',
      GIT_COMMITTER_NAME: 'customer',
      GIT_COMMITTER_EMAIL: 'customer@example.invalid',
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/** Writes files and commits them at a fixed time. */
function commitAt(
  cwd: string,
  seconds: number,
  files: ReadonlyArray<readonly [string, string | Uint8Array]>,
): void {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  }
  git(cwd, seconds, 'add', '--all');
  git(cwd, seconds, 'commit', '--quiet', '--allow-empty', '-m', `commit at ${String(seconds)}`);
}

/**
 * Reads a pinned file from the reference cache.
 *
 * @throws Error naming `pnpm reference:fetch` when it is not cached: a pinned fixture is never skipped.
 */
function readCached(path: string): Buffer {
  const file = join(referenceCache, path);
  if (!existsSync(file)) {
    throw new Error(
      `${path} is not cached at ${file}. Run pnpm reference:fetch once (it needs the network); the ladder itself never fetches.`,
    );
  }
  return readFileSync(file);
}

/**
 * Measures a candidate the way the pipeline does: raw-byte hashes and blob ids. The endpoint count
 * is the one `stainlex lint` reports for the same pair (isaacus 5, kernel/hypeman ebac6953 53, both
 * with no `Endpoint/NotConfigured`), passed in because the SDK model is the pipeline's to build.
 */
function measure(
  config: Uint8Array,
  spec: Uint8Array,
  count: number,
  configPath = '/pinning/not-on-disk/stainless.yml',
): IAdoptionInputCandidate {
  const blobIds = gitRepositoryService.pathHistory;
  return {
    origin: '--spec and --config',
    configPath,
    configMd5: createHash('md5').update(config).digest('hex'),
    specMd5: createHash('md5').update(spec).digest('hex'),
    specSha256: createHash('sha256').update(spec).digest('hex'),
    configBlobId: blobIds.computeBlobId(config),
    specBlobId: blobIds.computeBlobId(spec),
    configuredEndpointCount: count,
    transformedSpecMatch: null,
  };
}

/** Builds an SDK repository whose G0 carries the given `.stats.yml`, committed after a generated parent. */
function buildRepository(name: string, stats: string, layout: 'hashesPresent' | 'stlc'): string {
  const { workingPath } = buildStainlessRepository(scratchDirectory, name, { layout });
  git(workingPath, previousGeneratedSeconds, 'checkout', '--quiet', 'generated');
  commitAt(workingPath, previousGeneratedSeconds, [
    ['src/client.ts', 'export const revision = 8;\n'],
  ]);
  commitAt(workingPath, generatedTipSeconds, [['.stats.yml', stats]]);
  return workingPath;
}

/**
 * Builds a config working tree as `init` leaves it: the isaacus `stainless.yml` committed, then
 * moved with `git mv` to `stainlex.yml` and rewritten as the Stainless import derives it, the
 * rename committed when asked.
 *
 * @returns the path of `stainlex.yml`, and its bytes.
 */
function migrateConfigRepository(name: string, isCommitted: boolean): readonly [string, Buffer] {
  const path = join(scratchDirectory, name);
  mkdirSync(path);
  git(path, previousGeneratedSeconds, 'init', '--quiet', '--initial-branch=main');
  commitAt(path, previousGeneratedSeconds, [['stainless.yml', isaacusConfig]]);
  git(path, previousGeneratedSeconds, 'mv', 'stainless.yml', 'stainlex.yml');
  const derived = stainlessConfigDerivationService.deriveText(
    'stainless.yml',
    isaacusConfig.toString('utf8'),
    new DiagnosticCollector(diagnosticCatalogue),
  );
  writeFileSync(join(path, 'stainlex.yml'), derived);
  if (isCommitted) {
    commitAt(path, generatedTipSeconds, []);
  }
  return [join(path, 'stainlex.yml'), Buffer.from(derived)];
}

/** Builds a config repository whose workspace file names the config and spec, with commits at the given times. */
function buildConfigRepository(name: string, commitSeconds: readonly number[]): string {
  const path = join(scratchDirectory, name);
  mkdirSync(path);
  git(path, previousGeneratedSeconds, 'init', '--quiet', '--initial-branch=main');
  const workspace = '{"openapi_spec": "../openapi.yml", "stainless_config": "stainless.yml"}\n';
  commitAt(path, previousGeneratedSeconds - 100, [
    ['stainless/workspace.json', workspace],
    ['stainless/stainless.yml', 'organization:\n  name: acme\n'],
    ['openapi.yml', 'openapi: 3.1.0\n'],
  ]);
  for (const [index, seconds] of commitSeconds.entries()) {
    commitAt(path, seconds, [
      ['stainless/stainless.yml', `organization:\n  name: acme-${String(index)}\n`],
    ]);
  }
  return path;
}

/** Runs the ladder: detects the layout, then pins. */
async function pin(fixture: IPinningFixture): Promise<IPinningRun> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const { layout } = await layoutService.detect({
    repositoryPath: fixture.repositoryPath,
    collector,
  });
  if (layout === null) {
    throw new Error('the fixture was refused by the layout step');
  }
  const pinning = await service.pin({ ...toRequest(fixture, layout), collector });
  return { pinning, diagnostics: collector.list() };
}

/** The request fields of a fixture: the config repository's history is read at its own `HEAD`. */
function toRequest(
  fixture: IPinningFixture,
  layout: IAdoptionLayout,
): Omit<IAdoptionInputPinningRequest, 'collector'> {
  const { repositoryPath, candidate, configRepositoryPath } = fixture;
  return {
    repositoryPath,
    layout,
    candidate,
    configRevision:
      configRepositoryPath === null
        ? null
        : { repositoryPath: configRepositoryPath, revision: 'HEAD' },
  };
}

/** The codes raised, in order. */
function codesOf(run: IPinningRun): readonly string[] {
  return run.diagnostics.map(({ code }) => code);
}

/** The outcome of one rung. */
function outcomeOf(run: IPinningRun, rung: number): AdoptionRungOutcome | undefined {
  return run.pinning.rungs.find((result) => result.rung === rung)?.outcome;
}

const isaacusConfig = readFileSync(join(realConfigs, 'isaacus-dev-openapi', 'stainless.yml'));
const isaacusSpec = readCached('isaacus-7055efce-openapi.yml');
const isaacusStats = readCached('isaacus-python-12b6674c-source/.stats.yml').toString('utf8');
const hypemanConfig = readFileSync(join(realConfigs, 'kernel-hypeman-ebac6953', 'stainless.yml'));
const hypemanSpec = readCached('hypeman-ebac6953-openapi.yml');
const hypemanStats = readCached('hypeman-go-0.21.0-source/.stats.yml').toString('utf8');
const isaacusRepository = buildRepository('isaacus-python', isaacusStats, 'hashesPresent');

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('AdoptionInputPinningService', () => {
  it('pins isaacus-python at rung 2 (config 9040e735…)', async () => {
    expect(isaacusStats).toContain('config_hash: 9040e7359f066240ad536041fb2c5185');
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: measure(isaacusConfig, isaacusSpec, 5),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(true);
    expect(run.pinning.rungs.map(({ rung, outcome }) => [rung, outcome])).toEqual([
      [1, AdoptionRungOutcome.candidate],
      [2, AdoptionRungOutcome.pinned],
      [3, AdoptionRungOutcome.passed],
      [4, AdoptionRungOutcome.skipped],
      [5, AdoptionRungOutcome.skipped],
    ]);
    expect(run.pinning.rungs[1]?.detail).toContain("openapi_spec_url's SHA-256 matches");
    expect(codesOf(run)).toEqual([]);
  });

  it('raises InputHashMismatch on a one-byte config change', async () => {
    const changed = Buffer.concat([isaacusConfig.subarray(0, -1), Buffer.from(' ')]);
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: measure(changed, isaacusSpec, 5),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(false);
    expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.failed);
    expect(codesOf(run)).toEqual(['Adoption/InputHashMismatch']);
    expect(run.diagnostics[0]?.message).toContain('config_hash 9040e7359f066240ad536041fb2c5185');
  });

  it.each([
    ['uncommitted', false, 'stainless.yml at HEAD'],
    ['committed', true, 'stainless.yml at '],
  ])(
    'pins rung 2 through the pre-migration bytes in git (%s)',
    async (name, isCommitted, source) => {
      const [configPath, migrated] = migrateConfigRepository(`migrated-${name}`, isCommitted);
      const run = await pin({
        repositoryPath: isaacusRepository,
        candidate: measure(migrated, isaacusSpec, 5, configPath),
        configRepositoryPath: null,
      });

      expect(run.pinning.isPinned).toBe(true);
      expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.pinned);
      expect(run.pinning.rungs[1]?.detail).toContain(
        `config_hash is the pre-migration config's, ${source}`,
      );
      expect(codesOf(run)).toEqual([]);
    },
  );

  it('pins rung 2 through git when the config is reached through a link, though git names its real path', async () => {
    const [configPath, migrated] = migrateConfigRepository('migrated-linked', true);
    const link = join(scratchDirectory, 'link-to-migrated');
    symlinkSync(dirname(configPath), link, 'junction');
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: measure(migrated, isaacusSpec, 5, join(link, 'stainlex.yml')),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(true);
    expect(codesOf(run)).toEqual([]);
  });

  it('pins rung 2 through git when the migrated config is checked out with CRLF', async () => {
    const [configPath, migrated] = migrateConfigRepository('migrated-crlf', true);
    const checkedOut = Buffer.from(migrated.toString('utf8').replaceAll('\n', '\r\n'));
    writeFileSync(configPath, checkedOut);
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: measure(checkedOut, isaacusSpec, 5, configPath),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(true);
    expect(codesOf(run)).toEqual([]);
  });

  it('does not pin through git a candidate edited after the migration', async () => {
    const [configPath, migrated] = migrateConfigRepository('migrated-edited', true);
    const edited = Buffer.concat([migrated, Buffer.from('# edited after init\n')]);
    writeFileSync(configPath, edited);
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: measure(edited, isaacusSpec, 5, configPath),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(false);
    expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.failed);
    expect(codesOf(run)).toEqual(['Adoption/InputHashMismatch']);
  });

  it('pins hypeman although its URL SHA-256 differs', async () => {
    const run = await pin({
      repositoryPath: buildRepository('hypeman-go', hypemanStats, 'hashesPresent'),
      candidate: measure(hypemanConfig, hypemanSpec, 53),
      configRepositoryPath: null,
    });

    expect(run.pinning.isPinned).toBe(true);
    expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.pinned);
    expect(run.pinning.rungs[1]?.detail).toContain(
      "openapi_spec_url's SHA-256 eb4f6a688245… differs from the raw spec's 869867b64838…",
    );
    expect(codesOf(run)).toEqual([]);
  });

  it('raises InputsUnpinned for two config commits in the window', async () => {
    const configRepositoryPath = buildConfigRepository('config-two', [
      previousGeneratedSeconds + 10,
      previousGeneratedSeconds + 20,
    ]);
    const config = readFileSync(join(configRepositoryPath, 'stainless', 'stainless.yml'));
    const spec = readFileSync(join(configRepositoryPath, 'openapi.yml'));
    const run = await pin({
      repositoryPath: buildRepository('stlc-two', 'configured_endpoints: 12\n', 'stlc'),
      candidate: measure(config, spec, 12),
      configRepositoryPath,
    });

    expect(run.pinning.isPinned).toBe(false);
    expect(outcomeOf(run, 3)).toBe(AdoptionRungOutcome.passed);
    expect(outcomeOf(run, 4)).toBe(AdoptionRungOutcome.failed);
    expect(run.pinning.rungs[3]?.detail).toContain('2 config-repo commits');
    expect(codesOf(run)).toEqual(['Adoption/InputsUnpinned']);
  });

  it('date-pairs the one config commit in the window, still raising InputsUnpinned', async () => {
    const configRepositoryPath = buildConfigRepository('config-one', [
      previousGeneratedSeconds - 50,
      previousGeneratedSeconds + 10,
      generatedTipSeconds + 10,
    ]);
    const config = Buffer.from('organization:\n  name: acme-1\n');
    const spec = readFileSync(join(configRepositoryPath, 'openapi.yml'));
    const run = await pin({
      repositoryPath: buildRepository('stlc-one', 'configured_endpoints: 12\n', 'stlc'),
      candidate: measure(config, spec, 12),
      configRepositoryPath,
    });

    expect(outcomeOf(run, 4)).toBe(AdoptionRungOutcome.datePaired);
    expect(run.pinning.isPinned).toBe(false);
    expect(codesOf(run)).toEqual(['Adoption/InputsUnpinned']);
    expect(run.diagnostics[0]?.message).toContain('date-paired');
  });

  it('finds the one config commit for a candidate measured from the commit itself', async () => {
    const configRepositoryPath = buildConfigRepository('config-found', [
      previousGeneratedSeconds + 10,
    ]);
    const twoCommitsPath = buildConfigRepository('config-found-two', [
      previousGeneratedSeconds + 10,
      previousGeneratedSeconds + 20,
    ]);
    const repositoryPath = buildRepository('stlc-found', 'configured_endpoints: 12\n', 'stlc');
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const { layout } = await layoutService.detect({ repositoryPath, collector });
    if (layout === null) {
      throw new Error('the fixture was refused by the layout step');
    }
    const find = (path: string): ReturnType<AdoptionDatePairingService['findPairedCommit']> =>
      datePairingService.findPairedCommit({
        ...toRequest({ repositoryPath, candidate: null, configRepositoryPath: path }, layout),
        collector,
      });

    const found = await find(configRepositoryPath);

    expect(found?.commit.commit).toBe(git(configRepositoryPath, 0, 'rev-parse', 'HEAD'));
    expect(found?.paths).toEqual({
      workspaceFile: 'stainless/workspace.json',
      configPath: 'stainless/stainless.yml',
      specPath: 'openapi.yml',
    });
    expect(await find(twoCommitsPath)).toBeNull();
  });

  it('does not pin matching hashes when the SDK model was not built to count', async () => {
    const run = await pin({
      repositoryPath: isaacusRepository,
      candidate: { ...measure(isaacusConfig, isaacusSpec, 5), configuredEndpointCount: null },
      configRepositoryPath: null,
    });

    expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.pinned);
    expect(outcomeOf(run, 3)).toBe(AdoptionRungOutcome.skipped);
    expect(run.pinning.isPinned).toBe(false);
    expect(codesOf(run)).toEqual(['Adoption/InputsUnpinned']);
    expect(run.diagnostics[0]?.message).toContain('SDK model was not built');
  });

  it.each([
    ['missing', ''],
    ['malformed', 'configured_endpoints: abc\n'],
  ])(
    'does not pin matching hashes when configured_endpoints is %s',
    async (label: string, countLine: string) => {
      const stats = isaacusStats.replace(/^configured_endpoints: .*\n/m, countLine);
      const run = await pin({
        repositoryPath: buildRepository(`isaacus-count-${label}`, stats, 'hashesPresent'),
        candidate: measure(isaacusConfig, isaacusSpec, 5),
        configRepositoryPath: null,
      });

      expect(stats).not.toContain('configured_endpoints: 5');
      expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.pinned);
      expect(outcomeOf(run, 3)).toBe(AdoptionRungOutcome.skipped);
      expect(run.pinning.isPinned).toBe(false);
      expect(codesOf(run)).toEqual(['Adoption/InputsUnpinned']);
      expect(run.diagnostics[0]?.message).toContain('no usable configured_endpoints');
    },
  );

  it('says only one hash is present when rung 2 matches it but cannot pin', async () => {
    const stats = isaacusStats.replace(/^openapi_spec_hash: .*\n/m, '');
    const run = await pin({
      repositoryPath: buildRepository('isaacus-one-hash', stats, 'hashesPresent'),
      candidate: measure(isaacusConfig, isaacusSpec, 5),
      configRepositoryPath: null,
    });

    expect(outcomeOf(run, 2)).toBe(AdoptionRungOutcome.passed);
    expect(run.pinning.isPinned).toBe(false);
    expect(codesOf(run)).toEqual(['Adoption/InputsUnpinned']);
    expect(run.diagnostics[0]?.message).toContain('only one of config_hash and openapi_spec_hash');
  });

  it('raises InputsUnpinned with no candidate, and InputHashMismatch for a wrong count', async () => {
    const empty = await pin({
      repositoryPath: isaacusRepository,
      candidate: null,
      configRepositoryPath: null,
    });
    const miscounted = await pin({
      repositoryPath: isaacusRepository,
      candidate: { ...measure(isaacusConfig, isaacusSpec, 6), transformedSpecMatch: false },
      configRepositoryPath: null,
    });

    expect(codesOf(empty)).toEqual(['Adoption/InputsUnpinned']);
    expect(
      empty.pinning.rungs.every(({ outcome }) => outcome === AdoptionRungOutcome.skipped),
    ).toBe(true);
    expect(miscounted.pinning.isPinned).toBe(false);
    expect(outcomeOf(miscounted, 3)).toBe(AdoptionRungOutcome.failed);
    expect(outcomeOf(miscounted, 5)).toBe(AdoptionRungOutcome.failed);
    expect(codesOf(miscounted)).toEqual([
      'Adoption/InputHashMismatch',
      'Adoption/InputHashMismatch',
    ]);
  });

  it('gives an identical rung trace twice', async () => {
    const configRepositoryPath = buildConfigRepository('config-twice', [
      previousGeneratedSeconds + 10,
    ]);
    const fixture: IPinningFixture = {
      repositoryPath: buildRepository('stlc-twice', 'configured_endpoints: 12\n', 'stlc'),
      candidate: measure(
        Buffer.from('organization:\n  name: acme-0\n'),
        Buffer.from('openapi: 3.1.0\n'),
        12,
      ),
      configRepositoryPath,
    };

    const first = await pin(fixture);
    const second = await pin(fixture);

    expect(second.pinning).toEqual(first.pinning);
    expect(second.diagnostics).toEqual(first.diagnostics);
    expect(outcomeOf(first, 4)).toBe(AdoptionRungOutcome.datePaired);
  });
});
