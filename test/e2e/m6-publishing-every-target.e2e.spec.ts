import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { startFakePypiIndex } from '../support/fake-pypi-index.mts';
import { replaceOnce } from '../support/replace-once.mjs';
import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runJson,
  runTool,
  testTimeoutMs,
} from './e2e-support.js';
import { publishToPypiFake } from './m7-releases-flow-publish.js';

/**
 * What F39 promises of **every** registry stainlex writes, on one config that publishes to all of them: npm, JSR and a
 * Docker registry from the TypeScript SDK and its MCP server, PyPI, a Go tag, and the CLI's GitHub release with its
 * Homebrew tap and its macOS signing. `m6-f39-publishing` proves each acceptance line on the registry it names.
 *
 * Nothing is published beyond this machine: PyPI is the fake of task 583.
 */
const scratchRoot = resolveSuiteScratchRoot('m6-publishing-every-target');
const acmeFixture = join(repositoryRoot, 'test/fixtures/acme/m0');
const hostedChecker = join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs');
const targets = ['typescript', 'python', 'go', 'cli'];

/** Every target stainlex writes, each publishing everywhere it can. */
const targetLines = [
  'typescript:',
  "    package_name: '@acme/sdk'",
  '    production_repo: acme/acme-node',
  "    publish: { npm: true, jsr: { package_name: '@acme/sdk', use_access_token: true } }",
  '    options: { mcp_server: { publish: { docker: acme/mcp } } }',
  '  python: { package_name: acme, publish: { pypi: true } }',
  '  go: { package_name: acme, production_repo: acme/acme-go }',
  '  cli:',
  '    production_repo: acme/acme-cli',
  '    publish: { homebrew: { tap_repo: acme/homebrew-tap }, macos: true }',
].join('\n');

/** The workflows that publish, by target. Go has none: its tag is the publication. */
const publishWorkflows: ReadonlyArray<readonly [target: string, file: string]> = [
  ['typescript', 'publish-npm.yml'],
  ['typescript', 'publish-jsr.yml'],
  ['typescript', 'docker-mcp.yml'],
  ['python', 'publish-pypi.yml'],
  ['cli', 'publish-release.yml'],
];

describe('publishing from every target (F39)', () => {
  const outputs = new Map<string, string>();

  /** Builds the config above with a `codeflow` line and returns the folder that holds each target's output. */
  async function buildEveryTarget(name: string, codeflow: string): Promise<string> {
    const project = copyFixture(acmeFixture, join(scratchRoot, name));
    const configPath = join(project, 'stainlex.yml');
    const config = replaceOnce(
      readFileSync(configPath, 'utf8'),
      'typescript: { package_name: acme }',
      targetLines,
    );
    writeFileSync(configPath, `${config}codeflow: ${codeflow}\n`);
    writeFileSync(
      join(project, '.stainlex/workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: Object.fromEntries(
          targets.map((target) => [target, { output_path: `../out/${target}` }]),
        ),
      }),
    );
    const { outcome } = await runJson(project, ['build', '--skip-tests'], testTimeoutMs * 2);
    if (outcome.exitCode !== 0) {
      throw new Error(`build of ${name} exited ${String(outcome.exitCode)}:\n${outcome.stdout}`);
    }
    return join(project, 'out');
  }

  /** The workflow files of one target's output. */
  const listWorkflows = (output: string, target: string): string[] => {
    const directory = join(output, target, '.github/workflows');
    return existsSync(directory) ? readdirSync(directory).sort() : [];
  };

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    outputs.set('on', await buildEveryTarget('on', '{ detect_breaking_changes: true }'));
    outputs.set('off', await buildEveryTarget('off', '{ publish_packages: false }'));
  }, testTimeoutMs * 4);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it.each(publishWorkflows)(
    'the %s workflow %s runs when a release is published, and by hand',
    (target, file) => {
      const text = readFileSync(
        join(outputs.get('on') ?? '', target, '.github/workflows', file),
        'utf8',
      );
      const { on } = parse(text) as { on: Readonly<Record<string, object | null>> };

      expect(on).toHaveProperty('workflow_dispatch');
      // The CLI's tag is pushed with its release, whose files GoReleaser adds.
      expect(on).toMatchObject(
        file === 'publish-release.yml'
          ? { push: { tags: ['v*'] } }
          : { release: { types: ['published'] } },
      );
    },
  );

  it('f39-acceptance-4: publish_packages: false leaves no publish job and no release doctor in any target', () => {
    const output = outputs.get('off') ?? '';
    const written = targets.flatMap((target) => listWorkflows(output, target));

    expect(written).toContain('ci.yml');
    expect(written.filter((file) => /publish|docker|release/u.test(file))).toEqual([]);
    expect(existsSync(join(output, 'cli/.goreleaser.yml'))).toBe(false);
    expect(existsSync(join(output, 'typescript/jsr.json'))).toBe(false);
  });

  it(
    'f39-acceptance-5: no workflow or script of any target names a hosted Stainless piece',
    async () => {
      for (const target of targets) {
        const root = join(outputs.get('on') ?? '', target);
        const outcome = await runTool(
          process.execPath,
          [hostedChecker, '--root', root, '--sdk-output'],
          repositoryRoot,
        );
        expect(outcome.exitCode, `${target}\n${outcome.output}`).toBe(0);
        const workflows = listWorkflows(outputs.get('on') ?? '', target);
        expect(workflows.length, target).toBeGreaterThan(0);
        for (const file of workflows) {
          const text = readFileSync(join(root, '.github/workflows', file), 'utf8');
          expect(text, `${target} ${file}`).not.toMatch(/STAINLESS|stainless\.com|stainless-/iu);
        }
      }
    },
    testTimeoutMs,
  );

  it(
    'a second PyPI publish of a version uploads nothing and succeeds',
    async () => {
      const index = await startFakePypiIndex();
      try {
        const sdk = join(outputs.get('on') ?? '', 'python');
        const first = await publishToPypiFake(sdk, scratchRoot, index);
        const second = await publishToPypiFake(sdk, scratchRoot, index);

        expect([first.exitCode, second.exitCode], second.output).toEqual([0, 0]);
        expect(index.files).toHaveLength(2);
        expect(index.requests.filter(({ method }) => method === 'POST')).toHaveLength(2);
      } finally {
        await index.stop();
      }
    },
    testTimeoutMs,
  );
});
