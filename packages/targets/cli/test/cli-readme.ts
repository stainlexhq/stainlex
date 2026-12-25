/**
 * Test support of the target-cli package (not shipped, not under `src/`): the README `build` writes for a
 * CLI. It lives outside `src/` because a target's source may not import the artefacts package.
 */
import { SpecPointerService } from '../../../openapi/src/index.js';
import type { ISdkModel } from '@stainlex/sdk-model';
import type { ILanguageProfile } from '@stainlex/writer-kit';

import { createArtefactsModule } from '../../../artefacts/src/index.js';

/**
 * Builds a CLI's README.
 *
 * @param languageProfile - the CLI's profile.
 * @param model - the SDK model.
 * @returns the text of `README.md`.
 */
export const buildCliReadme = (languageProfile: ILanguageProfile, model: ISdkModel): string =>
  createArtefactsModule(languageProfile, new SpecPointerService()).readmeFileService.build(model)
    .content;
