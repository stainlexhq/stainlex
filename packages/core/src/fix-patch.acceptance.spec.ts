import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ConfigFixPatchService, KeyPathService } from '@stainlex/config';
import { FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import { YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from './core.module.js';
import type { IBuildRequest } from './interfaces/i-build-request.js';
import { replaceOnce } from '../../../test/support/replace-once.mjs';

const fixtureDirectory = fileURLToPath(new URL('../../../test/fixtures/acme/m0/', import.meta.url));

/** The acme fixture's `readme` section, which the first case leaves out. */
const readmeSection = [
  'readme:',
  '  example_requests:',
  '    default: { type: request, endpoint: post /accounts, params: { name: Jane } }',
  '',
].join('\n');

/**
 * Ignores of a Fatal-only code, beside one that still applies, each with a comment that must
 * survive the patch.
 */
const ignoredSection = [
  'diagnostics:',
  '  ignored:',
  '    Endpoint/NotConfigured: true # the health check is internal',
  '    OpenAPISpecFatalError: true',
  '',
].join('\n');

/** One round trip: the config text and the diagnostics before and after the patch. */
interface IRoundTrip {
  patched: IDiagnostic | undefined;
  before: readonly IDiagnostic[];
  after: readonly IDiagnostic[];
  textBefore: string;
  textAfter: string;
}

/**
 * F4 acceptance 6 (Beyond Stainless): a diagnostic's machine-applicable patch, applied to the config
 * and linted again, removes exactly that finding and changes nothing else. Runs `lint` through the
 * real composition root on copies of the acme fixture, so no toolchain is needed.
 */
describe('fix patch round trip', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const configFixPatchService = new ConfigFixPatchService(
    new KeyPathService(),
    new YamlEditService(),
  );
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-fix-patch-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Copies the acme fixture with an edited config.
   *
   * @returns a lint request for the copy, at the strictest threshold so nothing is filtered.
   */
  function prepareConfig(edit: (text: string) => string): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainlex.yml');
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

  /**
   * A diagnostic without its line and column, which an edit above it may shift: everything a user
   * reads, so an altered message or fix counts as a change.
   */
  function identify(diagnostic: IDiagnostic): string {
    const { spec, config } = diagnostic.location;
    return JSON.stringify([
      diagnostic.code,
      diagnostic.severity,
      diagnostic.message,
      spec?.jsonPointer,
      config?.keyPath,
      diagnostic.target,
      diagnostic.fix,
    ]);
  }

  /**
   * Lints, applies the one patch of `code` to the config, and lints again.
   *
   * @returns the config text before and after, and both runs' diagnostics.
   */
  async function applyPatchOf(request: IBuildRequest, code: string): Promise<IRoundTrip> {
    const configPath = join(request.startDirectory, 'stainlex.yml');
    const before = await core.lint(request);
    const [patched] = before.diagnostics.filter((diagnostic) => diagnostic.code === code);
    const textBefore = readFileSync(configPath, 'utf8');
    expect(patched?.location.config?.file).toMatch(/stainlex\.yml$/);
    expect(patched?.patch).toBeDefined();
    const textAfter = configFixPatchService.applyFixPatch(
      textBefore,
      patched?.patch ?? { operations: [] },
    );
    writeFileSync(configPath, textAfter);
    const after = await core.lint(request);
    return { patched, before: before.diagnostics, after: after.diagnostics, textBefore, textAfter };
  }

  it('f4-acceptance-6: the Config/DefaultApplied patch adds the section, and only that finding goes', async () => {
    const request = prepareConfig((text) => `# acme\n${replaceOnce(text, readmeSection, '')}`);

    const run = await applyPatchOf(request, 'Config/DefaultApplied');

    expect(run.textAfter).toBe(`${run.textBefore}readme: {}\n`);
    expect(run.after.map(identify)).toEqual(
      run.before.filter((diagnostic) => diagnostic !== run.patched).map(identify),
    );
  });

  it('f4-acceptance-6: the Config/FatalNotSuppressible patch removes the entry, and only that finding goes', async () => {
    const request = prepareConfig((text) => `${text}${ignoredSection}`);

    const run = await applyPatchOf(request, 'Config/FatalNotSuppressible');

    expect(run.textAfter).toBe(
      replaceOnce(run.textBefore, '    OpenAPISpecFatalError: true\n', ''),
    );
    expect(run.after.map(identify)).toEqual(
      run.before.filter((diagnostic) => diagnostic !== run.patched).map(identify),
    );
    expect(run.after.map((diagnostic) => diagnostic.code)).not.toContain('Endpoint/NotConfigured');
  });

  it('f4-acceptance-6: removing the only diagnostics.ignored entry leaves ignored: {}, which raises nothing new', async () => {
    const sole = ['diagnostics:', '  ignored:', '    OpenAPISpecFatalError: true', ''].join('\n');
    const soleAfter = ['diagnostics:', '  ignored: {}', ''].join('\n');
    const request = prepareConfig((text) => `${text}${sole}`);

    const run = await applyPatchOf(request, 'Config/FatalNotSuppressible');

    expect(run.textAfter).toBe(`${run.textBefore.slice(0, -sole.length)}${soleAfter}`);
    expect(run.after.map(identify)).toEqual(
      run.before.filter((diagnostic) => diagnostic !== run.patched).map(identify),
    );
  });
});
