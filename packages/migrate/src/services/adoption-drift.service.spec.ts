import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import {
  ExtraFilesUpdaterService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import { GitRepositoryService } from '@stainlex/repo';
import {
  type IBaselineTestFailure,
  type IPublicSurface,
  type ISurfaceReader,
  SurfaceExtractionException,
  SurfaceSymbolKind,
} from '@stainlex/surface';
import { YamlSourceService } from '@stainlex/source-positions';
import type { IFormatter, IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createAcceptedDriftService } from '../adoption.wiring.js';
import { AdoptionLayoutVariant } from '../enums/adoption-layout-variant.enum.js';
import { DriftClass } from '../enums/drift-class.enum.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import type { IAdoptionDrift } from '../interfaces/i-adoption-drift.js';
import type { IAdoptionLayout } from '../interfaces/i-adoption-layout.js';
import type { IParityCheckRequest } from '../interfaces/i-parity-check-request.js';
import type { IParityDifference } from '../interfaces/i-parity-difference.js';
import type { IParityCheck } from '../ports/parity-check.port.js';
import { AdoptionDriftService } from './adoption-drift.service.js';
import { AdoptionReleasePathService } from './adoption-release-path.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-drift-'));
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const json = new ReleaseJsonService();
const yamlSourceService = new YamlSourceService();
const adoptionReleasePathService = new AdoptionReleasePathService({
  gitRepositoryService,
  releaseManifestService: new ReleaseManifestService(json),
  releaseConfigService: new ReleaseConfigService(json, yamlSourceService),
  extraFilesUpdaterService: new ExtraFilesUpdaterService(json, yamlSourceService),
  implicitVersionFilesService: new ImplicitVersionFilesService(
    json,
    new ExtraFilesUpdaterService(json, yamlSourceService),
  ),
  createCollector: (): DiagnosticCollector => new DiagnosticCollector(diagnosticCatalogue),
});

/** The layout the scenarios share: G0 on `generated`, N0 on `next`. */
const layout: IAdoptionLayout = {
  variant: AdoptionLayoutVariant.plain,
  generatedRef: 'generated',
  integratedRef: 'next',
  integratedBranch: 'next',
  stats: null,
  hasReleasePleaseConfig: true,
  hasReleasePleaseManifest: true,
  releaseBranches: [],
  workingBranches: [],
  scripts: [],
  workflows: [],
  hasStlcWorkspace: false,
  stlcCrossCheckLine: null,
};

/** The file the stub reader takes a surface from: one symbol path per line. */
const surfaceFile = 'surface.txt';

/** The file whose text the stub reader gives as the type of a `VERSION` symbol, when it exists. */
const versionFile = 'src/version.ts';

/**
 * Runs git in a repository and returns stdout, trimmed. The child gets an empty environment, as
 * `SpawnProcessRunner` gives it, so a `GIT_DIR` a git hook exported cannot point it at another repository.
 */
