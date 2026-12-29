import type { IStainlessConfig, ITargetOutputPath } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';
import type { ISdkModel } from '@stainlex/sdk-model';
import type { IDependencyRelease } from '@stainlex/writer-kit';

import type { ITargetModel } from './i-target-model.js';

/**
 * Everything the write-targets stage reads.
 */
export interface ITargetBuildInputs {
  /**
   * The SDK model: the only input of a target writer (architecture v2, goal 2) and of the
   * artefacts (package name, docs link, README example; G47-I3).
   */
  model: ISdkModel;
  /** The validated config, which the organisation files (`SECURITY.md`, `CODEOWNERS`) read (F34). */
  config: IStainlessConfig;
  /** The loaded spec, whose raw bytes become the SDK's bundled mock spec. */
  spec: ISpecDocument;
  /**
   * The broken references of the spec that nothing generated reads (D240), which the bundled mock spec
   * leaves out, so Prism starts.
   */
  unusedBrokenReferences: readonly string[];
  /** The targets this run writes: the config's enabled targets, narrowed by `build --target`. */
  enabledTargets: readonly string[];
  /**
   * Every target the config lists without `skip: true`, before `build --target` narrows them, so
   * what a target writes from every configured target (SDKJSON, M8 task 720) does not depend on
   * which targets the run selects (P3).
   */
  configuredTargets: readonly string[];
  /**
   * The targets whose writer found a shape it cannot write yet, already reported as
   * `Unsupported/NotYetWritten`: none is written, and each lands in `failedTargets` (design §3C).
   */
  blockedTargets: readonly string[];
  /**
   * The model each target that is not blocked writes, in place of `model`: under
   * `build --skip-unsupported`, a copy that leaves out the members it cannot write yet (task 1313).
   * A target not listed writes `model`.
   */
  targetModels: readonly ITargetModel[];
  /**
   * What the targets others are built on have released, by target (M10 task 833): the Go SDK, for the CLI. Absent
   * outside `build --integrate`, where no repository says it.
   */
  dependencyReleases?: ReadonlyMap<string, IDependencyRelease>;
  /** Where each target is written, from the workspace file. */
  targetOutputPaths: readonly ITargetOutputPath[];
  /**
   * Whether each target's test step is skipped (`build --skip-tests`): its lint step still runs, and
   * a `Build/TestsSkipped` Note is raised for each target built.
   */
  isTestStepSkipped: boolean;
  /**
   * Whether a target that is part of the user's own project (`ITargetWriter.projectCheck`, M20 task 1553)
   * is written and not checked: its output path is a scratch folder, which has none of the user's files,
   * or its dev server is about to show it. Absent is `false`.
   */
  isProjectCheckSkipped?: boolean;
  /**
   * Whether the package a target writes beside its SDK, such as the MCP server, is written and not checked
   * (`CheckWorkspaceService`, M9 task 765): conformance compiles it itself, and one side of a `diff` is
   * only read. Absent is `false`.
   */
  isWorkspaceCheckSkipped?: boolean;
  /**
   * Whether `build --offline` is on: each target's check environment is taken only from the cache,
   * and nothing is installed (M18 task 1350).
   */
  isOffline: boolean;
}
