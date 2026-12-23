import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { stubSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { createStainlexCore } from '../core.module.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The fixture's workspace file with an output path for Python beside TypeScript's. */
const workspaceWithPython =
  '{"openapi_spec":"../openapi.yml","stainless_config":"../stainless.yml","targets":{"typescript":{"output_path":"../out/typescript"},"python":{"output_path":"../out/python"}}}';

/** The fixture's workspace file with an output path for Go beside TypeScript's. */
const workspaceWithGo =
  '{"openapi_spec":"../openapi.yml","stainless_config":"../stainless.yml","targets":{"typescript":{"output_path":"../out/typescript"},"go":{"output_path":"../out/go"}}}';

/**
 * Which targets `build` writes (ruling ON-22), through the real composition root. The Python writer is
 * shipped (task 520-P), so a TypeScript-and-Python config writes both; the Go writer is shipped (task
 * 520-G), so a TypeScript-and-Go config writes both. No registered writer is in preview any more; a
 * preview writer is left out of `shippedWriters` (`target-build.wiring.ts`), so it behaves as a target
 * with no writer.
 */
describe('which targets build writes', () => {
  // Its builds write Python (and Go) SDKs, whose checks run offline on the seeded caches (task 1350, P8).
  // Created after the stub, so the core's check environments go to the stubbed temp cache directory.
  let core: IStainlexCore;

  beforeAll(() => {
    stubSeededCheckEnvironment();
    core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-preview-target-'));

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('writes TypeScript and Python, with no Config/NotYetHonoured for Python (520-P)', async () => {
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(
      configPath,
      `${readFileSync(configPath, 'utf8').trimEnd()}\n  python: { package_name: acme }\n`,
    );
    writeFileSync(join(directory, '.stainless/workspace.json'), workspaceWithPython);

    const outcome = await core.build({
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });

    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript', 'python']);
    expect(outcome.failedTargets).toEqual([]);
    expect(outcome.error).toBeNull();
    expect(
      outcome.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([]);
    expect(
      outcome.diagnostics.filter(({ target }) => target === 'python').map(({ code }) => code),
    ).not.toContain('Config/NotYetHonoured');
    expect(outcome.isFailing).toBe(false);
  });

  it('writes TypeScript and Go, with no Config/NotYetHonoured for Go (520-G)', async () => {
    const goDirectory = join(directory, 'go');
    cpSync(fixtureDirectory, goDirectory, { recursive: true });
    const configPath = join(goDirectory, 'stainless.yml');
    writeFileSync(
      configPath,
      `${readFileSync(configPath, 'utf8').trimEnd()}\n  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go, enable_v2: true } }\n`,
    );
    writeFileSync(join(goDirectory, '.stainless/workspace.json'), workspaceWithGo);

    const outcome = await core.build({
      startDirectory: goDirectory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });

    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript', 'go']);
    expect(outcome.failedTargets).toEqual([]);
    expect(
      outcome.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([]);
    expect(
      outcome.diagnostics.filter(({ target }) => target === 'go').map(({ code }) => code),
    ).not.toContain('Config/NotYetHonoured');
    expect(outcome.isFailing).toBe(false);
  });
});
