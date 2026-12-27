import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SnippetCheckOutputException } from '../exceptions/snippet-check-output.exception.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { ToolchainService } from './toolchain.service.js';

const model = await buildAcmeSdkModel();

/**
 * Says how a fake compiler run ended.
 *
 * @param exitCode - its exit code.
 * @param output - what it printed.
 */
function compilerOutcome(exitCode: number, output: string): IChildProcessOutcome {
  return {
    exitCode,
    signal: null,
    timedOut: false,
    spawnError: null,
    stdout: output,
    stderr: '',
    output,
    outputHead: output,
    outputChars: output.length,
    isOutputCut: false,
  };
}

describe('SnippetCheckService (F36, M8 task 717)', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
  const childProcessService = new ChildProcessService(new EnvService(), 1_000);
  const checkCommandRunnerService = new CheckCommandRunnerService(
    new TargetWriterRegistryService([typeScriptWriter]),
    childProcessService,
    new ToolchainService(new EnvService()),
    1_000,
  );
  const service = new SnippetCheckService(checkCommandRunnerService);
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-snippet-check-'));
  let configDirectory = '';
  let collector: DiagnosticCollector;
  let requests: IChildProcessRequest[] = [];

  beforeEach(() => {
    configDirectory = mkdtempSync(join(temporaryRoot, 'check-'));
    collector = new DiagnosticCollector(diagnosticCatalogue);
    requests = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Makes the one compiler run end as given, and records its request in `requests`.
   *
   * @param outcome - how it ends.
   */
  function fakeCompiler(outcome: IChildProcessOutcome): void {
    vi.spyOn(childProcessService, 'run').mockImplementation((request) => {
      requests.push(request);
      return Promise.resolve(outcome);
    });
  }

  /** Runs the check over the acme model's TypeScript snippets. */
  async function check(): Promise<void> {
    await service.check(
      {
        writer: typeScriptWriter,
        model,
        sdkPath: join(temporaryRoot, 'sdk'),
        configDirectory,
        resolveDependencyOutputPath: (target) => join(temporaryRoot, target),
      },
      collector,
    );
  }

  it('writes one unit per snippet into snippets/ and runs one tsc over them all, with the snippets tsconfig', async () => {
    fakeCompiler(compilerOutcome(0, ''));

    await check();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.cwd).toBe(configDirectory);
    expect(requests[0]?.args.slice(1)).toEqual([
      '--noEmit',
      '--pretty',
      'false',
      '-p',
      'tsconfig.snippets.json',
    ]);
    expect(existsSync(join(configDirectory, 'tsconfig.snippets.json'))).toBe(true);
    expect(
      readFileSync(join(configDirectory, 'snippets', 'accounts.retrieve.default.ts'), 'utf8'),
    ).toContain("import Acme from 'acme';");
    expect(collector.list()).toEqual([]);
  });

  it('raises one Snippet/TypeCheckFailed per failing snippet, naming its method', async () => {
    fakeCompiler(
      compilerOutcome(
        2,
        [
          "snippets/accounts.retrieve.default.ts(6,31): error TS2339: Property 'nope' does not exist on type 'Accounts'.",
          'snippets/accounts.list.default.ts(6,31): error TS2554: Expected 1 arguments, but got 0.',
          '',
        ].join('\r\n'),
      ),
    );

    await check();

    const failures = collector.list();
    expect(failures.map(({ code, severity, target }) => ({ code, severity, target }))).toEqual([
      { code: 'Snippet/TypeCheckFailed', severity: 'error', target: 'typescript' },
      { code: 'Snippet/TypeCheckFailed', severity: 'error', target: 'typescript' },
    ]);
    expect(failures[0]?.message).toBe(
      "The typescript snippet for method accounts.retrieve (default) does not type-check: snippets/accounts.retrieve.default.ts(6,31): error TS2339: Property 'nope' does not exist on type 'Accounts'.",
    );
    expect(failures[1]?.message).toContain('method accounts.list (default)');
    expect(failures[0]?.fix).not.toBeNull();
  });

  it('names a Go or Python unit by its stem and strips the machine directory', async () => {
    fakeCompiler(
      compilerOutcome(
        1,
        [
          '# stainlex.invalid/snippets/snippets/accounts.create.custom-2',
          'C:\\tmp\\check-1\\snippets\\accounts.create.custom-2.py:5:3 - error: Argument missing',
          'snippets\\accounts.list.default\\main.go:7:2: undefined: x',
        ].join('\n'),
      ),
    );

    await check();

    expect(collector.list().map(({ message }) => message)).toEqual([
      'The typescript snippet for method accounts.create (custom-2) does not type-check: snippets\\accounts.create.custom-2.py:5:3 - error: Argument missing',
      'The typescript snippet for method accounts.list (default) does not type-check: snippets\\accounts.list.default\\main.go:7:2: undefined: x',
    ]);
  });

  it('names the first three errors of a snippet and counts the rest', async () => {
    const errorLine = "snippets/accounts.list.default.ts(3,1): error TS2304: Cannot find name 'x'.";
    fakeCompiler(compilerOutcome(2, Array.from({ length: 5 }, () => errorLine).join('\n')));

    await check();

    expect(collector.list()[0]?.message).toMatch(/TS2304.*TS2304.*TS2304[^]*, and 2 more\.$/);
  });

  it('throws on a failing run whose output names no snippet unit: an internal fault, never a dropped finding', async () => {
    fakeCompiler(
      compilerOutcome(
        1,
        "error TS5058: The specified path does not exist: 'tsconfig.snippets.json'.",
      ),
    );

    await expect(check()).rejects.toThrow(SnippetCheckOutputException);
  });

  it('joins the continuation lines of an error and cuts the check directory off the path', async () => {
    fakeCompiler(
      compilerOutcome(
        2,
        [
          `${configDirectory}/snippets/accounts.list.default.ts(3,1): error TS2345: Argument of type 'string' is not assignable.`,
          "  Type 'string' is not assignable to type 'number'.",
        ].join('\n'),
      ),
    );

    await check();

    expect(collector.list()[0]?.message).toBe(
      "The typescript snippet for method accounts.list (default) does not type-check: snippets/accounts.list.default.ts(3,1): error TS2345: Argument of type 'string' is not assignable. Type 'string' is not assignable to type 'number'.",
    );
  });
});
