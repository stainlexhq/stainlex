import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from 'node:process';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  ToolchainService,
} from '@stainlex/core';
import {
  CompatibilityVerdict,
  GoSurfaceReader,
  type ISurfacePositionsFile,
  type ISurfaceReader,
  PythonSurfaceReader,
  TypeScriptSurfaceReader,
} from '@stainlex/surface';
import { surfacePositionsFilePath } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import { replaceOnce } from '../support/replace-once.mjs';
import type { IBreakingParityCase } from './interfaces/i-breaking-parity-case.js';
import type { IBreakingParityRun } from './interfaces/i-breaking-parity-run.js';
import { repositoryRoot, resolveSuiteScratchRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * M18 task 1360 (F41, design 3 §10.2): one position-aware breaking policy for every target. The
 * product evaluation's spec-change cases (SC `10a`–`10i3`, `notes/product-eval/spec-change`) are
 * replayed on its baseline, copied to `test/fixtures/breaking-parity` with the go target added, and
 * `stainlex diff` must give each change one verdict, breaking or not, in TypeScript, Python and Go.
 *
 * @remarks
 * - Each case is applied to the baseline on its own (10b2 and 10f first make the base the case
 *   builds on), not cumulatively as the evaluation's history did, so a case fails alone.
 * - A target where the change does not show is listed with its reason and left out of the
 *   comparison (ruling Q4 (a)): its language or its writer has no form for what changed.
 * - 10i3 runs without the go target: Go refuses its head (F23), and one refused target stops `diff`.
 * - 10b2's endpoint returns an object, not the evaluation's array of strings: Go does not write a
 *   top-level array response yet (F23), and the case is about adding a method.
 * - The `resource-` cases are stainlex's own: a resource or a sub-resource added breaks no caller, and
 *   one removed does.
 * - The Go `--breaking` run (U-18) checks that the baseline compile check runs on a Go SDK; it needs
 *   the Go module cache (`pnpm seed:go`), so without one it is skipped, unless
 *   `STAINLEX_E2E_TOOLCHAINS=1`, which fails instead.
 */

const scratchRoot = resolveSuiteScratchRoot('m18-breaking-parity');
const fixture = join(repositoryRoot, 'test/fixtures/breaking-parity');
const targets = ['typescript', 'python', 'go'];

/** The identity and instant every fixture commit gets, so its SHA is reproducible. */
const fixedCommitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

const addColor = (text: string): string =>
  replaceOnce(
    text,
    '        age: {type: integer}\n',
    '        age: {type: integer}\n        color: {type: string}\n',
  );

const addVaccinationsEndpoint = (text: string): string =>
  replaceOnce(
    text,
    '  /owners:\n',
    [
      '  /pets/{petId}/vaccinations:',
      '    get:',
      '      operationId: listVaccinations',
      '      tags: [pets]',
      '      summary: List vaccinations',
      '      parameters:',
      '        - name: petId',
      '          in: path',
      '          required: true',
      '          schema: {type: string}',
      '      responses:',
      "        '200':",
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema:',
      '                type: object',
      '                properties:',
      '                  vaccines: {type: array, items: {type: string}}',
      '  /owners:',
      '',
    ].join('\n'),
  );

/** Declares the vaccinations endpoint as a resource of its own, beside `pets`. */
const addVaccinationsResource = (text: string): string =>
  `${text}  vaccinations:
    methods:
      list: get /pets/{petId}/vaccinations
`;

/** Declares the vaccinations endpoint as a sub-resource of `pets`, the config's last resource. */
const addVaccinationsSubresource = (text: string): string =>
  `${text}    subresources:
      vaccinations:
        methods:
          list: get /pets/{petId}/vaccinations
`;

const removeGoTarget = (text: string): string =>
  replaceOnce(
    text,
    [
      '  go:',
      '    package_name: acmepetsapi',
      '    options: { go_module_path_override: example.invalid/acme-pets-go }',
      '',
    ].join('\n'),
    '',
  );

const goHasNoRequiredQuery =
  'Go v1 writes every query parameter as an optional param.Field, so a required one looks the same';

/** The SC cases, then stainlex's own: each edit, the verdict every target that shows it gives, and where it does not show. */
const cases: readonly IBreakingParityCase[] = [
  {
    name: '10a',
    baseEdits: {},
    headEdits: { 'openapi.yml': addColor },
    isBreaking: false,
    invisible: {},
  },
  {
    name: '10b',
    baseEdits: {},
    headEdits: { 'openapi.yml': addVaccinationsEndpoint },
    isBreaking: null,
    invisible: {},
  },
  {
    name: '10b2',
    baseEdits: { 'openapi.yml': addVaccinationsEndpoint },
    headEdits: {
      'stainlex.yml': (text) =>
        replaceOnce(
          text,
          '      retrieve: get /pets/{petId}\n',
          '      retrieve: get /pets/{petId}\n      list_vaccinations: get /pets/{petId}/vaccinations\n',
        ),
    },
    isBreaking: false,
    invisible: {},
  },
  {
    name: '10c',
    baseEdits: {},
    headEdits: { 'openapi.yml': (text) => replaceOnce(text, '        age: {type: integer}\n', '') },
    isBreaking: true,
    invisible: {},
  },
  {
    name: '10d',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(
          text,
          '          in: query\n          schema: {type: integer, default: 20}\n',
          '          in: query\n          required: true\n          schema: {type: integer, default: 20}\n',
        ),
    },
    isBreaking: true,
    invisible: { go: goHasNoRequiredQuery },
  },
  {
    name: '10e',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) => replaceOnce(text, 'operationId: getPet', 'operationId: fetchPet'),
    },
    isBreaking: null,
    invisible: {},
  },
  {
    name: '10e2',
    baseEdits: {},
    headEdits: {
      'stainlex.yml': (text) =>
        replaceOnce(text, '      retrieve: get /pets/{petId}\n', '      get: get /pets/{petId}\n'),
    },
    isBreaking: true,
    invisible: {
      go: 'Go names a `retrieve` method `Get` already, so the rename changes no Go name',
    },
  },
  {
    name: '10f',
    baseEdits: { 'openapi.yml': addColor },
    headEdits: {
      'openapi.yml': (text) => replaceOnce(text, 'color: {type: string}', 'color: {type: integer}'),
    },
    isBreaking: true,
    invisible: {},
  },
  {
    name: '10g',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(
          text,
          'enum: [available, pending, sold]',
          'enum: [available, pending, sold, reserved]',
        ),
    },
    isBreaking: true,
    invisible: {},
  },
  {
    name: '10h',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(text, 'enum: [available, pending, sold]', 'enum: [available, sold]'),
    },
    isBreaking: true,
    invisible: {},
  },
  {
    name: '10i',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(text, 'required: [id, name, status]', 'required: [id, name, status, owner]'),
    },
    isBreaking: false,
    invisible: { go: 'a Go response field is never optional, so a required one looks the same' },
  },
  {
    name: '10i2',
    baseEdits: {},
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(text, 'nickname: {type: string}', 'nickname: {type: string, nullable: true}'),
    },
    isBreaking: true,
    invisible: {
      python: 'the optional field is already `Optional[str] = None`, which admits None',
      go: 'a Go string field has no nil, so nullability does not show',
    },
  },
  {
    name: '10i3',
    baseEdits: { 'stainlex.yml': removeGoTarget },
    headEdits: {
      'openapi.yml': (text) =>
        replaceOnce(
          text,
          "items: {$ref: '#/components/schemas/Pet'}",
          "items: {$ref: '#/components/schemas/PetCreate'}",
        ),
    },
    isBreaking: true,
    invisible: {
      go: 'Go does not write the head yet (F23: a response model that uses an unshared model), so the case runs without the go target',
    },
  },
  {
    name: 'resource-added',
    baseEdits: { 'openapi.yml': addVaccinationsEndpoint },
    headEdits: { 'stainlex.yml': addVaccinationsResource },
    isBreaking: false,
    invisible: {},
  },
  {
    name: 'resource-subresource-added',
    baseEdits: { 'openapi.yml': addVaccinationsEndpoint },
    headEdits: { 'stainlex.yml': addVaccinationsSubresource },
    isBreaking: false,
    invisible: {},
  },
  {
    name: 'resource-subresource-removed',
    baseEdits: {
      'openapi.yml': addVaccinationsEndpoint,
      'stainlex.yml': addVaccinationsSubresource,
    },
    headEdits: {
      'stainlex.yml': (text) => replaceOnce(text, addVaccinationsSubresource(''), ''),
    },
    isBreaking: true,
    invisible: {},
  },
];

