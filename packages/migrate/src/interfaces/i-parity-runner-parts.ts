import type { GitRepositoryService } from '@stainlex/repo';
import type {
  BaselineCompileCheckService,
  IBaselineCheckLimits,
  ISurfaceReader,
  SurfaceDiffService,
} from '@stainlex/surface';
import type { IProcessRunner, IToolchain } from '@stainlex/writer-kit';

import type { IParityCheckEnvironmentLessor } from '../ports/parity-check-environment.port.js';
import type { WireComparisonService } from '../services/wire-comparison.service.js';
import type { WireRecordingService } from '../services/wire-recording.service.js';
import type { IParitySuite } from './i-parity-suite.js';

/**
 * The services `ParityRunnerService` runs the three parity checks with.
 */
export interface IParityRunnerParts {
  /** Resolves the baseline ref and writes its tree, in a fixture run. */
  gitRepositoryService: GitRepositoryService;
  /** Check 1's compile step (M6). */
  baselineCompileCheckService: BaselineCompileCheckService;
  /** The surface reader of every target that can be compared. */
  readers: readonly ISurfaceReader[];
  /** Check 2: diffs the baseline's public surface against the new SDK's. */
  surfaceDiffService: SurfaceDiffService;
  /** Check 1's run on the mock and check 3's recordings (task 630). */
  wireRecordingService: WireRecordingService;
  /** Check 3's comparison (output parity §5). */
  wireComparisonService: WireComparisonService;
  /** The Python check environment check 1's compile step type-checks in, never a pyright on `PATH`. */
  checkEnvironments: IParityCheckEnvironmentLessor;
  /** The compile and run commands of every target whose tests checks 1 and 3 can run. */
  suites: readonly IParitySuite[];
  /** Runs the Python import guard before each Python suite run. */
  processRunner: IProcessRunner;
  /** Finds the Python the import guard runs on. */
  toolchain: IToolchain;
  /** The time and output bounds of the import guard. */
  limits: IBaselineCheckLimits;
  /**
   * The caller's own `PYTHONPATH`, which each Python tree's import root is put ahead of; `null` when
   * it is not set.
   */
  inheritedPythonPath: string | null;
}
