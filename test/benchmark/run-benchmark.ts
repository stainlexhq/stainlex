// `pnpm benchmark`: measures `stainlex lint` on a config derived from Cloudflare's published OpenAPI
// spec, and `stainlex build` on the same config pruned of the methods the TypeScript writer cannot
// write yet. Each command runs three times; the result is the median. There is no pass/fail gate:
// the numbers go on wiki/07-implementation/phase-1/m1b-benchmark-v1.md.
//
// Run by Node directly, with its built-in type stripping, so it uses only erasable TypeScript and
// imports local runtime modules with their `.ts` extension. It needs the built CLI, which
// `pnpm benchmark` builds first, and the spec `pnpm benchmark:fetch` stored; it never fetches.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import referenceJson from './benchmark-reference.json' with { type: 'json' };
import { deriveMethods, writeBenchmarkConfig } from './derive-benchmark-config.ts';
import type { IBenchmarkCommandOutcome } from './interfaces/i-benchmark-command-outcome.js';
import type { IBenchmarkReference } from './interfaces/i-benchmark-reference.js';
import type { IBenchmarkReport } from './interfaces/i-benchmark-report.js';
import type { IBenchmarkSpec } from './interfaces/i-benchmark-spec.js';
import type { IBenchmarkSummary } from './interfaces/i-benchmark-summary.js';
import type { IDerivedMethod } from './interfaces/i-derived-method.js';
import type { IDiagnosticCount } from './interfaces/i-diagnostic-count.js';
import type { IMeasuredRun } from './interfaces/i-measured-run.js';
import type { IPrunedProject } from './interfaces/i-pruned-project.js';
import { measureCliRun } from './measure-cli.ts';
import { pruneUnwritableMethods } from './prune-benchmark-methods.ts';

const reference: IBenchmarkReference = referenceJson;
const benchmarkDirectory = fileURLToPath(new URL('./', import.meta.url));
const specPath = join(benchmarkDirectory, '.cache', reference.specCacheFile);
const scratchDirectory = join(benchmarkDirectory, '.tmp');

/** How many times each command is run; the result is the median of them. */
const measuredRunCount = 3;

/** How many times the methods are pruned before the benchmark gives up on a build that works. */
const maxPruneRounds = 5;

/**
 * The diagnostics that block a build and point at a spec node whose methods the harness prunes: a
 * shape the TypeScript writer cannot write yet, and a security requirement that names a scheme the
 * spec does not define (the generator reports both and refuses to build; it absorbs neither).
 */
const prunableCodes: readonly string[] = ['Unsupported/NotYetWritten', 'Security/SchemeNotFound'];

/**
 * Reads the cached spec, refusing a missing one or one whose SHA-256 is not the pinned one.
 *
 * @returns the spec's bytes.
 * @throws Error naming `pnpm benchmark:fetch` when the spec is missing or does not match.
 */
function readCachedSpec(): Buffer {
  if (!existsSync(specPath)) {
    throw new Error(
      `The benchmark spec is not cached at ${specPath}. Run pnpm benchmark:fetch once (it needs the network); the benchmark itself never fetches.`,
    );
  }
  const bytes = readFileSync(specPath);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== reference.specSha256) {
    throw new Error(
      `The cached benchmark spec has SHA-256 ${sha256}, not the pinned ${reference.specSha256}. Delete it and run pnpm benchmark:fetch.`,
    );
  }
  return bytes;
}

/**
 * Writes a project directory: the config declaring the methods and a workspace file pointing at
 * the cached spec, so the CLI reads the spec in place.
 *
 * @param projectName - the directory's name below the scratch directory.
 * @param methods - the methods the config declares.
 * @returns the project's path.
 */
function writeProject(projectName: string, methods: readonly IDerivedMethod[]): string {
  const projectPath = join(scratchDirectory, projectName);
  rmSync(projectPath, { recursive: true, force: true });
  mkdirSync(join(projectPath, '.stainlex'), { recursive: true });
  writeFileSync(join(projectPath, 'stainlex.yml'), writeBenchmarkConfig(methods));
  const workspaceFile = {
    openapi_spec: relative(join(projectPath, '.stainlex'), specPath).replaceAll('\\', '/'),
    stainless_config: '../stainlex.yml',
    targets: { typescript: { output_path: '../out' } },
  };
  writeFileSync(join(projectPath, '.stainlex', 'workspace.json'), JSON.stringify(workspaceFile));
  return projectPath;
}

/**
 * Says whether parsed JSON has the top level of a spec.
 *
 * @param value - the parsed spec.
 * @returns `true` when it has `paths` and `components` mappings.
 */
function isBenchmarkSpec(value: unknown): value is IBenchmarkSpec {
  return (
    typeof value === 'object' &&
    value !== null &&
    'paths' in value &&
    typeof value.paths === 'object' &&
    'components' in value &&
    typeof value.components === 'object'
  );
}

/**
 * Says whether parsed CLI output is a report.
 *
 * @param value - the parsed stdout.
 * @returns `true` when it has the fields the benchmark reads.
 */
function isBenchmarkReport(value: unknown): value is IBenchmarkReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'diagnostics' in value &&
    Array.isArray(value.diagnostics) &&
    'failedTargets' in value
  );
}

/**
 * Parses a run's stdout as the CLI's JSON report.
 *
 * @param run - the run.
 * @returns the report.
 * @throws Error showing the end of the output when stdout is not a report.
 */