/**
 * Runs git in a directory with the fixed commit identity and none of the variables a git hook
 * exports.
 *
 * @param directory - where it runs.
 * @param args - the arguments.
 * @throws Error when git fails.
 */
function git(directory: string, args: readonly string[]): void {
  const inherited = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
    cwd: directory,
    env: { ...inherited, ...fixedCommitEnvironment },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/**
 * Applies edits to the files of a directory.
 *
 * @param directory - the directory.
 * @param edits - each file's edit, by path.
 */
function applyEdits(directory: string, edits: IBreakingParityCase['headEdits']): void {
  for (const [path, edit] of Object.entries(edits)) {
    const file = join(directory, path);
    writeFileSync(file, edit(readFileSync(file, 'utf8')));
  }
}

/**
 * Runs one case: commits the baseline with the case's base edits to `main`, applies its head edits
 * to the working tree and runs `stainlex diff main`.
 *
 * @param parityCase - the case.
 * @param extraArgs - more `diff` arguments, such as `--breaking`.
 * @returns the run.
 */
async function runCase(
  parityCase: IBreakingParityCase,
  extraArgs: readonly string[] = [],
): Promise<IBreakingParityRun> {
  const directory = join(scratchRoot, `${parityCase.name}${extraArgs.join('')}`);
  cpSync(fixture, directory, { recursive: true });
  applyEdits(directory, parityCase.baseEdits);
  git(directory, ['init', '-b', 'main']);
  git(directory, ['add', '-A']);
  git(directory, ['commit', '-m', 'baseline']);
  applyEdits(directory, parityCase.headEdits);
  const outcome = await runCli(directory, ['diff', 'main', ...extraArgs, '--format', 'json']);
  if (outcome.stdout.trim() === '') {
    throw new Error(`stainlex diff printed no result for ${parityCase.name}: ${outcome.output}`);
  }
  return { exitCode: outcome.exitCode, report: JSON.parse(outcome.stdout) as IDiffJsonReport };
}

/**
 * Says whether one target's changes break callers.
 *
 * @param report - the diff's result.
 * @param target - the target.
 * @returns `true` when one change is breaking, `false` when none is, `null` when it has no change.
 */
function judgeTarget(report: IDiffJsonReport, target: string): boolean | null {
  const changes = report.targets.find((entry) => entry.target === target)?.changes ?? [];
  return changes.length === 0
    ? null
    : changes.some(({ verdict }) => verdict === CompatibilityVerdict.breaking);
}

describe('m18-breaking-parity: one verdict per change in every target (F41)', () => {
  const runs = new Map<string, IBreakingParityRun>();

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    for (const parityCase of cases) {
      runs.set(parityCase.name, await runCase(parityCase));
    }
  }, testTimeoutMs * cases.length);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it.each(cases)('gives SC $name one verdict where it shows', (parityCase) => {
    const report = runs.get(parityCase.name)?.report;
    const visibleTargets = targets.filter((target) => !(target in parityCase.invisible));
    const verdicts = Object.fromEntries(
      targets.map((target) => [
        target,
        report === undefined ? undefined : judgeTarget(report, target),
      ]),
    );

    expect(verdicts).toEqual(
      Object.fromEntries(
        targets.map((target) => [
          target,
          visibleTargets.includes(target) ? parityCase.isBreaking : null,
        ]),
      ),
    );
  });
});

