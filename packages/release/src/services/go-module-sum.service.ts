import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IProcessRunner, type IToolchain, ToolchainKind } from '@stainlex/writer-kit';

import { GoModuleDownloadFailedException } from '../exceptions/go-module-download-failed.exception.js';
import type { IGoModuleDownload } from '../interfaces/i-go-module-download.js';
import type { IGoRequirement } from '../interfaces/i-go-requirement.js';

/** How long Go may take: a module proxy fetches a new tag from its repository first. */
const downloadTimeoutMs = 300_000;

/** The most of Go's output that is kept. */
const outputLimitChars = 100_000;

/** The one form of a hash in `go.sum`. */
const hashPattern = /^h1:[A-Za-z0-9+/]+=*$/u;

/**
 * Reads the hashes of a released Go module through Go itself, which checks them against the public checksum database
 * (F38, M10 task 833; design §4.4). It is the one networked step of a CLI's release.
 */
export class GoModuleSumService {
  /**
   * @param toolchain - finds `go`.
   * @param runner - runs it.
   */
  constructor(
    private readonly toolchain: IToolchain,
    private readonly runner: IProcessRunner,
  ) {}

  /**
   * Reads one version's lines of `go.sum`.
   *
   * @param requirement - the module and its version.
   * @returns the line of its source, then of its `go.mod`.
   * @throws GoModuleDownloadFailedException when Go cannot load that version.
   * @throws ToolchainNotFoundException when Go is not installed.
   */
  async resolveSumLines({ path, version }: IGoRequirement): Promise<readonly string[]> {
    const moduleVersion = `${path}@${version}`;
    // Outside any module, so nothing around the checkout decides what Go reads.
    const cwd = await mkdtemp(join(tmpdir(), 'stainlex-go-sum-'));
    try {
      const { exitCode, spawnError, stderr, stdout, timedOut } = await this.runner.run({
        command: this.toolchain.resolve(ToolchainKind.go),
        args: ['mod', 'download', '-json', moduleVersion],
        cwd,
        environment: { GOWORK: 'off' },
        timeoutMs: downloadTimeoutMs,
        outputLimitChars,
        isEnvironmentIsolated: false,
      });
      const download = this.parseDownload(stdout);
      const { GoModSum: goModSum = '', Sum: sum = '' } = download;
      if (exitCode === 0 && hashPattern.test(sum) && hashPattern.test(goModSum)) {
        return [`${path} ${version} ${sum}`, `${path} ${version}/go.mod ${goModSum}`];
      }
      const reasons = [timedOut ? 'it took too long' : '', spawnError, download.Error, stderr];
      const reason = reasons.find((text) => (text ?? '').trim() !== '') ?? 'it printed no hashes';
      throw new GoModuleDownloadFailedException(moduleVersion, reason.trim().replace(/\.$/u, ''));
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  /** Reads Go's answer; output that is no JSON says nothing. */
  private parseDownload(stdout: string): IGoModuleDownload {
    try {
      return JSON.parse(stdout) as IGoModuleDownload;
    } catch {
      return {};
    }
  }
}
