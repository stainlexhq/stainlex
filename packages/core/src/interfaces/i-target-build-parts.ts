import type { ReleaseDoctorService } from '@stainlex/release';
import type { OutputFileWriterService } from '@stainlex/writer-kit';

import type { DependencyTargetService } from '../services/dependency-target.service.js';
import type { SdkJsonBuildService } from '../services/sdk-json-build.service.js';
import type { ShapeMemberService } from '../services/shape-member.service.js';
import type { TargetCheckService } from '../services/target-check.service.js';
import type { TargetFindingMapperService } from '../services/target-finding-mapper.service.js';
import type { UnsupportedSkipService } from '../services/unsupported-skip.service.js';
import type { IWriterArtefacts } from './i-writer-artefacts.js';

/**
 * The collaborators of the write-targets stage, grouped so the constructor stays within the
 * parameter cap.
 */
export interface ITargetBuildParts {
  /**
   * Every registered writer with the artefacts built from its language profile, in registry
   * order, which is the order targets are written in.
   */
  writerArtefacts: readonly IWriterArtefacts[];
  /** Swaps a target's files into its output path in one step. */
  outputFileWriterService: OutputFileWriterService;
  /** Runs a prepared target's checks: lint, the README blocks and test. */
  targetCheckService: TargetCheckService;
  /** The generator's version, named in every generated file's header. */
  generatorVersion: string;
  /** Maps each unwritable shape, warning and configuration error to a diagnostic at its spec node. */
  targetFindingMapperService: TargetFindingMapperService;
  /** Writes the release doctor beside a target's publish workflows (F39). */
  releaseDoctorService: ReleaseDoctorService;
  /** Finds the method, model or pagination scheme an unwritable shape belongs to (task 1313). */
  shapeMemberService: ShapeMemberService;
  /** Leaves out what a target cannot write yet under `build --skip-unsupported` (task 1313). */
  unsupportedSkipService: UnsupportedSkipService;
  /**
   * Makes a dependent target (the CLI) follow the target it is built on: its skips, its output path
   * and its release (M8 task 733).
   */
  dependencyTargetService: DependencyTargetService;
  /** Builds SDKJSON once per build for the writers that read it (M8 task 720, D172). */
  sdkJsonBuildService: SdkJsonBuildService;
}