describe('the surface-positions sidecar (F41, design 3 §10.2)', () => {
  const outputRoot = join(scratchRoot, 'build', 'out');
  const toolchain = new ToolchainService(new EnvService());
  const processRunner = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
  const readers: readonly ISurfaceReader[] = [
    new TypeScriptSurfaceReader(),
    new PythonSurfaceReader(toolchain, processRunner),
    new GoSurfaceReader(toolchain, processRunner),
  ];

  beforeAll(async () => {
    const directory = join(scratchRoot, 'build');
    cpSync(fixture, directory, { recursive: true });
    const outcome = await runCli(directory, ['build', '--skip-tests']);
    if (outcome.exitCode !== 0) {
      throw new Error(`stainlex build failed: ${outcome.output}`);
    }
  }, testTimeoutMs);

  it(
    'matches the sidecar to the reader symbols',
    async () => {
      for (const reader of readers) {
        const sdkDirectory = join(outputRoot, reader.target);
        const recorded = Object.keys(
          JSON.parse(
            readFileSync(join(sdkDirectory, surfacePositionsFilePath), 'utf8'),
          ) as ISurfacePositionsFile,
        );
        const surface = await reader.read(sdkDirectory);
        const paths = surface.symbols.map(({ path }) => path);

        expect(recorded.length).toBeGreaterThan(0);
        expect(recorded.filter((path) => !paths.includes(path))).toEqual([]);
        expect(
          surface.symbols
            .filter(({ path }) => /(^|\.)(Pet|PetStatus|PetCreate|Owner|PetListParams)$/.test(path))
            .filter(({ position }) => position === null)
            .map(({ path }) => `${reader.target}:${path}`),
        ).toEqual([]);
      }
    },
    testTimeoutMs,
  );
});

