import type { IConformanceBuildVariant, IConformanceDriver } from '@stainlex/writer-kit';

import { ConformanceBuildVariantUnknownException } from '../exceptions/conformance-build-variant-unknown.exception.js';
import { ConformanceDriverMissingException } from '../exceptions/conformance-driver-missing.exception.js';
import type { IDriverBuildStaging } from '../interfaces/i-driver-build-staging.js';

/**
 * Finds each dependency target of a driver, with the build variant it is built under, so a run
 * fails before anything is built when a dependency cannot be staged (D177).
 *
 * @param drivers - every driver the runner knows.
 * @param driver - the dependent driver.
 * @param buildVariant - the dependent driver's selected build variant.
 * @returns one staging per name in `driver.dependencyTargets`, in its order; empty when it has none.
 * @throws ConformanceDriverMissingException when a dependency target has no driver.
 * @throws ConformanceBuildVariantUnknownException when a dependency's driver has no build variant
 *   named like the selected one.
 */
export function resolveDependencyStagings(
  drivers: readonly IConformanceDriver[],
  driver: IConformanceDriver,
  buildVariant: IConformanceBuildVariant,
): IDriverBuildStaging[] {
  return (driver.dependencyTargets ?? []).map((dependencyTarget) => {
    const dependencyDriver = drivers.find((candidate) => candidate.target === dependencyTarget);
    if (dependencyDriver === undefined) {
      throw new ConformanceDriverMissingException(
        dependencyTarget,
        drivers.map((candidate) => candidate.target),
      );
    }
    const dependencyVariant = dependencyDriver.buildVariants.find(
      ({ name }) => name === buildVariant.name,
    );
    if (dependencyVariant === undefined) {
      throw new ConformanceBuildVariantUnknownException(
        dependencyTarget,
        buildVariant.name,
        dependencyDriver.buildVariants.map(({ name }) => name),
      );
    }
    return { driver: dependencyDriver, buildVariant: dependencyVariant };
  });
}
