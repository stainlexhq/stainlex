import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createStainlexCore } from '@stainlex/core';
import { diagnosticCatalogue, DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { NodeHttpRequester } from '@stainlex/monitor';
import { FakeClock, LoopbackOnlyHttpRequester } from '@stainlex/monitor/test-support';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import type { IExplanationFile, IExplanationInput } from '../interfaces/i-explanation-file.js';
import type { IJsonReport } from '../interfaces/i-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const repositoryRoot = join(import.meta.dirname, '../../../..');
const explanationsDirectory = join(repositoryRoot, 'packages/diagnostics/explanations');

/** Each code that has an explanation: the path of its file without the extension. */
const codes = readdirSync(explanationsDirectory, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.yml'))
  .map((path) => path.replaceAll('\\', '/').slice(0, -'.yml'.length))
  .sort();

const catalogueCodes = diagnosticCatalogue.map(({ code }) => code);
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Reads the explanation of a code. */
function readExplanation(code: string): IExplanationFile {
  return parse(
    readFileSync(join(explanationsDirectory, `${code}.yml`), 'utf8'),
  ) as IExplanationFile;
}

/** Runs an example's command on its files in a new folder, over the real pipeline. */
async function runExample({ command, files }: IExplanationInput): Promise<readonly IDiagnostic[]> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-explanation-'));
  directories.push(directory);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
  const clock = new FakeClock(new Date('2027-01-01T10:00:00.000Z'));
  const reporter = new CapturingReporter();
  await new CliProgramService(
    () =>
      createStainlexCore({
        startDirectory: directory,
        clock,
        random: { nextFloat: () => 0.5 },
        monitorPartOverrides: {
          httpRequester: new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
        },
      }),
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', ...command.split(' '), '--format', 'json'], directory);
  expect(reporter.stderr).toBe('');
  return (JSON.parse(reporter.stdout) as Pick<IJsonReport, 'diagnostics'>).diagnostics;
}

/** The codes of the findings that are more than a note. */
function listSeriousCodes(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics
    .filter(({ severity }) => severity !== DiagnosticSeverity.note)
    .map(({ code }) => code);
}

/** Expects a text to hold every fixed part of a message, whose `…` stand for what differs from run to run. */
function expectMessage(text: string, message: string): void {
  for (const fixedPart of message.split('…')) {
    expect(text).toContain(fixedPart);
  }
}

describe('the explanations of diagnostics', () => {
  it.each(codes)('%s: is complete and names only codes that exist', (code) => {
    const explanation = readExplanation(code);
    const { whatHappened, causes, ignoring, related } = explanation;
    const text = [whatHappened, ...causes, ignoring, ...Object.values(related)].join(' ');

    expect(Object.keys(explanation)).toEqual([
      'whatHappened',
      'causes',
      'example',
      'ignoring',
      'related',
    ]);
    const unknownCodes = [code, ...Object.keys(related)].filter(
      (named) => !catalogueCodes.includes(named),
    );
    expect(unknownCodes).toEqual([]);
    expect(text.split(/\s+/u).length).toBeGreaterThanOrEqual(150);
  });

  it.each(codes)('%s: is raised by the broken example and not by the fixed one', async (code) => {
    const { broken, message, fixed, provenBy } = readExplanation(code).example;
    if (provenBy !== undefined) {
      const spec = readFileSync(join(repositoryRoot, provenBy), 'utf8');
      expect(spec).toContain(code);
      expectMessage(spec, message);
      return;
    }

    const findings = await runExample(broken);
    expectMessage(findings.find((finding) => finding.code === code)?.message ?? '', message);
    expect(listSeriousCodes(findings).filter((found) => found !== code)).toEqual([]);

    const fixedFindings = await runExample({
      command: fixed.command ?? broken.command,
      files: { ...broken.files, ...fixed.files },
    });
    expect(fixedFindings.map((finding) => finding.code)).not.toContain(code);
    expect(listSeriousCodes(fixedFindings)).toEqual([]);
  });
});