/** Whether `go` is on the path, which the Go baseline compile check runs. */
const isGoInstalled = spawnSync('go', ['version'], { encoding: 'utf8' }).status === 0;

/** With `STAINLEX_E2E_TOOLCHAINS=1` a missing Go fails the suite instead of skipping the run. */
const isGoRequired = env.STAINLEX_E2E_TOOLCHAINS === '1';

describe('U-18: diff --breaking on a Go SDK', () => {
  const onlyGo = (text: string): string =>
    replaceOnce(
      text,
      [
        '  typescript:',
        '    package_name: acme-pets-api',
        '    edition: typescript.2025-10-10',
        '  python:',
        '    package_name: acme_pets_api',
        '    edition: python.2025-11-20',
        '',
      ].join('\n'),
      '',
    );

  it.skipIf(!isGoInstalled && !isGoRequired)(
    'reports a removed Go field and runs the baseline compile check of the Go SDK',
    async () => {
      const removedAge = cases.find(({ name }) => name === '10c');
      if (removedAge === undefined) {
        throw new Error('the 10c case is missing');
      }
      const { exitCode, report } = await runCase(
        { ...removedAge, name: '10c-go', baseEdits: { 'stainlex.yml': onlyGo } },
        ['--breaking'],
      );

      expect(exitCode).toBe(1);
      expect(report.targets).toEqual([
        {
          target: 'go',
          changes: [
            expect.objectContaining({ kind: 'removed', path: 'Pet#Age', verdict: 'breaking' }),
          ],
        },
      ]);
      expect(
        report.baselines.map(({ target, checkedFiles }) => [target, checkedFiles.length > 0]),
      ).toEqual([['go', true]]);
      expect(report.diagnostics.map(({ code }) => code)).toEqual(['Breaking/SurfaceChanged']);
    },
    testTimeoutMs,
  );
});
