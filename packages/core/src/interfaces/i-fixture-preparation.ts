import type { IConformanceBuildVariant, IConformanceDriver } from '@stainlex/writer-kit';

import type { IDriverBuildStaging } from './i-driver-build-staging.js';
import type { IFixtureDirectories } from './i-fixture-directories.js';

/**
 * One fixture to build and prepare for a driver under one build variant (M5 task 402; unconfirmed
 * name).
 */
export interface IFixturePreparation {
  /** The target's driver. */
  driver: IConformanceDriver;
  /** The build variant whose target options are overlaid on the fixture's config. */
  buildVariant: IConformanceBuildVariant;
  /** The driver's dependency targets, each overlaid and written beside the driver's own SDK. */
  dependencies: readonly IDriverBuildStaging[];
  /** The fixture's name. */
  fixture: string;
  /**
   * Where the fixture is read from, and the build variant's own directory it is built into,
   * `<built fixtures>/<target>-<buildVariant>/`.
   */
  directories: IFixtureDirectories;
  /**
   * Whether a scenario on the fixture holds a `notWritten` exception for the target under the build
   * variant, so a build its writer refuses is an outcome, not a fault (M5 task 401).
   */
  isRefusalExpected: boolean;
  /** Whether `--offline` is on (`IConformanceRequest.isOffline`). */
  isOffline: boolean;
}
