import type { IConformanceBuildVariant, IConformanceDriver } from '@stainlex/writer-kit';

import type { IDriverBuildStaging } from './i-driver-build-staging.js';

/**
 * One build variant's share of a conformance run: the driver, the variant its fixtures are built
 * under, and the executable its scenarios run on (M5 task 402; unconfirmed name).
 */
export interface IBuildVariantRun {
  /** The target's driver. */
  driver: IConformanceDriver;
  /** The build variant, one of the driver's `buildVariants`. */
  buildVariant: IConformanceBuildVariant;
  /** The driver's dependency targets, staged beside its own SDK (`dependencyTargets`). */
  dependencies: readonly IDriverBuildStaging[];
  /** The runtime that runs the driver, or `null` for a built binary, which each fixture holds. */
  executable: string | null;
  /** Whether `--offline` is on (`IConformanceRequest.isOffline`). */
  isOffline: boolean;
}
