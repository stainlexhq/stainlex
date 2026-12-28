import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import type {
  IChildOutcome,
  IDeterminismManifest,
  IFileHashes,
  IFixtureManifests,
  ITreeManifest,
} from './interfaces/i-determinism-manifest.ts';

/** The fixtures that must always be in a manifest, so a silently empty list cannot pass compare. */
export const requiredFixtureNames: readonly string[] = [
  'acme/m0',
  'acme/m1',
  'readme',
  'endpoints-30',
  'determinism/python',
  'determinism/go',
  'cli-acceptance',
  'init/petstore-swagger2',
  'postman/petstore-swagger2',
  'docs/petstore-v3',
  'openapi/petstore-v3',
  'mcp/petstore-v3',
];

/** The prefix of every conformance fixture's manifest key. */
export const conformanceFixturePrefix = 'conformance/';

/**
 * Describes a child process that did not finish cleanly, for an error message.
 *
 * @param run - the outcome.
 * @returns the reason, or an empty string when it finished (any exit status).
 */
function describeAbnormalEnd(run: IChildOutcome): string {
  if (run.errorMessage !== null) {
    return `the CLI did not finish: ${run.errorMessage}`;
  }
  if (run.signal !== null) {
    return `the CLI was ended by ${run.signal}`;
  }
  return '';
}

/**
 * Decides whether a fixture's `build --format json` run produced an SDK to hash, and where.
 *
 * @remarks
 * A non-zero exit is not a failed build: `readme` reports error-severity `Config/NotYetHonoured`
 * findings and still writes its SDK. A build is failed when the CLI did not finish (timeout, output
 * overflow, signal), printed no JSON result, reports a deliberate run-ending `error`, wrote other
 * targets than the fixture's, or lists any failed target.
 *
 * @param fixture - the fixture's name, for the message.
 * @param targets - the targets the run was to write, the hashed one last.
 * @param run - the finished CLI process.
 * @returns the hashed target's output path, relative to the fixture's working directory.
 * @throws Error naming the fixture and the reason.
 */
export function requireWrittenOutputPath(
  fixture: string,
  targets: readonly string[],
  run: IChildOutcome,
): string {
  const abnormal = describeAbnormalEnd(run);
  if (abnormal !== '') {
    throw new Error(`${fixture}: ${abnormal}.\n${run.stderr}`);
  }
  let report: IJsonReport;
  try {
    report = JSON.parse(run.stdout) as IJsonReport;
  } catch {
    throw new Error(`${fixture}: no JSON result (exit ${run.status}).\n${run.stdout}${run.stderr}`);
  }
  if (report.error !== null) {
    throw new Error(`${fixture}: the run ended with an error: ${JSON.stringify(report.error)}`);
  }
  const writtenNames = report.writtenTargets.map(({ target }) => target);
  const written = report.writtenTargets.at(-1);
  if (
    written === undefined ||
    writtenNames.join() !== targets.join() ||
    report.failedTargets.length > 0
  ) {
    throw new Error(
      `${fixture}: expected ${targets.join(', ')} written and none failed, got ` +
        `written=${writtenNames.join()} failed=${report.failedTargets.join(',')}.`,
    );
  }
  return written.outputPath;
}

/**
 * Checks the fixture list is the expected one: the fixed list (the TypeScript, Python, Go, CLI, `init`, Postman, docs, OpenAPI and MCP fixtures), plus at least one conformance fixture.
 *
 * @param names - the manifest keys about to be built.
 * @throws Error naming what is missing.
 */
export function requireExpectedFixtures(names: readonly string[]): void {
  const missing = requiredFixtureNames.filter((name) => !names.includes(name));
  if (missing.length > 0) {
    throw new Error(`The fixture list is missing: ${missing.join(', ')}.`);
  }
  if (!names.some((name) => name.startsWith(conformanceFixturePrefix))) {
    throw new Error('No conformance fixtures were found, so the manifest would be silently short.');
  }
}

/**
 * Tells whether a parsed value is a map of paths to digest strings.
 *
 * @param value - the parsed JSON.
 * @returns true when it is a non-null object whose values are all strings.
 */
function isFileHashes(value: unknown): value is IFileHashes {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((hash) => typeof hash === 'string')
  );
}

/**
 * Tells whether a parsed value is one fixture's tree manifest.
 *
 * @param value - the parsed JSON.
 * @returns true when it has a string `treeHash` and string-valued `files`.
 */
function isTreeManifest(value: unknown): value is ITreeManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'treeHash' in value &&
    typeof value.treeHash === 'string' &&
    'files' in value &&
    isFileHashes(value.files)
  );
}

/**
 * Tells whether a parsed value is a map of fixture names to tree manifests.
 *
 * @param value - the parsed JSON.
 * @returns true when it is a non-null object whose values are all tree manifests.
 */
function isFixtureManifests(value: unknown): value is IFixtureManifests {
  return typeof value === 'object' && value !== null && Object.values(value).every(isTreeManifest);
}

/**
 * Parses and shape-checks a `determinism-<os>.json` document.
 *
 * @param label - the file name, for the message.
 * @param text - the file's text.
 * @returns the manifest.
 * @throws Error naming the file when it is not JSON or not shaped as `IDeterminismManifest`.
 */
export function parseDeterminismManifest(label: string, text: string): IDeterminismManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label}: not valid JSON.`);
  }
  if (typeof parsed === 'object' && parsed !== null && 'fixtures' in parsed) {
    const { fixtures } = parsed;
    if (isFixtureManifests(fixtures)) {
      return { fixtures };
    }
  }
  throw new Error(
    `${label}: not a determinism manifest: expected { fixtures: { <name>: { treeHash, files } } } with string digests.`,
  );
}
