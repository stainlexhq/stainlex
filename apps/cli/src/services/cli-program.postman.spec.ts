import { cliResultSchemaVersion, type IStainlexCore } from '@stainlex/core';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  type IPostmanGenerateOutcome,
  type IPostmanGenerateRequest,
  PostmanConverterMissingException,
} from '@stainlex/postman';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { postmanResultSchema } from '../schemas/postman-result.schema.js';
import { resultSchema } from '../schemas/result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex postman generate` command line: its exit code, what it printed and the request core was given. */
interface IPostmanGenerateCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
  requests: IPostmanGenerateRequest[];
}

/** A function standing in for `IPostmanModule.generate`. */
type Generate = (request: IPostmanGenerateRequest) => Promise<IPostmanGenerateOutcome>;

const generatedOutcome: IPostmanGenerateOutcome = {
  files: [
    'postman/acme.postman_collection.json',
    'postman/acme.production.postman_environment.json',
  ],
  requestCount: 12,
  folderCount: 4,
  endpointsNotInSdk: 2,
  diagnostics: [],
  isFailing: false,
};

const specNotLoaded: IDiagnostic = {
  code: 'Config/OpenAPIReferenceInvalid',
  severity: DiagnosticSeverity.error,
  message: 'The spec is not valid YAML.',
  location: { spec: null, config: null, surface: null },
  target: null,
  fix: null,
};

/**
 * Runs `stainlex postman generate` against a core whose every method but `postman.generate` fails if called.
 *
 * @param args - the global flags, then the subcommand's own after `postman generate`.
 * @param generate - the use case.
 */
async function runGenerate(
  args: readonly string[],
  generate: Generate,
): Promise<IPostmanGenerateCliRun> {
  const failUncalled = (): never => {
    throw new Error('unexpected');
  };
  const requests: IPostmanGenerateRequest[] = [];
  const stainlexCore: IStainlexCore = {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: failUncalled,
    lint: failUncalled,
    transformSpec: failUncalled,
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    postman: {
      setUpConverter: failUncalled,
      push: failUncalled,
      generate: (request) => {
        requests.push(request);
        return generate(request);
      },
    },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', 'postman', 'generate', ...args], '/work');
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr, requests };
}

/** A use case that answers the generated outcome. */
const generating: Generate = () => Promise.resolve(generatedOutcome);

describe('stainlex postman generate (F49, task 1408)', () => {
  it('writes the collection and environments under --out', async () => {
    const { exitCode, stdout, requests } = await runGenerate(['--out', 'collections'], generating);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        buildSource: {
          startDirectory: '/work',
          configOverride: null,
          specOverrides: [],
          isVerbose: false,
          allowRemoteRefs: false,
        },
        outputDirectory: 'collections',
        isDryRun: false,
      },
    ]);
    expect(stdout).toBe(
      [
        'Wrote postman/acme.postman_collection.json',
        'Wrote postman/acme.production.postman_environment.json',
        '12 requests in 4 folders; 2 endpoints not in the SDK.',
        '',
      ].join('\n'),
    );
  });

  it('counts one request, folder and endpoint in the singular', async () => {
    const { stdout } = await runGenerate([], () =>
      Promise.resolve({
        ...generatedOutcome,
        requestCount: 1,
        folderCount: 1,
        endpointsNotInSdk: 1,
      }),
    );

    expect(stdout).toContain('1 request in 1 folder; 1 endpoint not in the SDK.\n');
  });

  it('lists and writes nothing with --dry-run', async () => {
    const { exitCode, stdout, requests } = await runGenerate(['--dry-run'], generating);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests[0]).toMatchObject({ outputDirectory: 'postman/', isDryRun: true });
    expect(stdout).toContain('Would write postman/acme.postman_collection.json\n');
    expect(stdout).not.toContain('Wrote');
  });

  it('prints the JSON document', async () => {
    const { exitCode, stdout } = await runGenerate(['--format', 'json'], generating);
    const report: unknown = JSON.parse(stdout);
    const ajv = new Ajv({ strict: false });

    expect(exitCode).toBe(ExitCode.success);
    expect(report).toEqual({
      schemaVersion: cliResultSchemaVersion,
      isFailing: false,
      files: generatedOutcome.files,
      requestCount: 12,
      folderCount: 4,
      endpointsNotInSdk: 2,
      diagnostics: [],
    });
    expect(ajv.compile(postmanResultSchema)(report)).toBe(true);
    expect(ajv.compile(resultSchema)(report)).toBe(true);
  });

  it('exits 1 when the spec does not load', async () => {
    const { exitCode, stdout } = await runGenerate([], () =>
      Promise.resolve({
        ...generatedOutcome,
        files: [],
        requestCount: 0,
        folderCount: 0,
        endpointsNotInSdk: 0,
        diagnostics: [specNotLoaded],
        isFailing: true,
      }),
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout).toContain('The spec is not valid YAML.');
    expect(stdout).not.toContain('requests in');
  });

  it('exits 2 with Postman/ConverterMissing and names postman setup', async () => {
    const converterMissing: Generate = () =>
      Promise.reject(
        new PostmanConverterMissingException(
          '/cache/postman-converter/6.4.6',
          'the converter directory has no marker for the pinned version.',
        ),
      );

    const { exitCode, stdout, stderr } = await runGenerate([], converterMissing);

    expect(exitCode).toBe(ExitCode.usage);
    expect(`${stdout}${stderr}`).toContain(
      'The Postman converter is not set up: the converter directory has no marker for the pinned version. Run `stainlex postman setup` once',
    );
  });
});
