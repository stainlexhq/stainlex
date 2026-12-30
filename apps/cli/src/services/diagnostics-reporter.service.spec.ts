import type { DiffReportService, IBuildOutcome } from '@stainlex/core';
import {
  DiagnosticSeverity,
  type DiagnosticJsonService,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { describe, expect, it, vi } from 'vitest';

import { processOutputStreams } from '../constants/process-output-streams.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { CapturingReporter } from './cli-program.spec-support.js';
import { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/** A diagnostic of `code` and `severity`, at no place. */
function diagnosticOf(code: string, severity: DiagnosticSeverity, index: number): IDiagnostic {
  return {
    code,
    severity,
    message: `${code} number ${String(index)}.`,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix: null,
  };
}

/** A build outcome that holds `diagnostics`, and nothing else. */
function outcomeOf(diagnostics: readonly IDiagnostic[]): IBuildOutcome {
  return { diagnostics, isFailing: false, writtenTargets: [], failedTargets: [], error: null };
}

/** Prints `outcome` under `pretty` and returns what reached stdout. */
function printPretty(outcome: IBuildOutcome, isVerbose: boolean): string {
  const reporter = new DiagnosticsReporterService(
    {} as DiagnosticJsonService,
    {} as DiffReportService,
    processOutputStreams,
  );
  const writeOut = vi.spyOn(reporter, 'writeOut').mockImplementation(() => undefined);
  reporter.reportOutcome(outcome, OutputFormat.pretty, ExitCode.success, {
    debug: false,
    verbose: isVerbose,
  });
  return writeOut.mock.calls.map(([text]) => text).join('');
}

const notConfiguredNotes = Array.from({ length: 85 }, (_, index) =>
  diagnosticOf('Endpoint/NotConfigured', DiagnosticSeverity.note, index),
);
const warning = diagnosticOf('Schema/MissingDescription', DiagnosticSeverity.warning, 0);

/** The error Node throws for an `import()` of a missing module; `url` is the missing file's, absent for a package. */
const moduleNotFound = (url: string | undefined): Error =>
  Object.assign(new Error(`Cannot find module '${url ?? 'left-pad'}'`), {
    code: 'ERR_MODULE_NOT_FOUND',
    ...(url === undefined ? {} : { url }),
  });

describe('DiagnosticsReporterService notes', () => {
  it('prints 85 NotConfigured notes as one line', () => {
    const output = printPretty(outcomeOf([warning, ...notConfiguredNotes]), false);

    expect(output).toContain(
      '85 endpoints are in the spec but not in the config (Endpoint/NotConfigured); `--verbose` lists them.',
    );
    expect(output).not.toContain('Endpoint/NotConfigured number');
    expect(output).toContain('warning Schema/MissingDescription');
    expect(output).toContain('86 diagnostic(s)');
  });

  it('lists them with --verbose', () => {
    const output = printPretty(outcomeOf(notConfiguredNotes), true);

    expect(output.match(/^note Endpoint\/NotConfigured/gm)).toHaveLength(85);
    expect(output).not.toContain('`--verbose` lists them');
  });

  it('groups a note code with no plural phrase as a generic line', () => {
    const notes = [0, 1, 2].map((index) =>
      diagnosticOf('Repo/KeepFileKept', DiagnosticSeverity.note, index),
    );

    const output = printPretty(outcomeOf(notes), false);

    expect(output).toContain('note Repo/KeepFileKept: 3 notes; `--verbose` lists them.');
  });

  it('prints a lone note, and repeated warnings, in full', () => {
    const lone = diagnosticOf('Config/DiscoveryStep', DiagnosticSeverity.note, 0);
    const output = printPretty(outcomeOf([lone, warning, warning]), false);

    expect(output).toContain('Config/DiscoveryStep number 0.');
    expect(output.match(/^warning Schema\/MissingDescription/gm)).toHaveLength(2);
  });

  it('prints an internal error, its stack included, without the credentials of a URL in it', () => {
    const reporter = new CapturingReporter();
    reporter.reportError(new TypeError('no route to https://bot:s3cret@h/a'), true);

    expect(reporter.stderr).toContain('internal error: no route to https://h/a');
    expect(reporter.stderr).not.toContain('s3cret');
  });

  it('says that stainlex was replaced when one of its own files is gone', () => {
    const reporter = new CapturingReporter();
    reporter.reportError(moduleNotFound(new URL('chunk-GONE.mjs', import.meta.url).href), false);

    expect(reporter.stderr).toBe(
      'error: stainlex was replaced while it was running. Restart it.\n',
    );
  });

  it.each([
    ['a file of the project', 'file:///project/dist/plugin.mjs'],
    ['a package, which has no address', undefined],
  ])('keeps the error of %s that is missing', (_what, url) => {
    const reporter = new CapturingReporter();
    reporter.reportError(moduleNotFound(url), false);

    expect(reporter.stderr).toContain('internal error: Cannot find module');
    expect(reporter.stderr).not.toContain('was replaced');
  });
});
