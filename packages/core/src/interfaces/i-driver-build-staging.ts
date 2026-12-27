import type { IConformanceBuildVariant, IConformanceDriver } from '@stainlex/writer-kit';

/**
 * One driver's share of a fixture's staged config (D177): the driver and the build variant its
 * overlay applies. The driver under test is one; each of its `dependencyTargets` resolves to another,
 * under the build variant named like the selected one.
 */
export interface IDriverBuildStaging {
  /** The driver, which owns its SDK folder and overlay default. */
  driver: IConformanceDriver;
  /** The build variant whose target options are overlaid. */
  buildVariant: IConformanceBuildVariant;
}
