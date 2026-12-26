import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService, ToolchainService } from '@stainlex/core';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import type { IDocsSdkJson } from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import type { DocsSiteProblem } from '../../packages/targets/docs/src/interfaces/i-docs-site-problem.js';
import { buildEnvironment, isCi } from './docs-site-e2e-support.ts';
import {
  docsFixtureNames,
  type IDocsCliRun,
  type IDocsProject,
  readSdkJson,
  removeDocsProject,
  runDocsCli,
  sdkLanguages,
  stageDocsProject,
  toCliEnvironment,
} from './m20-docs-proof-support.ts';
import { listGeneratedSamples, sampleCompilers } from './m20-sample-compile-support.ts';

/**
 * M20 task 1565 (F36 acceptance 5): every sample of the docs site compiles against the SDK it is for, and every HTTP
 * sample parses. The SDKs and the site come from one real `stainlex build`, whose own checks must pass too; the
 * samples are then read back from the site's `sdk.json` and compiled again as a user's own project, so a check in the
 * build that looked at no sample cannot pass for one that looked at all of them.
 *
 * Only the samples stainlex generated are compiled (ruling R36).
 */

/** Three SDKs of a real API with their own checks. */
const buildTimeoutMs = 1_800_000;

/** One compiler run over every sample. */
const compileTimeoutMs = 900_000;

/** The HTTP samples: curl, which bash parses, and PowerShell. */
const httpSnippetKeys = ['http.curl', 'http.powershell'];

/**
 * The methods an SDK language has no sample for yet, which is what this spec cannot check: `sdk.json` says nothing of
 * them (found by this spec). A method that gains its sample needs no change here; one that loses it fails.
 */
const methodsWithoutSample: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> =
  {
    // A file to upload has no sample value in TypeScript and Python.
    typescript: {
      'petstore-v3': ['pets.upload_image'],
      honcho: ['workspaces.sessions.messages.upload'],
    },
    python: {
      'petstore-v3': ['pets.upload_image'],
      honcho: ['workspaces.sessions.messages.upload'],
    },
    // Go has none for a required list, enum or model.
    go: {
      'petstore-v3': ['pets.create', 'pets.update', 'pets.find_by_status', 'pets.find_by_tags'],
      spotify: ['search.query'],
      honcho: [
        'workspaces.search',
        'workspaces.peers.search',
        'workspaces.sessions.search',
        'workspaces.sessions.messages.create',
        'workspaces.sessions.peers.add',
        'workspaces.sessions.peers.set',
        'workspaces.sessions.peers.remove',
      ],
    },
  };

/** The samples of `sdk.json`, to break one. */
interface IBreakableSdkJson {
  /** Per snippet key, per method, per sample name. */
  readonly snippets: Record<string, Record<string, Record<string, { content: string }>>>;
}

/** Runs the site's own `verify.mjs` over the HTTP samples, as the build does. */
async function verifyHttpSamples(project: IDocsProject): Promise<DocsSiteProblem[]> {
  const bash = new ToolchainService(new EnvService()).resolve(ToolchainKind.bash);
  const stdout = await new Promise<string>((resolve) => {
    execFile(
      process.execPath,
      ['src/stainlex/verify.mjs', `--bash=${bash}`],
      { cwd: project.sitePath, env: buildEnvironment },
      (_error, output) => {
        resolve(output);
      },
    );
  });
  return stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as DocsSiteProblem);
}

describe.each(docsFixtureNames)('the samples of %s', (name) => {
  let project: IDocsProject;
  let run: IDocsCliRun;
  let sdk: IDocsSdkJson;

  beforeAll(async () => {
    project = stageDocsProject(name);
    run = await runDocsCli(project, ['build', '--skip-tests']);
    sdk = readSdkJson(project);
  }, buildTimeoutMs);

  afterAll(() => {
    removeDocsProject(project);
  });

  it('come from a build whose own checks pass', () => {
    expect(
      run.report.diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code, message }) => `${code}: ${message}`),
    ).toEqual([]);
    expect(run.report.writtenTargets.map(({ target }) => target)).toEqual([
      ...sdkLanguages,
      'docs',
      'openapi',
    ]);
    // No SDK was left unchecked. The one parser a machine may lack is PowerShell's.
    expect(
      run.report.diagnostics.filter(
        ({ code, message }) => code.startsWith('Toolchain/') && !message.includes('pwsh'),
      ),
    ).toEqual([]);
  });

  it.for(sdkLanguages)(
    'compile against the SDK: %s',
    { timeout: compileTimeoutMs },
    async (language, { annotate }) => {
      const samples = listGeneratedSamples(sdk, `${language}.default`);
      const sampled = new Set(samples.map(({ stainlessPath }) => stainlessPath));
      const unsampled = listGeneratedSamples(sdk, 'http.curl')
        .filter(({ stainlessPath }) => !sampled.has(stainlessPath))
        .map(({ stainlessPath }) =>
          stainlessPath.replace('(resource) ', '').replace(' > (method) ', '.'),
        );
      const known = methodsWithoutSample[language]?.[name] ?? [];
      expect(unsampled.filter((method) => !known.includes(method))).toEqual([]);
      await annotate(
        `${String(samples.length)} compiled; no sample to compile: ${unsampled.length === 0 ? 'none' : unsampled.join(', ')}`,
      );
      const directory = join(project.root, 'samples', language);
      mkdirSync(directory, { recursive: true });

      const errors = await sampleCompilers[language]?.({
        samples,
        sdkPath: join(project.directory, 'out', language),
        directory,
        environment: toCliEnvironment(project),
      });

      expect(errors).toEqual([]);
    },
  );

  it('parse: curl with bash, PowerShell with PowerShell 7 where the machine has it', async ({
    annotate,
  }) => {
    for (const key of httpSnippetKeys) {
      expect(listGeneratedSamples(sdk, key).length, key).toBeGreaterThan(10);
    }
    const parsed = await verifyHttpSamples(project);
    const missingTools = parsed.flatMap((problem) =>
      problem.kind === 'toolMissing' ? [problem.tool] : [],
    );
    expect(parsed.filter(({ kind }) => kind !== 'toolMissing')).toEqual([]);
    expect(missingTools.filter((tool) => tool !== 'pwsh' || isCi)).toEqual([]);
    // A parser the machine lacks is said to be missing, by the script and by the build (ruling R73).
    expect(
      run.report.diagnostics.filter(
        ({ code, message }) => code === 'Toolchain/NotFound' && message.includes('pwsh'),
      ),
    ).toHaveLength(missingTools.length);
    if (missingTools.length > 0) {
      await annotate('the PowerShell samples were not parsed: this machine has no pwsh');
    }

    // Control: each parser that ran does find a sample that does not parse.
    const sdkJsonPath = join(project.sitePath, 'src/stainlex/sdk.json');
    const text = readFileSync(sdkJsonPath, 'utf8');
    const broken = JSON.parse(text) as IBreakableSdkJson;
    for (const key of httpSnippetKeys) {
      const [set] = Object.values(broken.snippets[key] ?? {});
      if (set?.default !== undefined) {
        set.default.content += " '";
      }
    }
    writeFileSync(sdkJsonPath, JSON.stringify(broken));
    const found = await verifyHttpSamples(project);
    writeFileSync(sdkJsonPath, text);
    expect(found.filter(({ kind }) => kind === 'sampleInvalid')).toHaveLength(
      httpSnippetKeys.length - missingTools.length,
    );
  });
});