function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(gitExecutable, gitArguments, {
    cwd: repositoryPath,
    env: {},
    encoding: 'utf8',
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/** Writes files under a directory, creating their directories. */
function writeFiles(directory: string, files: Readonly<Record<string, string | Uint8Array>>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
}

/**
 * A surface reader that takes its surface from `surface.txt` in the directory it is given, so a test
 * proves which tree was read.
 */
class FileSurfaceReader implements ISurfaceReader {
  readonly baselineTests = { directories: ['tests'], filePattern: /\.ts$/ };

  constructor(readonly target = 'typescript') {}

  read(sdkDirectory: string): Promise<IPublicSurface> {
    const path = join(sdkDirectory, surfaceFile);
    if (!existsSync(path)) {
      return Promise.reject(new SurfaceExtractionException(`No entry file in ${sdkDirectory}.`));
    }
    const paths = readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => line !== '');
    const versionPath = join(sdkDirectory, versionFile);
    const versionText = existsSync(versionPath) ? readFileSync(versionPath, 'utf8').trim() : null;
    const symbols = versionText === null ? paths : [...paths, 'VERSION'];
    return Promise.resolve({
      target: this.target,
      symbols: symbols.sort().map((symbolPath) => ({
        path: symbolPath,
        kind: SurfaceSymbolKind.method,
        typeText: symbolPath === 'VERSION' ? (versionText ?? '') : '() => void',
        isOptional: false,
        isNullable: false,
        parameters: [],
        returnTypeText: symbolPath === 'VERSION' ? null : 'void',
        isTypeOnly: false,
        isProtected: false,
        owner: null,
        position: null,
      })),
    });
  }

  parseCheckFailures(): IBaselineTestFailure[] {
    return [];
  }
}

/** A parity check that reports what it is told to and records each request. */
class StubParityCheck implements IParityCheck {
  readonly requests: IParityCheckRequest[] = [];

  readonly baselineSurfaces: string[] = [];

  constructor(private readonly differences: readonly IParityDifference[] = []) {}

  check(request: IParityCheckRequest): Promise<readonly IParityDifference[]> {
    this.requests.push(request);
    this.baselineSurfaces.push(readFileSync(join(request.baselineDirectory, surfaceFile), 'utf8'));
    return Promise.resolve(this.differences);
  }
}

/** A formatter that collapses runs of spaces, or fails on a file whose text says so. */
class CollapsingFormatter implements IFormatter {
  format(file: IOutputFile): Promise<IOutputFile> {
    if (file.content.includes('unformattable')) {
      return Promise.reject(new Error(`Cannot parse ${file.path}`));
    }
    return Promise.resolve({ path: file.path, content: file.content.replaceAll(/ {2,}/g, ' ') });
  }
}

/** The outcome of one classification and what it raised. */
interface IClassifiedRun {
  drift: IAdoptionDrift;
  collector: DiagnosticCollector;
  parityCheck: StubParityCheck;
  clonePath: string;
}

/** What one scenario sets up: G0's files, T1's files and the collaborators. */
interface IScenario {
  name: string;
  generated: Readonly<Record<string, string | Uint8Array>>;
  /** Files N0, on `next`, commits on top of G0. */
  integrated?: Readonly<Record<string, string>>;
  regenerated: Readonly<Record<string, string | Uint8Array>>;
  differences?: readonly IParityDifference[];
  readers?: readonly ISurfaceReader[];
  formatter?: IFormatter | null;
}

/** Commits every file of a directory's working tree as the bot. */
function commitAll(repositoryPath: string, message: string): void {
  git(repositoryPath, 'add', '--all');
  git(
    repositoryPath,
    '-c',
    'user.name=bot',
    '-c',
    'user.email=b@x.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    message,
  );
}

/**
 * Commits G0 on `generated` and N0 on `next` in a fresh repository, then replaces its working tree
 * with T1 the way `adopt` writes T1 over G0, and classifies the drift.
 */
async function classify(scenario: IScenario): Promise<IClassifiedRun> {
  const clonePath = join(scratchDirectory, scenario.name);
  mkdirSync(clonePath);
  git(clonePath, 'init', '--quiet', '--initial-branch=generated');
  writeFiles(clonePath, scenario.generated);
  commitAll(clonePath, 'G0');
  git(clonePath, 'checkout', '--quiet', '-b', 'next');
  writeFiles(clonePath, scenario.integrated ?? {});
  commitAll(clonePath, 'N0');
  git(clonePath, 'checkout', '--quiet', '--detach', 'generated');
  for (const path of Object.keys(scenario.generated)) {
    rmSync(join(clonePath, path));
  }
  writeFiles(clonePath, scenario.regenerated);
  const parityCheck = new StubParityCheck(scenario.differences);
  const service = new AdoptionDriftService({
    gitRepositoryService,
    adoptionReleasePathService,
    readers: scenario.readers ?? [new FileSurfaceReader()],
    acceptedDriftService: createAcceptedDriftService(),
    parityCheck,
  });
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const drift = await service.classify({
    clonePath,
    layout,
    target: 'typescript',
    formatter: scenario.formatter ?? null,
    specPath: 'openapi.yml',
    idempotencyHeader: null,
    writerCheck: null,
    collector,
  });
  return { drift, collector, parityCheck, clonePath };
}

/** The class each changed path got, by path. */
function classesOf(drift: IAdoptionDrift): Record<string, DriftClass> {
  return Object.fromEntries(drift.paths.map(({ path, driftClass }) => [path, driftClass]));
}

const surface = { [surfaceFile]: 'Client.messages.create\n' };

/** A backtick, for template literals written inside template literals. */
const backtick = '`';

/** A NUL character, which must never read as the line break it once stood in for. */
const nul = String.fromCharCode(0);

/** The release-please manifest's file name. */
const manifestFile = '.release-please-manifest.json';

/** A release-please manifest whose root package is at a version. */
function manifestAt(version: string): string {
  return `${JSON.stringify({ '.': version }, null, 2)}\n`;
}

/**
 * A TypeScript SDK released at a version: the manifest, `package.json`, a `src/version.ts` with the
 * release-please marker, and a `release-type: node` config listing the given `extra-files`.
 */
function releasedAt(version: string, extraFiles: readonly string[]): Record<string, string> {
  const config = {
    packages: { '.': {} },
    $schema:
      'https://raw.githubusercontent.com/stainless-api/release-please/main/schemas/config.json',
    'include-v-in-tag': true,
    'include-component-in-tag': false,
    versioning: 'prerelease',
    prerelease: true,
    'bump-minor-pre-major': true,
    'bump-patch-for-minor-pre-major': false,
    'pull-request-header': 'Automated Release PR',
    'pull-request-title-pattern': `release: $${'{version}'}`,
    'changelog-sections': [{ type: 'feat', section: 'Features' }],
    'release-type': 'node',
    'extra-files': extraFiles,
  };
  return {
    ...surface,
    [manifestFile]: manifestAt(version),
    'release-please-config.json': `${JSON.stringify(config, null, 2)}\n`,
    'package.json': `${JSON.stringify({ name: 'sdk', version }, null, 2)}\n`,
    [versionFile]: `export const VERSION = '${version}'; // x-release-please-version\n`,
  };
}

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('AdoptionDriftService', () => {
  it('raises PublicSurfaceDrift for a removed method', async () => {
    const { drift, collector } = await classify({
      name: 'removed-method',
      generated: { [surfaceFile]: 'Client.messages.create\nClient.messages.list\n' },
      regenerated: surface,
    });

    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic?.code).toBe('Adoption/PublicSurfaceDrift');
    expect(diagnostic?.message).toContain('Client.messages.list was removed');
    expect(diagnostic?.location.surface).toEqual({
      target: 'typescript',
      symbol: 'Client.messages.list',
    });
    expect(drift.surfaceChanges.map(({ path }) => path)).toEqual(['Client.messages.list']);
    expect(drift.hasPublicDrift).toBe(true);
  });

  it('accepts an added method and raises it in one AcceptedSurfaceDrift, parity check 2 included', async () => {
    const internal = 'src/internal/util.ts';
    const { drift, collector } = await classify({
      name: 'added-method',
      generated: { ...surface, [internal]: 'export const limit = 1;\n' },
      regenerated: {
        [surfaceFile]: 'Client.messages.create\nClient.messages.list\n',
        [internal]: 'export const limit = 2;\n',
      },
      differences: [
        {
          check: ParityCheckKind.surface,
          subject: 'Client.messages.list',
          detail: 'Client.messages.list was added',
        },
      ],
    });

    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic?.code).toBe('Adoption/AcceptedSurfaceDrift');
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.note);
    expect(diagnostic?.message).toContain('1 difference(s)');
    expect(diagnostic?.message).toContain('"Accepted differences"');
    expect(drift.acceptedChanges.map(({ path }) => path)).toEqual(['Client.messages.list']);
    expect(drift.surfaceChanges).toEqual([]);
    expect(drift.parityDifferences).toEqual([]);
    expect(classesOf(drift)[internal]).toBe(DriftClass.internal);
    expect(drift.hasPublicDrift).toBe(false);
  });

  it('classes a reordered import as cosmetic', async () => {
    const { drift, collector, parityCheck } = await classify({
      name: 'reordered-import',
      generated: {
        ...surface,
        'src/client.ts':
          "import { b } from './b';\nimport { a } from './a';\n\n// Stainless wrote this.\nexport const url = 'https://example.com'; // the base\n",
      },
      regenerated: {
        ...surface,
        'src/client.ts':
          "import { a } from './a';\nimport { b } from './b';\n/* stainlex wrote this */\nexport const url = 'https://example.com';   \n",
      },
    });

    expect(classesOf(drift)).toEqual({ 'src/client.ts': DriftClass.cosmetic });
    expect(parityCheck.requests).toEqual([]);
    expect(collector.list()).toEqual([]);
    expect(drift.hasPublicDrift).toBe(false);
  });

  it('classes scripts/test as scaffolding', async () => {
    const { drift, parityCheck } = await classify({
      name: 'scaffolding',
      generated: {
        ...surface,
        'scripts/test': '#!/usr/bin/env bash\nprism mock https://hosted.example/spec.yml\n',
        '.stats.yml': 'configured_endpoints: 1\n',
        '.github/workflows/ci.yml': 'on: push\n',
      },
      regenerated: {
        ...surface,
        'scripts/test': '#!/usr/bin/env bash\nprism mock openapi.yml\n',
        '.stats.yml': 'configured_endpoints: 1\nconfig_hash: x\n',
      },
    });

    expect(classesOf(drift)).toEqual({
      '.github/workflows/ci.yml': DriftClass.scaffolding,
      '.stats.yml': DriftClass.scaffolding,
      'scripts/test': DriftClass.scaffolding,
    });
    expect(parityCheck.requests).toEqual([]);
  });

  it('classes an internal hunk public when the stub reports a wire difference', async () => {
    const { drift, collector, parityCheck, clonePath } = await classify({
      name: 'wire-difference',
      generated: { ...surface, 'src/internal/headers.ts': "export const accept = 'json';\n" },
      regenerated: { ...surface, 'src/internal/headers.ts': "export const accept = 'text';\n" },
      differences: [
        {
          check: ParityCheckKind.wire,
          subject: 'POST /messages',
          detail: 'the Accept header changed from json to text',
        },
      ],
    });

    expect(classesOf(drift)).toEqual({ 'src/internal/headers.ts': DriftClass.publicSurface });
    expect(parityCheck.requests).toEqual([
      {
        target: 'typescript',
        baselineDirectory: join(clonePath, '.git', 'stainlex', 'baseline'),
        headDirectory: join(clonePath, '.git', 'stainlex', 'regenerated'),
        specPath: 'openapi.yml',
        idempotencyHeader: null,
        writerCheck: null,
        testToolchain: null,
      },
    ]);
    expect(parityCheck.baselineSurfaces).toEqual([surface[surfaceFile]]);
    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic?.code).toBe('Adoption/PublicSurfaceDrift');
    expect(diagnostic?.message).toContain('Parity check 3 (wire)');
    expect(diagnostic?.message).toContain('POST /messages');
    expect(diagnostic?.message).toContain('src/internal/headers.ts');
    expect(drift.parityDifferences).toHaveLength(1);
    expect(drift.hasPublicDrift).toBe(true);
  });

  it('accepts an internal path when every parity check passes', async () => {
    const { drift, collector } = await classify({
      name: 'internal-accepted',
      generated: { ...surface, 'src/internal/util.ts': 'export const limit = 1;\n' },
      regenerated: { ...surface, 'src/internal/util.ts': 'export const limit = 2;\n' },
    });

    expect(classesOf(drift)).toEqual({ 'src/internal/util.ts': DriftClass.internal });
    expect(collector.list()).toEqual([]);
    expect(drift.hasPublicDrift).toBe(false);
  });

  it('never classes code hidden in a string, a directive or a template literal as cosmetic', async () => {
    const { drift } = await classify({
      name: 'not-cosmetic',
      generated: {
        ...surface,
        'src/url.ts': "export const url = 'http://a.example';\n",
        'src/template.ts': `export const url = \`https://a.example/\${id}\`; // a\n`,
        'internal/build.go': '//go:build linux\n\npackage internal\n',
        'src/shadow.py': 'import x\ndef x(): pass\nimport y\n',
        'src/docs.py': 'TEXT = """one\n\ntwo"""\n',
        'README.md': '# SDK\n',
      },
      regenerated: {
        ...surface,
        'src/url.ts': "export const url = 'http://b.example';\n",
        'src/template.ts': `export const url = \`https://b.example/\${id}\`; // a\n`,
        'internal/build.go': '//go:build darwin\n\npackage internal\n',
        'src/shadow.py': 'import y\ndef x(): pass\nimport x\n',
        'src/docs.py': 'TEXT = """one\ntwo"""\n',
        'README.md': '# SDK\n\n',
      },
    });

    expect(classesOf(drift)).toEqual({
      'README.md': DriftClass.internal,
      'internal/build.go': DriftClass.internal,
      'src/docs.py': DriftClass.internal,
      'src/shadow.py': DriftClass.internal,
      'src/template.ts': DriftClass.internal,
      'src/url.ts': DriftClass.internal,
    });
  });

  it.each([
    [
      'a quote in a regex, then // in a later string on the line',
      "s.replace(/'/g, ''); const u = f('/v1//messages');\n",
      "s.replace(/'/g, ''); const u = f('/v1//completions');\n",
    ],
    [
      'a quote in a regex, then a URL',
      "x(/'/, 'https://api.a.com');\n",
      "x(/'/, 'https://api.b.com');\n",
    ],
    [
      'a block-comment opener in a character class',
      "const re = /[/*]/;\nconst path = '/v1/messages';\nconst header = headers['x-api-key'];\n/* doc */\n",
      "const re = /[/*]/;\nconst path = '/v1/completions';\nconst header = headers['authorization'];\n/* doc */\n",
    ],
  ])('never classes a wire change behind %s as cosmetic', async (_case, before, after) => {
    const { drift } = await classify({
      name: `regex-${String(before.length)}-${String(after.length)}`,
      generated: { ...surface, 'src/client.ts': before },
      regenerated: { ...surface, 'src/client.ts': after },
    });

    expect(classesOf(drift)).toEqual({ 'src/client.ts': DriftClass.internal });
  });

  it('reads TypeScript with the parser: regexes, divisions and template substitutions differing only in comments are cosmetic', async () => {
    const { drift } = await classify({
      name: 'scanner-cosmetic',
      generated: {
        ...surface,
        'src/path.ts': `const trimmed = s.replace(/\\/+$/, ''); // trim\nconst half = n / 2;\nexport const url = \`\${base}/v1/\${id/* the id */}\`;\n`,
      },
      regenerated: {
        ...surface,
        'src/path.ts': `/* stainlex */\nconst trimmed = s.replace(/\\/+$/, '');\n// half\nconst half = n / 2;\nexport const url = \`\${base}/v1/\${id}\`;\n`,
      },
    });

    expect(classesOf(drift)).toEqual({ 'src/path.ts': DriftClass.cosmetic });
  });

  it('keeps deprecation markers and bundler magic comments as code', async () => {
    const { drift } = await classify({
      name: 'kept-comments',
      generated: {
        ...surface,
        'src/client.ts': 'export function a(): void {}\n',
        'src/load.ts': 'export const load = (url: string) => import(url);\n',
        'client.go': 'package sdk\n\nfunc A() {}\n',
        'src/client.py': 'def a():\n    pass\n',
      },
      regenerated: {
        ...surface,
        'src/client.ts': '/** @deprecated Use b. */\nexport function a(): void {}\n',
        'src/load.ts':
          'export const load = (url: string) => import(/* webpackIgnore: true */ url);\n',
        'client.go': 'package sdk\n\n// Deprecated: use B.\nfunc A() {}\n',
        'src/client.py': '# deprecated: use b\ndef a():\n    pass\n',
      },
    });

    expect(classesOf(drift)).toEqual({
      'client.go': DriftClass.internal,
      'src/client.py': DriftClass.internal,
      'src/client.ts': DriftClass.internal,
      'src/load.ts': DriftClass.internal,
    });
  });

  it('never classes files that differ only in invalid UTF-8 bytes as cosmetic', async () => {
    const { drift } = await classify({
      name: 'invalid-utf8',
      generated: { ...surface, 'src/bytes.ts': Buffer.from([0x2f, 0x2f, 0xff, 0x0a]) },
      regenerated: { ...surface, 'src/bytes.ts': Buffer.from([0x2f, 0x2f, 0xfe, 0x0a]) },
    });

    expect(classesOf(drift)).toEqual({ 'src/bytes.ts': DriftClass.internal });
  });

  it('copies only the files staging T1 would commit into the regenerated side', async () => {
    const { clonePath } = await classify({
      name: 'tracked-only',
      generated: surface,
      regenerated: { ...surface, '.gitignore': 'local.txt\n', 'local.txt': 'mine\n' },
    });

    const regenerated = join(clonePath, '.git', 'stainlex', 'regenerated');
    expect(existsSync(join(regenerated, '.gitignore'))).toBe(true);
    expect(existsSync(join(regenerated, 'local.txt'))).toBe(false);
  });

  it('formats both sides first, and never classes a file the formatter refuses as cosmetic', async () => {
    const { drift } = await classify({
      name: 'formatted',
      generated: {
        ...surface,
        'src/spaced.ts': 'export  const  a = 1;\n',
        'src/broken.ts': 'export const unformattable = 1; // a\n',
      },
      regenerated: {
        ...surface,
        'src/spaced.ts': 'export const a = 1;\n',
        'src/broken.ts': 'export const unformattable = 1; // b\n',
      },
      formatter: new CollapsingFormatter(),
    });

    expect(classesOf(drift)).toEqual({
      'src/broken.ts': DriftClass.internal,
      'src/spaced.ts': DriftClass.cosmetic,
    });
  });

  it('classes a deleted and an added file as internal, never cosmetic', async () => {
    const { drift } = await classify({
      name: 'deleted-added',
      generated: { ...surface, 'src/old.ts': '// only a comment\n' },
      regenerated: { ...surface, 'src/new.ts': '// only a comment\n' },
    });

    expect(classesOf(drift)).toEqual({
      'src/new.ts': DriftClass.internal,
      'src/old.ts': DriftClass.internal,
    });
  });

  it.each([[], ['src/version.ts']])(
    'raises no drift from the version alone when G0 holds 1.0.0 and N0 releases 1.2.0, with extra-files %j',
    async (...extraFiles) => {
      const { drift, collector, parityCheck } = await classify({
        name: `version-only-${String(extraFiles.length)}`,
        generated: releasedAt('1.0.0', extraFiles),
        integrated: { [manifestFile]: manifestAt('1.2.0') },
        regenerated: releasedAt('1.2.0', extraFiles),
      });

      expect(collector.list()).toEqual([]);
      expect(drift.surfaceChanges).toEqual([]);
      expect(drift.paths).toEqual([]);
      expect(parityCheck.requests).toEqual([]);
      expect(drift.hasPublicDrift).toBe(false);
    },
  );

  it('never classes the manifest T1 takes from N0 when G0 has none, and runs no parity for it', async () => {
    const { drift, collector, parityCheck } = await classify({
      name: 'manifest-only',
      generated: surface,
      integrated: { [manifestFile]: manifestAt('1.4.0') },
      regenerated: { ...surface, [manifestFile]: manifestAt('1.4.0') },
    });

    expect(drift.paths).toEqual([]);
    expect(parityCheck.requests).toEqual([]);
    expect(collector.list()).toEqual([]);
    expect(drift.hasPublicDrift).toBe(false);
  });

  it('raises a removed method once when parity check 2 finds it again', async () => {
    const { drift, collector } = await classify({
      name: 'removed-method-twice',
      generated: { [surfaceFile]: 'Client.messages.create\nClient.messages.list\n' },
      regenerated: surface,
      differences: [
        {
          check: ParityCheckKind.surface,
          subject: 'Client.messages.list',
          detail: 'Client.messages.list was removed',
        },
        { check: ParityCheckKind.wire, subject: 'GET /v1/messages', detail: 'a new request' },
      ],
    });

    const messages = collector.list().map(({ message }) => message);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('Client.messages.list was removed between G0 and T1');
    expect(messages[1]).toContain('Parity check 3 (wire)');
    expect(drift.parityDifferences.map(({ check }) => check)).toEqual([
      ParityCheckKind.surface,
      ParityCheckKind.wire,
    ]);
  });

  it('still counts a version literal no release manages: one without the release marker', async () => {
    const unmarkedAt = (version: string): Record<string, string> => ({
      ...releasedAt(version, []),
      [versionFile]: `export const VERSION = '${version}';
`,
    });
    const { drift, collector } = await classify({
      name: 'version-unmanaged',
      generated: unmarkedAt('1.0.0'),
      integrated: { [manifestFile]: manifestAt('1.2.0') },
      regenerated: unmarkedAt('1.2.0'),
    });

    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic?.location.surface).toEqual({ target: 'typescript', symbol: 'VERSION' });
    expect(diagnostic?.message).toContain('1.0.0');
    expect(classesOf(drift)).toEqual({ [versionFile]: DriftClass.internal });
  });

  it('names five internal paths in a parity difference and counts the rest', async () => {
    const internalFiles = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => [
        `src/${name}.ts`,
        `export const ${name} = 1;\n`,
      ]),
    );
    const changedFiles = Object.fromEntries(
      Object.keys(internalFiles).map((path) => [path, 'export const changed = 2;\n']),
    );
    const { collector } = await classify({
      name: 'capped-paths',
      generated: { ...surface, ...internalFiles },
      regenerated: { ...surface, ...changedFiles },
      differences: [{ check: ParityCheckKind.wire, subject: 'GET /a', detail: 'a header changed' }],
    });

    const [diagnostic] = collector.list();
    expect(diagnostic?.message).toContain(
      'src/a.ts, src/b.ts, src/c.ts, src/d.ts, src/e.ts, and 2 more',
    );
    expect(diagnostic?.message).not.toContain('src/f.ts');
  });

  it.each([
    ['no surface reader serves the target', [new FileSurfaceReader('python')], surface],
    ['the surface cannot be read', [new FileSurfaceReader()], {}],
  ])('raises PublicSurfaceDrift when %s', async (_case, readers, regeneratedSurface) => {
    const { drift, collector, parityCheck } = await classify({
      name: `unreadable-${String(readers[0]?.target)}-${String(Object.keys(regeneratedSurface).length)}`,
      generated: surface,
      regenerated: { ...regeneratedSurface, 'src/index.ts': 'export {};\n' },
      readers,
    });

    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic?.code).toBe('Adoption/PublicSurfaceDrift');
    expect(diagnostic?.message).toContain('cannot be compared');
    expect(drift.hasPublicDrift).toBe(true);
    // The added `src/index.ts` is internal, but parity would read the same unreadable surface.
    expect(parityCheck.requests).toEqual([]);
  });
});

