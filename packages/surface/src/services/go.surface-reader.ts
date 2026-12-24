import { join, sep } from 'node:path';

import {
  goOfflineEnvironment,
  type IChildProcessOutcome,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { goBaselineTests } from '../constants/baseline-test-layouts.constant.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import type { IBaselineTestLayout } from '../interfaces/i-baseline-test-layout.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import { parseGoCheckFailures } from './parse-go-check-failures.js';
import { parseFailure } from './surface-script-failure.js';
import { applySurfacePositions } from './surface-positions.js';

/** The directory of the Go program, which ships beside `src/` and `dist/`, so both reach it the same way. */
const programDirectory = join(import.meta.dirname, '..', '..', 'readers', 'go');

/** The program's source files, in the order `go run` takes them: there is no `go.mod`, so each is named. */
const programFiles = ['main.go', 'model.go', 'typetext.go', 'declarations.go'];

/**
 * The environment `go run` gets on top of stainlex's own: offline (`goOfflineEnvironment`; the
 * program imports only the standard library), with `GOFLAGS=-mod=mod`.
 */
const goEnvironment: Readonly<Record<string, string>> = {
  ...goOfflineEnvironment,
  GOFLAGS: '-mod=mod',
};

/** How long the program may run, `go run` compiling it on a cold build cache included. */
const programTimeoutMs = 300_000;

/** The most characters of its JSON kept, far above any SDK's surface; a cut surface is refused. */
const outputLimitChars = 256 * 1024 * 1024;

/** The exit code the program gives a file it cannot read, with an `ISurfaceScriptFailure` on stderr. */
const unreadableExitCode = 1;

/**
 * Reads a Go SDK's public surface with a pinned, standard-library-only program (design §3.1.2), run
 * with `go run` through {@link IToolchain} and {@link IProcessRunner}.
 *
 * @remarks
 * The program parses the SDK's sources (`go/parser`) and never builds, imports or runs them, so it needs
 * no module download and works on any checkout. Packages are the module's directories, leaving out
 * `internal`, `vendor`, `testdata`, hidden directories, nested modules, `package main` files and
 * `_test.go` files. A symbol's path is its package's directory with `.` (`option.WithAPIKey`; the root
 * package has no prefix), a method or a field is joined to its type by `#` (`Client#Execute`). A
 * non-root package is also a `namespace` symbol.
 *
 * What it records: exported functions, methods of exported types (pointer receivers marked `(*)` in
 * the type text), struct fields (an embedded type as one field named after it, never flattened),
 * interface methods, constants with their value (an `iota` value with its position) and variables.
 * An interface's type text starts `sealed ` when an unexported method, its own or one of an embedded
 * interface of its package, makes it implementable only by its own package. Type text has no
 * parameter names. A field is optional when it is a `param.Opt[T]` (v2), a `param.Field[T]` (v1) whose `json` tag lacks `required`, or carries `omitempty`/`omitzero` in its `json`, `query`, `header` or `path` tag, and
 * nullable when its type is a pointer, slice, map, channel, function, interface, `any` or `error`
 * (a named type of the same package is followed, one of another package is not).
 *
 * Which files make the surface is decided as `go build` does for one fixed platform on every host:
 * linux/amd64, cgo off. A `_<goos>`/`_<goarch>` file name for another platform, or a `//go:build` line
 * not satisfied there (`ignore` never is), is left out, so the surface is the linux/amd64 one and an
 * API only another platform declares is not read; a custom build tag counts as unset. Two declarations
 * of one name that remain still raise `SurfaceUnreadable`, never one silently dropped.
 *
 * Type text is written with `go/printer`, whose output can differ between Go releases. So one run reads
 * a base and a head with one toolchain, and a diff never compares text written by two versions. The
 * committed golden hashes hold only for `goGoldenToolchainVersion`.
 */
export class GoSurfaceReader implements ISurfaceReader {
  readonly target = 'go';

  readonly baselineTests: IBaselineTestLayout = goBaselineTests;

  /**
   * @param toolchain - finds the `go` executable.
   * @param processRunner - runs the program as a child process.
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
   * @throws SurfaceExtractionException (as a rejection) when a Go file does not parse, the directory
   *   holds no Go package, two symbols share a path, or the program cannot run.
   * @throws ToolchainNotFoundException (as a rejection) when there is no Go.
   */
  async read(sdkDirectory: string): Promise<IPublicSurface> {
    // The `any` from `JSON.parse` is the program's own output: it is the surface model, written by it.
    const surface = JSON.parse(await this.readCanonicalJson(sdkDirectory)) as IPublicSurface;
    return applySurfacePositions(surface, sdkDirectory);
  }

  /**
   * Reads the surface as the program prints it: canonical JSON, with sorted keys, no spaces and one
   * trailing LF, so its hash is the same on every OS.
   *
   * @param sdkDirectory - the absolute path of the SDK's root directory.
   * @returns the JSON text.
   * @throws SurfaceExtractionException (as a rejection) as {@link GoSurfaceReader.read} does.
   */
  async readCanonicalJson(sdkDirectory: string): Promise<string> {
    const outcome = await this.processRunner.run({
      command: this.toolchain.resolve(ToolchainKind.go),
      // The trailing separator keeps `go run` from reading a directory named `x.go` as a source file.
      args: ['run', ...programFiles, `${sdkDirectory}${sep}`],
      cwd: programDirectory,
      environment: goEnvironment,
      timeoutMs: programTimeoutMs,
      outputLimitChars,
      isEnvironmentIsolated: false,
    });
    if (outcome.exitCode === 0 && !outcome.isOutputCut) {
      return outcome.stdout;
    }
    throw this.toException(sdkDirectory, outcome);
  }

  /**
   * Explains why the program gave no surface.
   *
   * @param sdkDirectory - the SDK's root directory.
   * @param outcome - how the program ended.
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
        `Cannot read the Go surface of ${sdkDirectory}: ${failure.message}`,
        reportedPaths,
      );
    }
    const reason =
      outcome.spawnError ??
      (outcome.timedOut ? `it ran past ${String(programTimeoutMs)} ms` : outcome.output.trim());
    return new SurfaceExtractionException(
      `Go could not read the surface of ${sdkDirectory}: ${reason}`,
      [sdkDirectory],
    );
  }

  /**
   * Reads `go vet` and `go test -run '^$'` output into the errors that name a test file.
   *
   * @param output - what the Go toolchain printed.
   * @returns the failures, in the order printed.
   */
  parseCheckFailures(output: string): IBaselineTestFailure[] {
    return parseGoCheckFailures(output);
  }
}
