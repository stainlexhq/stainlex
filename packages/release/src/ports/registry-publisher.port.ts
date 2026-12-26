import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRepositoryCheck } from '../interfaces/i-repository-check.js';

/**
 * Writes the files that publish one target's package to one registry, and names what the release
 * doctor must check for it (F39, M6 design §3.2.8).
 *
 * @remarks
 * One adapter per registry: npm (task 579), PyPI (580) and Go (581, tag-only). The build writes each
 * adapter's files with its target's output; the release doctor (582) gathers every adapter's checks.
 * An adapter reads the SDK model alone, never the raw config.
 */
export interface IRegistryPublisher {
  /** The registry, for example `npm`: the `registry` of the `IRegistryPublishingModel` it serves. */
  readonly registry: string;

  /**
   * Lists the publish workflow and script for this registry.
   *
   * @param model - the SDK model, whose target packages say where each package is published.
   * @returns the files, in path order; none when the model does not publish to this registry.
   */
  listFiles(model: ISdkModel): IOutputFile[];

  /**
   * Lists the secrets the release doctor checks before a release, for this registry.
   *
   * @param model - the SDK model.
   * @returns one check per secret the publish step reads; none under trusted publishing (OIDC) or
   *   when the model does not publish to this registry.
   */
  listDoctorChecks(model: ISdkModel): IDoctorCheck[];

  /**
   * Lists what a release needs in the repository besides its secrets. Absent when it needs nothing.
   *
   * @param model - the SDK model.
   * @returns one check per thing the build does not write.
   */
  listRepositoryChecks?(model: ISdkModel): IRepositoryCheck[];
}
