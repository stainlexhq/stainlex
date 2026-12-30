import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-init-targets-'));
const core = createStainlexCore({
  clock: { now: () => new Date(0) },
  random: { nextFloat: () => 0.5 },
});

/** A spec with one resource and the given `servers` lines, none for a spec that names no server. */
function renderSpec(serverLines: readonly string[]): string {
  return [
    'openapi: 3.0.3',
    'info: { title: Acme Payments, version: 1.0.0 }',
    ...serverLines,
    'paths:',
    '  /accounts/{account_id}:',
    '    get:',
    '      parameters: [{ name: account_id, in: path, required: true, schema: { type: string } }]',
    '      responses:',
    "        '200':",
    '          description: ok',
    "          content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } }",
    'components:',
    '  schemas:',
    '    Account: { type: object, properties: { id: { type: string } } }',
    '',
  ].join('\n');
}

function requestFor(startDirectory: string, targets: readonly string[]): IInitRequest {
  return {
    startDirectory,
    targets,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
    org: null,
    from: null,
    apiName: null,
    isDirtyAllowed: false,
  };
}

/** Runs `init` for the targets in a fresh project. */
async function initProject(
  targets: readonly string[],
  serverLines: readonly string[],
): Promise<{ directory: string; outcome: IInitOutcome; config: string }> {
  const directory = mkdtempSync(join(scratchDirectory, 'project-'));
  writeFileSync(join(directory, 'openapi.yml'), renderSpec(serverLines));
  const outcome = await core.init(requestFor(directory, targets));
  return { directory, outcome, config: readFileSync(join(directory, 'stainlex.yml'), 'utf8') };
}

function listErrors(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics
    .filter(
      ({ severity }) =>
        severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
    )
    .map(({ code, message }) => `${code}: ${message}`);
}

/** The Notes naming each key `init` guessed for a target. */
function listGuesses(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics
    .filter(({ code }) => code === 'Import/Guessed')
    .map(({ message }) => message.split(' ')[0] ?? '');
}

describe('init --target in a fresh project (task 738)', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('guesses the Python package name and names it in a Note', async () => {
    const { outcome, config } = await initProject(
      ['python'],
      ['servers: [{ url: https://api.acme.com }]'],
    );

    expect(listErrors(outcome.diagnostics)).toEqual([]);
    expect(outcome.isFailing).toBe(false);
    expect(config).toContain('package_name: acme_payments');
    expect(listGuesses(outcome.diagnostics)).toEqual(['targets.python.package_name']);
  });

  it('guesses the Go package name, module path and generator, V2, and names each in a Note', async () => {
    const { outcome, config } = await initProject(
      ['go'],
      ['servers: [{ url: https://api.acme.com }]'],
    );

    expect(listErrors(outcome.diagnostics)).toEqual([]);
    expect(config).toContain('package_name: acmepayments');
    expect(config).toContain('go_module_path_override: github.com/acme-payments/acme-payments-go');
    expect(config).toContain('enable_v2: true');
    expect(config).not.toContain('production_repo');
    expect(listGuesses(outcome.diagnostics).sort()).toEqual([
      'targets.go.options.go_module_path_override',
      'targets.go.package_name',
    ]);
    expect(outcome.diagnostics.map(({ code }) => code)).toContain('Init/GoVersionSet');
  });

  it('guesses the module path of the CLI, never its repository, so its first build is not stopped', async () => {
    const { directory, outcome, config } = await initProject(
      ['go', 'cli'],
      ['servers: [{ url: https://api.acme.com }]'],
    );

    expect(listErrors(outcome.diagnostics)).toEqual([]);
    expect(outcome.isFailing).toBe(false);
    expect(config).toContain('go_module_path_override: github.com/acme-payments/acme-payments-cli');
    expect(config).not.toContain('production_repo');
    expect(listGuesses(outcome.diagnostics)).toContain(
      'targets.cli.options.go_module_path_override',
    );
    const { diagnostics } = await core.lint(requestFor(directory, []));
    expect(listErrors(diagnostics)).toEqual([]);
  });

  it('reports a CLI with no module path once, by the finding that says what to set', async () => {
    const { directory, config } = await initProject(['go'], []);
    writeFileSync(
      join(directory, 'stainlex.yml'),
      config.replace('targets:\n', 'targets:\n  cli: { binary_name: acme }\n'),
    );

    const { diagnostics, isFailing } = await core.lint(requestFor(directory, []));

    expect(isFailing).toBe(true);
    expect(listErrors(diagnostics)).toEqual([
      expect.stringMatching(/^CLI.GoModuleUnresolved: .*set targets\.cli\.production_repo/u),
    ]);
  });

  it('guesses an environment when the spec names no server', async () => {
    const { outcome, config } = await initProject(['python', 'go'], []);

    expect(listErrors(outcome.diagnostics)).toEqual([]);
    expect(config).toContain('environments:\n  production: https://api.example.com\n');
    expect(listGuesses(outcome.diagnostics)).toContain('environments.production');
  });

  it('turns the x-codeSamples of the spec into snippets the config sets (user ruling N2)', async () => {
    const directory = mkdtempSync(join(scratchDirectory, 'samples-'));
    writeFileSync(
      join(directory, 'openapi.yml'),
      renderSpec([]).replace(
        '    get:\n',
        '    get:\n      x-codeSamples: [{ lang: TypeScript, source: await client.first() }]\n',
      ),
    );

    const outcome = await core.init(requestFor(directory, ['typescript']));

    expect(listErrors(outcome.diagnostics)).toEqual([]);
    const { document } = await core.transformSpec(requestFor(directory, []));
    expect(JSON.stringify(document)).toContain(
      '"x-stainless-snippets":{"typescript":"await client.first()"}',
    );
  });

  it('guesses nothing for TypeScript, which can do without an environment', async () => {
    const { outcome, config } = await initProject(['typescript'], []);

    expect(listGuesses(outcome.diagnostics)).toEqual([]);
    expect(config).not.toContain('environments:');
  });
});
