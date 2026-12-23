import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { lintFixMaxConsecutiveFixes } from '../constants/lint-fix-max-consecutive-fixes.constant.js';
import { LintFixConfigIoException } from '../exceptions/lint-fix-config-io.exception.js';
import { LintFixNotConvergingException } from '../exceptions/lint-fix-not-converging.exception.js';
import { LintFixTargetNotConfigException } from '../exceptions/lint-fix-target-not-config.exception.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { ILintWithInputs } from '../interfaces/i-lint-with-inputs.js';
import { LintFixService } from './lint-fix.service.js';
import { AppendingConfigFixPatchService, createPatchedRun } from './lint-fix.spec-support.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The acme fixture's `readme` section: leaving it out raises the fixable `Config/DefaultApplied`. */
const readmeSection = [
  'readme:',
  '  example_requests:',
  '    default: { type: request, endpoint: post /accounts, params: { name: Jane } }',
  '',
].join('\n');

/** A Fatal-only code ignored beside a live one: fixable by removing the entry, comments kept. */
const ignoredSection = [
  'diagnostics:',
  '  ignored:',
  '    Endpoint/NotConfigured: true # the health check is internal',
  '    OpenAPISpecFatalError: true',
  '',
].join('\n');

/**
 * `lint --fix` (F42, M5c task 502) through the real composition root, on copies of the acme
 * fixture: a fixable diagnostic is fixed and not reported again, an unfixable one is untouched, and
 * no spec file is edited (F4 OM-4).
 */
