import { join } from 'node:path';

import {
  type IChildProcessOutcome,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { pythonBaselineTests } from '../constants/baseline-test-layouts.constant.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import type { IBaselineTestLayout } from '../interfaces/i-baseline-test-layout.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import { parseFailure } from './surface-script-failure.js';
import { parsePyrightCheckFailures } from './parse-pyright-check-failures.js';
import { applySurfacePositions } from './surface-positions.js';

/** The `ast` script, which ships beside `src/` and `dist/`, so both reach it the same way. */
const scriptPath = join(import.meta.dirname, '..', '..', 'readers', 'read_surface.py');

/** How long the script may run: it parses every module the SDK's public names reach. */
const scriptTimeoutMs = 120_000;

/** The most characters of its JSON kept, far above any SDK's surface; a cut surface is refused. */
const outputLimitChars = 256 * 1024 * 1024;

/** The exit code the script gives a file it cannot read, with an {@link ISurfaceScriptFailure} on stderr. */
const unreadableExitCode = 1;

/**
 * Reads a Python SDK's public surface with a pinned, dependency-free `ast` script (design §3.1.2),
 * run on the user's Python through {@link IToolchain} and {@link IProcessRunner}.
 *
 * @remarks
 * The SDK's sources are untrusted data, so Python runs isolated (`-I`: no current-directory or
 * environment search path, no user site) and is given the SDK directory only as an argument. The
 * script never imports or runs what it reads. Paths are `.`-joined module paths from the package
 * root (`types.Message`), members `#`-joined (`types.Message#role`), and a declaration several
 * names reach is listed once under the same alias rule as every reader (see {@link IPublicSurface}).
 * Python 3.9 or newer is needed.
 *
 * The type text is written with `ast.unparse`, whose output can differ between Python minors. So one run
 * reads a base and a head with one interpreter (the one {@link IToolchain} resolves), and a diff never
 * compares text written by two versions. The committed golden hashes hold only for
 * `pythonGoldenInterpreterVersion`, the uv-managed CPython the golden test resolves (ON-31).
 */
export class PythonSurfaceReader implements ISurfaceReader {
  readonly target = 'python';

  readonly baselineTests: IBaselineTestLayout = pythonBaselineTests;

  /**
   * @param toolchain - finds the Python executable.
   * @param processRunner - runs the script as a child process.
   */
  constructor(
    private readonly toolchain: IToolchain,
    private readonly processRunner: IProcessRunner,
  ) {}

  /**
   * Reads the public surface of the SDK in one directory.
   *
   * @param sdkDirectory - the absolute path of the SDK's root directory.
   * @returns the surface, its symbols sorted by ordinal path.
   * @throws SurfaceExtractionException (as a rejection) when a module does not parse, the directory
   *   holds no single package, two symbols share a path, or the script cannot run.
   * @throws ToolchainNotFoundException (as a rejection) when there is no Python.
   */
  async read(sdkDirectory: string): Promise<IPublicSurface> {
    // The `any` from `JSON.parse` is the script's own output: it is the surface model, written by it.
    const surface = JSON.parse(await this.readCanonicalJson(sdkDirectory)) as IPublicSurface;
    return applySurfacePositions(surface, sdkDirectory);
  }

  /**
   * Reads the surface as the script prints it: canonical JSON, with sorted keys, no spaces, ASCII
   * only and one trailing LF, so its hash is the same on every OS.
   *
   * @param sdkDirectory - the absolute path of the SDK's root directory.
   * @returns the JSON text.
   * @throws SurfaceExtractionException (as a rejection) as {@link PythonSurfaceReader.read} does.
   */
  async readCanonicalJson(sdkDirectory: string): Promise<string> {
    const outcome = await this.processRunner.run({
      command: this.toolchain.resolve(ToolchainKind.python),
      args: ['-I', scriptPath, sdkDirectory],
      cwd: join(scriptPath, '..'),
      environment: {},
      timeoutMs: scriptTimeoutMs,
      outputLimitChars,
      isEnvironmentIsolated: true,
    });
    if (outcome.exitCode === 0 && !outcome.isOutputCut) {
      return outcome.stdout;
    }
    throw this.toException(sdkDirectory, outcome);
  }

  /**
   * Explains why the script gave no surface.
   *
   * @param sdkDirectory - the SDK's root directory.
   * @param outcome - how the script ended.
   * @returns the exception; for an unreadable file it names that file.
   */
  private toException(
    sdkDirectory: string,
    outcome: IChildProcessOutcome,
  ): SurfaceExtractionException {
    const failure =
      outcome.exitCode === unreadableExitCode ? parseFailure(outcome.stderr) : undefined;
    if (failure !== undefined) {
      const reportedPaths =
        failure.path === '' ? [sdkDirectory] : [join(sdkDirectory, failure.path), sdkDirectory];
      return new SurfaceExtractionException(
        `Cannot read the Python surface of ${sdkDirectory}: ${failure.message}`,
        reportedPaths,
      );
    }
    const reason =
      outcome.spawnError ??
      (outcome.timedOut ? `it ran past ${String(scriptTimeoutMs)} ms` : outcome.output.trim());
    return new SurfaceExtractionException(
      `Python could not read the surface of ${sdkDirectory}: ${reason}`,
      [sdkDirectory],
    );
  }

  /**
   * Reads `pyright --outputjson` output into the errors that name a test file.
   *
   * @param output - what pyright printed.
   * @returns the failures, in the order printed.
   * @throws BaselineCheckOutputUnreadableException when the output is not a pyright report.
   */
  parseCheckFailures(output: string): IBaselineTestFailure[] {
    return parsePyrightCheckFailures(output);
  }
}
