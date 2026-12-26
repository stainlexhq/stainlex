import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type IChildProcessOutcome,
  type IClock,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { GoModuleDownloadFailedException } from '../exceptions/go-module-download-failed.exception.js';
import { GoModuleUpgradeFailedException } from '../exceptions/go-module-upgrade-failed.exception.js';
import type { IGoRequirement } from '../interfaces/i-go-requirement.js';
import type { IRetryPacing } from '../interfaces/i-retry-pacing.js';

/** How long a new tag may take to reach the module proxy before the run gives up (ruling on I4). */
const proxyTimeLimitMs = 300_000;

/** How long the run waits before it asks the module proxy again. */
const proxyRetryDelayMs = 15_000;

/** How long one Go command on the module may take: it may download and build every dependency. */
const commandTimeoutMs = 600_000;

/** The most of Go's output that is kept. */
const outputLimitChars = 100_000;

/** How Go's lines on what it downloads start, which say nothing of a failure. */
const progressPrefix = 'go: downloading ';

/** The most of Go's output a message repeats: its first lines name the cause. */
const reasonLimitChars = 1_000;

/**
 * Raises one requirement of a Go module through Go itself, so the module gets everything the new version requires too, with
 * hashes checked against the public checksum database (F38, M10 task 833; ruling R70). It is the one networked step of a
 * CLI's release.
 *
 * @remarks
 * `go mod edit` sets the version, not `go get`: that one first loads the version the module requires now, and a new CLI
 * requires one that was never released.
 */
export class GoModuleUpgradeService {
  /**
   * @param toolchain - finds `go`.
   * @param runner - runs it.
   * @param clock - measures how long the module proxy has been asked.
   * @param pacing - waits between two questions, and logs them.
   */
  constructor(
    private readonly toolchain: IToolchain,
    private readonly runner: IProcessRunner,
    private readonly clock: IClock,
    private readonly pacing: IRetryPacing,
  ) {}

  /**
   * Raises the requirement in a module's `go.mod` and `go.sum`, then builds the module as a release does.
   *
   * @param moduleDirectory - a copy of the module with all its files, which is changed.
   * @param requirement - the module it requires, and the new version.
   * @returns once the module builds with both files as they are.
   * @throws GoModuleDownloadFailedException when Go cannot load that version, after five minutes of asking.
   * @throws GoModuleUpgradeFailedException when the module does not resolve or build with it.
   * @throws ToolchainNotFoundException when Go is not installed.
   */
  async upgrade(moduleDirectory: string, { path, version }: IGoRequirement): Promise<void> {
    const moduleVersion = `${path}@${version}`;
    await this.waitForVersion(moduleVersion);
    for (const goArguments of [
      ['mod', 'edit', `-require=${moduleVersion}`],
      ['mod', 'tidy'],
      ['build', '-mod=readonly', './...'],
    ]) {
      const outcome = await this.runGo(moduleDirectory, goArguments, commandTimeoutMs);
      if (outcome.exitCode !== 0) {
        throw new GoModuleUpgradeFailedException(
          moduleVersion,
          `go ${goArguments.join(' ')}`,
          this.describeFailure(outcome),
        );
      }
    }
  }

  /** Asks for the version until Go can load it: a tag that was just pushed may not be on the module proxy yet. */
  private async waitForVersion(moduleVersion: string): Promise<void> {
    const startedAt = this.clock.now().getTime();
    let elapsedMs = 0;
    for (let attempt = 1; ; attempt += 1) {
      const outcome = await this.downloadVersion(moduleVersion, proxyTimeLimitMs - elapsedMs);
      if (outcome.exitCode === 0) {
        return;
      }
      elapsedMs = this.clock.now().getTime() - startedAt;
      if (outcome.spawnError !== null || elapsedMs + proxyRetryDelayMs >= proxyTimeLimitMs) {
        const reason = this.describeFailure(outcome);
        throw new GoModuleDownloadFailedException(moduleVersion, attempt, reason);
      }
      this.pacing.report(
        `Go cannot load ${moduleVersion} yet (attempt ${String(attempt)}); asking again in ${String(proxyRetryDelayMs / 1000)} seconds, for 5 minutes at most.`,
      );
      await this.pacing.wait(proxyRetryDelayMs);
      elapsedMs += proxyRetryDelayMs;
    }
  }

  /** Asks Go once for the version, outside any module, so nothing around the checkout decides what Go reads. */
  private async downloadVersion(
    moduleVersion: string,
    timeoutMs: number,
  ): Promise<IChildProcessOutcome> {
    const directory = await mkdtemp(join(tmpdir(), 'stainlex-go-version-'));
    try {
      return await this.runGo(directory, ['mod', 'download', moduleVersion], timeoutMs);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** Runs one Go command, with no C compiler and no `go.work`, as a release's build runs. */
  private runGo(
    cwd: string,
    goArguments: readonly string[],
    timeoutMs: number,
  ): Promise<IChildProcessOutcome> {
    return this.runner.run({
      command: this.toolchain.resolve(ToolchainKind.go),
      args: goArguments,
      cwd,
      environment: { CGO_ENABLED: '0', GOWORK: 'off' },
      timeoutMs,
      outputLimitChars,
      isEnvironmentIsolated: false,
    });
  }

  /** What Go said, as the middle of a sentence on one line. */
  private describeFailure({ output, spawnError, timedOut }: IChildProcessOutcome): string {
    const printed = output
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith(progressPrefix))
      .join('; ');
    const reasons = [timedOut ? 'it took too long' : '', spawnError ?? '', printed];
    const reason = reasons.find((text) => text !== '') ?? 'nothing';
    return reason.slice(0, reasonLimitChars).replace(/\.$/u, '');
  }
}