describe('AdoptionDriftService on text a tokenizer could misread', () => {
  it.each([
    [
      'a division in a template substitution, then a URL',
      'src/u.ts',
      `export const u = ${backtick}\${size / 2}/v1//messages${backtick};\nexport function f() {\n  return u;\n}\n`,
      `export const u = ${backtick}\${size / 2}/v1//completions${backtick};\nexport function f() {\n  return u;\n}\n`,
    ],
    [
      'a division in a template substitution, then a header',
      'src/h.ts',
      `headers = { a: ${backtick}\${n / d}/x//${backtick}, h: 'x-api-key' };\n`,
      `headers = { a: ${backtick}\${n / d}/x//${backtick}, h: 'authorization' };\n`,
    ],
    [
      'a division in a template substitution, then a block-comment opener',
      'src/b.ts',
      `const u = ${backtick}\${a / b}/x/* ${backtick};\nconst p = '/v1/messages';\n// */\n`,
      `const u = ${backtick}\${a / b}/x/* ${backtick};\nconst p = '/v1/completions';\n// */\n`,
    ],
    [
      'a division in a template substitution, then text that reads as regex flags',
      'src/g.ts',
      `const u = ${backtick}\${a / b}/g//x${backtick};\n`,
      `const u = ${backtick}\${a / b}/g//y${backtick};\n`,
    ],
    [
      'a NUL against a line break in a template',
      'src/n.ts',
      `const s = ${backtick}a\nb${backtick};\n`,
      `const s = ${backtick}a${nul}b${backtick};\n`,
    ],
    [
      'a NUL against a line continuation in a string',
      'src/c.ts',
      "const s = 'a\\\nb';\n",
      `const s = 'a\\${nul}b';\n`,
    ],
    [
      'a NUL against a line break in a Python string',
      'src/n.py',
      'u = """a\nb"""\n',
      `u = """a${nul}b"""\n`,
    ],
    [
      'a NUL against a line break in a Go raw string',
      'n.go',
      `var u = ${backtick}a\nb${backtick}\n`,
      `var u = ${backtick}a${nul}b${backtick}\n`,
    ],
    [
      'a Python comment ended by a lone carriage return',
      'src/r.py',
      "# c\rURL = '/v1/messages'\n",
      "# c\rURL = '/v1/completions'\n",
    ],
    [
      'JSX text in a .js file',
      'src/e.js',
      'const e = <a href="x">https://api.a.com/v1</a>;\n',
      'const e = <a href="x">https://api.b.com/v1</a>;\n',
    ],
    [
      'a Python 3.12 f-string reusing its quote',
      'src/f.py',
      'u = f"{d["#"]}/v1/messages"\n',
      'u = f"{d["#"]}/v1/completions"\n',
    ],
    [
      'an invalid regular expression',
      'src/x.ts',
      "const r = /(/; const u = '/a';\n",
      "const r = /(/; const u = '/b';\n",
    ],
    ['a /** @ts-ignore */ directive', 'src/i.ts', 'x;\n', '/** @ts-ignore */\nx;\n'],
    [
      'a source map link',
      'src/m.js',
      'x;\n//# sourceMappingURL=a.js.map\n',
      'x;\n//# sourceMappingURL=b.js.map\n',
    ],
    ['a legal comment', 'src/l.ts', 'x;\n', '/*! @license MIT */\nx;\n'],
  ])('never classes %s as cosmetic', async (_case, path, before, after) => {
    const { drift } = await classify({
      name: `round2-${path.replaceAll(/[/.]/g, '-')}`,
      generated: { ...surface, [path]: before },
      regenerated: { ...surface, [path]: after },
    });

    expect(classesOf(drift)).toEqual({ [path]: DriftClass.internal });
  });
});
