import { type DiagnosticCollector, PipelineStoppedException } from '@stainlex/diagnostics';

import type { ISpecDocument } from '@stainlex/openapi';

import { isSdkTargetWriter } from '@stainlex/writer-kit';

import type { IImportSpecGuess } from '../interfaces/i-import-spec-guess.js';
import type { IImportSpecGuessParts } from '../interfaces/i-import-spec-guess-parts.js';
import type { IImportSpecGuessRequest } from '../interfaces/i-import-spec-guess-request.js';
import type { IImportSpecLoadRequest } from '../interfaces/i-import-spec-load-request.js';

/**
 * Loads an import source's spec and makes the F9 bootstrap's guess for it, as `init` does, so the
 * importer can fill what the source never named (M19 design �4.2 step 3).
 *
 * @remarks
 * The guess uses no clock, randomness, network or model (P3). A spec that cannot be read is a
 * finding in the collector and `null`, as in `init`.
 */
export class ImportSpecGuessService {
  public constructor(private readonly parts: IImportSpecGuessParts) {}

  /**
   * Guesses the config of a spec.
   *
   * @param request - the spec, the organization, the targets and the transforms.
   * @param collector - receives the load's and the guess's findings.
   * @returns the loaded spec and the guess, or `null` when the spec did not load.
   */
  public async guess(
    request: IImportSpecGuessRequest,
    collector: DiagnosticCollector,
  ): Promise<IImportSpecGuess | null> {
    const spec = await this.loadSpec(request, collector);
    if (spec === null) {
      return null;
    }
    const { bootstrapModule, writers } = this.parts;
    const { document, positions } = spec;
    const organizationName = request.organizationName ?? document.info.title;
    const resourceGuess = bootstrapModule.resourceGuessService.guess(document, positions);
    const methods = bootstrapModule.methodGuessService.nameMethods(resourceGuess, collector);
    const enabledWriters = writers
      .filter(isSdkTargetWriter)
      .filter(({ target }) => request.targets.includes(target));
    return {
      spec,
      guess: {
        organizationName,
        methods,
        models: bootstrapModule.modelGuessService.guessModels(document, methods),
        pagination: bootstrapModule.paginationGuessService.guessPagination(document, methods),
        auth: bootstrapModule.authGuessService.guess(document, {
          org: organizationName,
          collector,
          positions,
          targets: request.targets,
          isClientOptionNameFree: (optionName, schemeNames) =>
            enabledWriters.every(({ languageProfile }) =>
              languageProfile.isClientOptionNameFree(optionName, schemeNames),
            ),
        }),
        unspecifiedOperations: resourceGuess.unspecifiedOperations,
        assistProviders: [],
      },
    };
  }

  /**
   * Loads the spec through the request's transforms.
   *
   * @param request - the spec and the transforms to apply.
   * @param collector - receives the load's findings.
   * @returns the spec, or `null` when it did not load.
   */
  public async loadSpec(
    request: IImportSpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<ISpecDocument | null> {
    try {
      return await this.parts.specLoaderService.load(
        {
          specPaths: [request.specPath],
          allowRemoteRefs: false,
          readPaths: [],
          transforms: request.transforms,
          configPositions: null,
        },
        collector,
      );
    } catch (error) {
      if (!(error instanceof PipelineStoppedException)) {
        throw error;
      }
      if (!collector.list().includes(error.diagnostic)) {
        collector.add(error.diagnostic);
      }
      return null;
    }
  }
}