function parseReport(run: IMeasuredRun): IBenchmarkReport {
  try {
    const parsed: unknown = JSON.parse(run.stdout);
    if (isBenchmarkReport(parsed)) {
      return parsed;
    }
  } catch {
    // Falls through to the error below, which shows what the CLI printed instead.
  }
  throw new Error(`The CLI printed no JSON report. It ended with:\n${run.output}`);
}

/**
 * Counts a report's diagnostics by code and severity.
 *
 * @param report - the report.
 * @returns one count per code and severity, in code order.
 */
function countDiagnostics(report: IBenchmarkReport): IDiagnosticCount[] {
  const counts = new Map<string, IDiagnosticCount>();
  for (const { code, severity } of report.diagnostics) {
    const key = `${code} ${severity}`;
    const counted = counts.get(key) ?? { code, severity, count: 0 };
    counts.set(key, { ...counted, count: counted.count + 1 });
  }
  return [...counts.values()].sort((a, b) =>
    `${a.code} ${a.severity}`.localeCompare(`${b.code} ${b.severity}`),
  );
}

/**
 * Lists the spec nodes the prunable diagnostics (`Unsupported/NotYetWritten`,
 * `Security/SchemeNotFound`) point at.
 *
 * @param report - the report.
 * @returns their JSON Pointers.
 */
function listUnwritablePointers(report: IBenchmarkReport): string[] {
  return report.diagnostics
    .filter((diagnostic) => prunableCodes.includes(diagnostic.code))
    .flatMap((diagnostic) => diagnostic.location.spec?.jsonPointer ?? []);
}

/**
 * Takes the median of numbers (the upper one of the middle pair for an even count).
 *
 * @param values - at least one number.
 * @returns the median.
 */
function median(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

/**
 * Runs a command the measured number of times and reduces the runs to one result.
 *
 * @param command - `lint` or `build`.
 * @param projectPath - the project to run it in.
 * @param methodCount - how many methods the project's config declares.
 * @returns the median wall time and peak memory, and the last run's diagnostics and report.
 */
async function benchmarkCommand(
  command: 'lint' | 'build',
  projectPath: string,
  methodCount: number,
): Promise<IBenchmarkCommandOutcome> {
  const firstRun = await measureCliRun(command, projectPath);
  const runs: IMeasuredRun[] = [firstRun];
  for (let run = 1; run < measuredRunCount; run += 1) {
    runs.push(await measureCliRun(command, projectPath));
  }
  // Every run's report is parsed, so a run that printed none fails here, not silently.
  const reports = runs.map((run) => parseReport(run));
  const report = reports[reports.length - 1] ?? parseReport(firstRun);
  return {
    result: {
      command,
      wallMs: median(runs.map((run) => run.wallMs)),
      maxRssKb: median(runs.map((run) => run.maxRssKb)),
      methodCount,
      diagnosticCounts: countDiagnostics(report),
    },
    report,
  };
}

/**
 * Prunes the methods until a lint of the pruned config reports no shape the writer cannot write.
 *
 * @param spec - the benchmark spec.
 * @param methods - every derived method.
 * @param firstPointers - the spec nodes the full config's lint flagged.
 * @returns the pruned methods and the project that declares them.
 * @throws Error when the writer still cannot write the pruned config after the allowed rounds.
 */
async function pruneUntilWritable(
  spec: IBenchmarkSpec,
  methods: readonly IDerivedMethod[],
  firstPointers: readonly string[],
): Promise<IPrunedProject> {
  let pruned = [...methods];
  let pointers = firstPointers;
  for (let round = 0; round < maxPruneRounds; round += 1) {
    pruned = pruneUnwritableMethods(spec, pruned, pointers);
    const projectPath = writeProject('build', pruned);
    pointers = listUnwritablePointers(parseReport(await measureCliRun('lint', projectPath)));
    if (pointers.length === 0) {
      return { methods: pruned, projectPath };
    }
  }
  throw new Error(
    `The writer still cannot write ${String(pointers.length)} shapes after ${String(maxPruneRounds)} pruning rounds.`,
  );
}

/**
 * Runs the whole benchmark and prints the results as JSON, with the machine and the date.
 *
 * @throws Error when the spec is not cached or a command does not print a report.
 */
async function runBenchmark(): Promise<void> {
  const spec: unknown = JSON.parse(readCachedSpec().toString('utf8'));
  if (!isBenchmarkSpec(spec)) {
    throw new Error('The benchmark spec has no paths and components mappings.');
  }
  const methods = deriveMethods(spec);
  const lint = await benchmarkCommand('lint', writeProject('lint', methods), methods.length);
  const pruned = await pruneUntilWritable(spec, methods, listUnwritablePointers(lint.report));
  const build = await benchmarkCommand('build', pruned.projectPath, pruned.methods.length);
  const summary: IBenchmarkSummary = {
    date: new Date().toISOString().slice(0, 10),
    machine: {
      os: `${platform()} ${release()}`,
      cpu: cpus()[0]?.model ?? 'unknown',
      node: process.version,
    },
    runsPerCommand: measuredRunCount,
    results: [lint.result, build.result],
    buildFailedTargets: build.report.failedTargets,
  };
  writeFileSync(join(scratchDirectory, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
}

await runBenchmark();
