import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IOutputFile,
  type ISdkTargetWriter,
  type ITargetCheckCommand,
  type ITargetInspection,
  type IToolCommand,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { cliTarget } from '../constants/cli-target.constant.js';
import type { CliShapeFinder } from './cli-shape-finder.service.js';
import type { CliLanguageProfile } from './cli.language-profile.js';
import type { CliSkeletonService } from './cli-skeleton.service.js';

/**
 * The CLI target's writer (F30; M8 task 713): a preview scaffold registered so `targets.cli` has a
 * writer, a language profile for its snippets and a row in the support matrix.
 *
 * @remarks
 * - `preview`: `build`, `lint` and `watch` leave the target as it was before the writer existed,
 *   one `Config/NotYetHonoured` Warning and nothing built (ruling ON-22). M10 moves it to `shipped`
 *   at its gate.
 * - It writes the walking skeleton's one command (`CliSkeletonService`, M8 task 728): M10 writes
 *   the real Go program (task 816). `CliShapeFinder` says what it cannot write (task 793).
 * - Core gives it the Go SDK's skips (M8 task 733), and the Go SDK's
 *   output path and release (`resolveDependencyOutputPath`, `dependencyReleases`).
 */
export class CliWriter implements ISdkTargetWriter {
  readonly target = cliTarget;

  readonly releaseState = TargetReleaseState.preview;

  readonly reservedTypeNames: readonly string[] = [];

  /** {@inheritDoc ITargetWriter.ownedPaths} `null`, as every SDK writer's. */
  readonly ownedPaths = null;

  /** None yet: M10 adds `go build` and `go vet` over the CLI with its check-only `go.work`. */
  readonly checkCommands: readonly ITargetCheckCommand[] = [];

  /** None: a CLI README holds shell commands, which no compiler checks. */
  readonly readmeCheckCommand: IToolCommand | null = null;

  /**
   * None: a CLI snippet is a shell command, which no compiler checks (M8 task 717, ruling below).
   */
  readonly snippetCheckCommand: IToolCommand | null = null;

  /**
   * @param languageProfile - the CLI's language profile, which writes its snippets.
   * @param cliShapeFinder - finds what the CLI cannot write.
   * @param cliSkeletonService - writes the one command the skeleton has.
   */
  constructor(
    readonly languageProfile: CliLanguageProfile,
    private readonly cliShapeFinder: CliShapeFinder,
    private readonly cliSkeletonService: CliSkeletonService,
  ) {}

  /** {@inheritDoc ITargetWriter.isSdkJsonNeeded} The CLI reads no SDKJSON. */
  isSdkJsonNeeded(): boolean {
    return false;
  }

  /** {@inheritDoc ITargetWriter.inspect} Through `CliShapeFinder` (M10 task 793). */
  inspect(model: ISdkModel): ITargetInspection {
    return this.cliShapeFinder.inspect(model);
  }

  /**
   * {@inheritDoc ITargetWriter.write} The skeleton's `go.mod` and `main.go`; M10 writes the real
   * program.
   */
  write(model: ISdkModel): Promise<readonly IOutputFile[]> {
    return Promise.resolve(this.cliSkeletonService.buildFiles(model));
  }

  /** {@inheritDoc ISdkTargetWriter.buildCheckConfigFiles} None until the CLI has checks. */
  buildCheckConfigFiles(_model: ISdkModel): readonly IOutputFile[] {
    return [];
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildSnippetCheckFiles} None: the CLI's snippets are not
   * compiled.
   */
  buildSnippetCheckFiles(_model: ISdkModel): readonly IOutputFile[] {
    return [];
  }
}
