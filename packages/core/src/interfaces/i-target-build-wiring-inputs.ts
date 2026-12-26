import type { SpecPointerService } from '@stainlex/openapi';
import type { ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import type { IClock } from '@stainlex/writer-kit';

import type { ICheckEnvironmentListener } from './i-check-environment-listener.js';

/**
 * What the target-build wiring is given beyond the writers: the version every generated file names,
 * and the spec pointer service that the artefacts and the finding mapper locate spec nodes with.
 */
export interface ITargetBuildWiringInputs {
  /** The generator's version, named in every generated file's header. */
  generatorVersion: string;
  /** Locates a spec node from its JSON pointer. */
  specPointerService: SpecPointerService;
  /** Hears a Python check environment's wait for another build's lock (M18 task 1350). */
  checkEnvironmentListener: ICheckEnvironmentListener;
  /** The one time source, for the check of a project such as the docs site (M20 task 1553). */
  clock: IClock;
  /** Every target's snippet source, in registry order, for SDKJSON (M8 task 720). */
  snippetSources: readonly ISdkJsonSnippetSource[];
}
