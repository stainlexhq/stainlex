import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IStainlessConfig } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createStubLanguageProfile } from '../../../writer-kit/src/services/language-profile.spec-support.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';
import { BreakingChangeWorkflowService } from './breaking-change-workflow.service.js';

const acmeFixture = await loadAcmeFixture();
const { model } = acmeFixture;
const workflowPath = '.github/workflows/detect-breaking-changes.yml';
const scriptPath = 'scripts/detect-breaking-changes';
const typescriptCompiler = fileURLToPath(
  new URL('../../../../node_modules/typescript/bin/tsc', import.meta.url),
).replaceAll('\\', '/');

/**
 * Builds a config that is the fixture's with `codeflow.detect_breaking_changes` set.
 *
 * @param detect - the key's value, or `undefined` for no `codeflow` section.
 */
function configWith(detect?: boolean): IStainlessConfig {
  return {
    ...acmeFixture.config,
    ...(detect === undefined ? {} : { codeflow: { detect_breaking_changes: detect } }),
  };
}

/**
 * Finds one built file's text.
 *
 * @param files - the built files.
 * @param path - the file's path.
 */
function contentAt(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not built`);
  }
  return file.content;
}

/**
 * Builds the files of one target with the key on.
 *
 * @param target - the writer's target name.
 * @param collector - receives the diagnostics the build raises.
 * @param isUv - whether a Python SDK is on uv, as the observed ones are, rather than on Rye.
 */
function buildFor(
  target: string,
  collector = new DiagnosticCollector(diagnosticCatalogue),
  isUv = true,
): readonly IOutputFile[] {
  const profile =
    target === 'typescript'
      ? createTypeScriptWriter().languageProfile
      : createStubLanguageProfile(target);
  return new BreakingChangeWorkflowService(profile).build(
    { ...model, pythonTarget: { target: 'python', productionRepo: null, useUv: isUv } },
    configWith(true),
    collector,
  );
}

/**
 * Parses the workflow of one target.
 *
 * @param target - the writer's target name.
 */
function parseWorkflow(target: string): ReturnType<typeof parse> {
  return parse(contentAt(buildFor(target), workflowPath));
}

const baseSha = `\${{ github.event.pull_request.base.sha }}`;

/** The step every language's job opens with: the fetch depth from the commit count. */
const fetchDepthStep = {
  name: 'Calculate fetch-depth',
  run: `echo "FETCH_DEPTH=$(expr \${{ github.event.pull_request.commits }} + 1)" >> $GITHUB_ENV\n`,
};

/** The checkout step, with the fetch depth the first step wrote. */
const checkoutStep = {
  uses: 'actions/checkout@v6',
  with: { 'fetch-depth': `\${{ env.FETCH_DEPTH }}` },
};

/** The last step: the base's own copy of the script, then the script with the base SHA. */
const detectStep = {
  name: 'Detect breaking changes',
  run: [
    "# Prefer the base commit's copy of the script, so a pull request that deletes whole",
    '# files and their tests is still caught. It is absent when the base predates it.',
    `git checkout "${baseSha}" -- scripts/detect-breaking-changes 2>/dev/null || true`,
    `bash ./scripts/detect-breaking-changes ${baseSha}`,
    '',
  ].join('\n'),
};

/**
 * Runs git in a directory with a fixed identity and no CRLF conversion.
 *
 * @param cwd - the repository.
 * @param args - the git arguments.
 * @returns git's trimmed output.
 */
function git(cwd: string, ...args: string[]): string {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  return execFileSync('git', [...identity, '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

describe('BreakingChangeWorkflowService', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-breaking-workflow-'));

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it.each([[undefined], [false]])('writes neither file when the key is %s', (detect) => {
    const service = new BreakingChangeWorkflowService(createTypeScriptWriter().languageProfile);

    expect(
      service.build(model, configWith(detect), new DiagnosticCollector(diagnosticCatalogue)),
    ).toEqual([]);
  });

  it('raises Config/NotYetHonoured, naming the key and target, and writes nothing, for a target with no compile check', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    expect(buildFor('java', collector)).toEqual([]);
    const [diagnostic] = collector.list();

    expect(collector.list()).toHaveLength(1);
    expect(diagnostic?.code).toBe('Config/NotYetHonoured');
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.warning);
    expect(diagnostic?.target).toBe('java');
    expect(diagnostic?.message).toMatch(/^codeflow\.detect_breaking_changes .*java target/u);
  });

  it('raises nothing for a supported target', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    buildFor('go', collector);

    expect(collector.list()).toEqual([]);
  });

  it('writes the observed job shape: pull requests into main and next, fetch depth, base SHA', () => {
    expect(buildFor('typescript').map((file) => file.path)).toEqual([workflowPath, scriptPath]);
    expect(parseWorkflow('typescript')).toMatchObject({
      name: 'CI',
      on: { pull_request: { branches: ['main', 'next'] } },
      jobs: {
        detect_breaking_changes: {
          name: 'detect-breaking-changes',
          'runs-on': 'ubuntu-latest',
          if: 'github.event.pull_request.head.repo.full_name == github.repository',
          steps: [
            fetchDepthStep,
            checkoutStep,
            { uses: 'actions/setup-node@v3', with: { 'node-version': '24' } },
            { name: 'Install dependencies', run: 'yarn install' },
            detectStep,
          ],
        },
      },
    });
  });

  it('python sets up uv 0.10.2 and syncs, then runs the shared steps', () => {
    expect(parseWorkflow('python')).toMatchObject({
      jobs: {
        detect_breaking_changes: {
          steps: [
            fetchDepthStep,
            checkoutStep,
            { uses: 'astral-sh/setup-uv@v5', with: { version: '0.10.2' } },
            { name: 'Install dependencies', run: 'uv sync --all-extras' },
            detectStep,
          ],
        },
      },
    });
  });

  it('a Python SDK on Rye is set up and checked by Rye, which holds its pyright', () => {
    const files = buildFor('python', undefined, false);
    const workflow = contentAt(files, workflowPath);

    expect(parse(workflow)).toMatchObject({
      jobs: {
        detect_breaking_changes: {
          steps: [
            fetchDepthStep,
            checkoutStep,
            { name: 'Install Rye' },
            { name: 'Install dependencies', run: 'rye sync --all-features' },
            detectStep,
          ],
        },
      },
    });
    expect(contentAt(files, scriptPath)).toContain('\nrye run python -m pyright\n');
    expect(workflow + contentAt(files, scriptPath)).not.toMatch(/\buv\b/u);
  });

  it('go sets up Go from go.mod and has no install step', () => {
    expect(parseWorkflow('go')).toMatchObject({
      jobs: {
        detect_breaking_changes: {
          steps: [
            fetchDepthStep,
            checkoutStep,
            { uses: 'actions/setup-go@v5', with: { 'go-version-file': './go.mod' } },
            detectStep,
          ],
        },
      },
    });
  });

  it.each(['typescript', 'python', 'go'])(
    '%s pins every action by a version tag, never @latest or @main, and uses no secret',
    (target) => {
      const text = contentAt(buildFor(target), workflowPath);
      const actions = [...text.matchAll(/uses: (\S+)/gu)].map((match) => match[1]);

      expect(actions.length).toBeGreaterThan(1);
      for (const action of actions) {
        expect(action).toMatch(/@v\d+$/u);
      }
      expect(text).not.toMatch(/@latest|@main|secrets\./u);
    },
  );

  it('the TypeScript script restores tests, guards its argument and runs scripts/lint', () => {
    expect(contentAt(buildFor('typescript'), scriptPath).split('\n')).toEqual([
      '#!/usr/bin/env bash',
      '',
      'set -e',
      '',
      'cd "$(dirname "$0")/.."',
      '',
      `base="\${1:?usage: scripts/detect-breaking-changes <base-sha>}"`,
      '',
      "# Restore the base commit's public-API tests over the current tree. The current source stays.",
      '# A path missing at the base is ignored.',
      `git checkout "$base" -- 'tests' 2>/dev/null || true`,
      '',
      '# Compile the restored tests against the current SDK and run none of them: a test that no',
      '# longer compiles is a breaking change.',
      'bash ./scripts/lint',
      '',
    ]);
  });

  it('python and go restore their own tests and run their own check', () => {
    const pythonScript = contentAt(buildFor('python'), scriptPath);
    const goScript = contentAt(buildFor('go'), scriptPath);

    expect(pythonScript).toContain(
      `git checkout "$base" -- 'tests/api_resources' 2>/dev/null || true`,
    );
    expect(pythonScript).toContain('\nuv run python -m pyright\n');
    expect(goScript).toContain(`git checkout "$base" -- '*_test.go' 2>/dev/null || true`);
    expect(goScript).toContain("\ngo vet ./...\ngo test -run '^$' ./...\n");
  });

  it('is byte-identical across runs, LF only, with a final newline', () => {
    const first = buildFor('typescript');

    expect(buildFor('typescript')).toEqual(first);
    for (const file of first) {
      expect(file.content).not.toContain('\r');
      expect(file.content.endsWith('\n')).toBe(true);
    }
  });

  it('the script, with nothing of GitHub, fails on a broken old test and passes on an added method, in the SDK toolchain', () => {
    const sdk = join(temporaryRoot, 'sdk');
    const write = (path: string, content: string): void => {
      mkdirSync(dirname(join(sdk, path)), { recursive: true });
      writeFileSync(join(sdk, path), content);
    };
    const tsconfig = {
      compilerOptions: { strict: true, noEmit: true, module: 'esnext', target: 'es2022' },
      include: ['src', 'tests'],
    };
    const createV1 = 'export function create(id: number): number {\n  return id;\n}\n';
    mkdirSync(sdk);
    git(sdk, 'init', '-q');
    write('tsconfig.json', JSON.stringify(tsconfig));
    write(
      'scripts/lint',
      `#!/usr/bin/env bash\nset -e\ncd "$(dirname "$0")/.."\nnode "${typescriptCompiler}" --noEmit -p tsconfig.json\n`,
    );
    write('src/index.ts', createV1);
    write('tests/create.test.ts', "import { create } from '../src/index';\n\ncreate(1);\n");
    write(scriptPath, contentAt(buildFor('typescript'), scriptPath));
    git(sdk, 'add', '-A');
    git(sdk, 'commit', '-q', '-m', 'base');
    const base = git(sdk, 'rev-parse', 'HEAD');
    const run = (): number | null =>
      spawnSync(
        'bash',
        [
          '-c',
          `unset "\${!GITHUB_@}"; if env | grep -q "^GITHUB_"; then exit 8; fi; exec bash ${scriptPath} ${base}`,
        ],
        { cwd: sdk, encoding: 'utf8' },
      ).status;

    // The tests are deleted and a method added: the base's tests come back and still compile.
    rmSync(join(sdk, 'tests'), { recursive: true });
    write('src/index.ts', `${createV1}export const list = (): number[] => [];\n`);
    expect(run()).toBe(0);

    // A required parameter changes type and the tests are deleted: the restored test breaks.
    rmSync(join(sdk, 'tests'), { recursive: true });
    write('src/index.ts', 'export function create(id: string): string {\n  return id;\n}\n');
    expect(run()).not.toBe(0);
  });
});