describe('fixLint', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-lint-fix-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** Copies the fixture with an edited config; the request lints it at the strictest threshold. */
  function prepare(edit: (text: string) => string): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(configPath, edit(readFileSync(configPath, 'utf8')));
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.note,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }

  /** A file of a prepared copy, as text. */
  function read(request: IBuildRequest, file: string): string {
    return readFileSync(join(request.startDirectory, file), 'utf8');
  }

  it('fixes a fixable diagnostic in the config, and the re-lint no longer reports it', async () => {
    const request = prepare((text) => `# acme\n${replaceOnce(text, readmeSection, '')}`);
    const textBefore = read(request, 'stainless.yml');
    const specBefore = read(request, 'openapi.yml');
    const linted = await core.lint(request);
    expect(linted.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Config/DefaultApplied',
    );

    const fixed = await core.fixLint(request);

    expect(read(request, 'stainless.yml')).toBe(`${textBefore}readme: {}\n`);
    expect(fixed.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Config/DefaultApplied',
    );
    expect(read(request, 'openapi.yml')).toBe(specBefore);
  });

  it('leaves an unfixable diagnostic untouched, in the config and in the report', async () => {
    const request = prepare((text) => text);
    const textBefore = read(request, 'stainless.yml');
    const linted = await core.lint(request);
    const unfixable = linted.diagnostics.filter((diagnostic) => diagnostic.patch === undefined);
    expect(unfixable.map((diagnostic) => diagnostic.code)).toContain('Endpoint/NotConfigured');

    const fixed = await core.fixLint(request);

    expect(read(request, 'stainless.yml')).toBe(textBefore);
    expect(fixed).toEqual(linted);
  });

  it('applies several patches, keeps comments, and reports only what remains', async () => {
    const request = prepare((text) => `${replaceOnce(text, readmeSection, '')}${ignoredSection}`);

    const fixed = await core.fixLint(request);

    const textAfter = read(request, 'stainless.yml');
    expect(textAfter).toContain('# the health check is internal');
    expect(textAfter).not.toContain('OpenAPISpecFatalError');
    expect(textAfter).toMatch(/^readme: \{\}$/m);
    const codes = fixed.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).not.toContain('Config/DefaultApplied');
    expect(codes).not.toContain('Config/FatalNotSuppressible');
  });

  it('lists each patch it applied, in diagnostic order, and none when nothing changed', async () => {
    const request = prepare((text) => `${replaceOnce(text, readmeSection, '')}${ignoredSection}`);

    const fixed = await core.fixLint(request);
    const refixed = await core.fixLint(request);

    expect(fixed.appliedPatches).toEqual([
      {
        code: 'Config/FatalNotSuppressible',
        description: 'removed `diagnostics.ignored.OpenAPISpecFatalError`',
      },
      { code: 'Config/DefaultApplied', description: 'added `readme: {}`' },
    ]);
    expect(refixed.appliedPatches).toBeUndefined();
  });

  it('is idempotent: a second run changes nothing', async () => {
    const request = prepare((text) => replaceOnce(text, readmeSection, ''));
    await core.fixLint(request);
    const textAfterFirst = read(request, 'stainless.yml');

    await core.fixLint(request);

    expect(read(request, 'stainless.yml')).toBe(textAfterFirst);
  });

  it('keeps a CRLF config in CRLF, and leaves no temporary file beside it', async () => {
    const request = prepare((text) =>
      replaceOnce(text, readmeSection, '').replaceAll('\n', '\r\n'),
    );

    await core.fixLint(request);

    const textAfter = read(request, 'stainless.yml');
    expect(textAfter).toMatch(/readme: \{\}\r\n$/);
    expect(textAfter.replaceAll('\r\n', '')).not.toContain('\n');
    expect(readdirSync(request.startDirectory).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});

/**
 * The guards of `LintFixService`, on a fake lint run so each fault can be set up exactly.
 */
describe('LintFixService guards', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-lint-fix-guards-'));
  const rootDirectory = temporaryRoot.split('\\').join('/');
  const request: IBuildRequest = {
    startDirectory: temporaryRoot,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.note,
    isTestStepSkipped: false,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** A service whose lint is the one fake run, over the appending patch service. */
  function createService(file: string): LintFixService {
    const run = createPatchedRun(rootDirectory, file, `${rootDirectory}/${file}`);
    return new LintFixService({
      lint: (): Promise<ILintWithInputs> => Promise.resolve(run),
      configFixPatchService: new AppendingConfigFixPatchService(),
    });
  }

  it('refuses a patch aimed at a spec file, with nothing written', async () => {
    writeFileSync(join(temporaryRoot, 'openapi.yml'), 'openapi: 3.1.0\n');
    writeFileSync(join(temporaryRoot, 'stainless.yml'), 'organization: acme\n');
    const run = createPatchedRun(rootDirectory, 'openapi.yml', `${rootDirectory}/stainless.yml`);
    const service = new LintFixService({
      lint: (): Promise<ILintWithInputs> => Promise.resolve(run),
      configFixPatchService: new AppendingConfigFixPatchService(),
    });

    await expect(service.lintAndFix(request)).rejects.toBeInstanceOf(
      LintFixTargetNotConfigException,
    );

    expect(readFileSync(join(temporaryRoot, 'openapi.yml'), 'utf8')).toBe('openapi: 3.1.0\n');
    expect(readFileSync(join(temporaryRoot, 'stainless.yml'), 'utf8')).toBe('organization: acme\n');
  });

  it('maps an unreadable config to LintFixConfigIoException, naming the file', async () => {
    const service = createService('gone.yml');

    await expect(service.lintAndFix(request)).rejects.toThrow(LintFixConfigIoException);
    await expect(service.lintAndFix(request)).rejects.toThrow(/could not read gone\.yml/);
  });

  it('stops writing after the bound when a patch never settles, and starts again after', async () => {
    const configPath = join(temporaryRoot, 'loop.yml');
    writeFileSync(configPath, 'a: 1\n');
    const service = createService('loop.yml');

    for (let index = 0; index < lintFixMaxConsecutiveFixes; index += 1) {
      await service.lintAndFix(request);
    }
    await expect(service.lintAndFix(request)).rejects.toThrow(LintFixNotConvergingException);

    expect(readFileSync(configPath, 'utf8')).toBe(
      `a: 1\n${'# patched\n'.repeat(lintFixMaxConsecutiveFixes)}`,
    );
    await service.lintAndFix(request);
    expect(readFileSync(configPath, 'utf8').split('# patched').length - 1).toBe(
      lintFixMaxConsecutiveFixes + 1,
    );
  });
});
