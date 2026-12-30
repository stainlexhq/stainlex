import type { IInitEmitInput } from '@stainlex/bootstrap';
import { type IJsonObject, isJsonObject, type ITransformConfig } from '@stainlex/config';
import { type DiagnosticCollector, PipelineStoppedException } from '@stainlex/diagnostics';
import type { ISpecDocument } from '@stainlex/openapi';

import type { IImportSpecGuessParts } from '../interfaces/i-import-spec-guess-parts.js';
import type { IImportSpecGuessRequest } from '../interfaces/i-import-spec-guess-request.js';

/**
 * Loads an import's spec and makes the F9 bootstrap guess for it (M19 design §4.2 step 3), for the
 * importers that merge their mapped keys over a guess: Fern, Speakeasy and Mintlify.
 *
 * @remarks
 * The same guess `stainlex init` makes (`InitCommandService.guessConfig`), with no assist provider,
 * so two runs over one spec give the same bytes (P3). The import's transforms are applied while the
 * spec loads, so the annotations and the guess see the spec the source's own tool saw.
 */
export class ImportSpecGuessService {
  /**
   * @param parts - the spec loader, the bootstrap services and the option-name check.
   */
  public constructor(private readonly parts: IImportSpecGuessParts) {}

  /**
   * Loads the spec.
   *
   * @param specPath - the spec, absolute.
   * @param transforms - the `openapi.transforms` entries the import produced, in order.
   * @param collector - receives the load's findings.
   * @returns the spec, or `null` when it is not valid OpenAPI or a Fatal stopped the load (the
   *   findings are in the collector).
   */
  public async load(
    specPath: string,
    transforms: readonly IJsonObject[],
    collector: DiagnosticCollector,
  ): Promise<ISpecDocument | null> {
    try {
      return await this.parts.specLoaderService.load(
        {
          specPaths: [specPath],
          allowRemoteRefs: false,
          readPaths: [],
          transforms: transforms.map((transform) => this.toTransformConfig(transform)),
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

  /**
   * Guesses the resources, methods, models, pagination, auth, environments and editions.
   *
   * @param request - the loaded spec, the organization name and the enabled targets.
   * @param collector - receives the guess's findings, such as `Name/Collision`.
   * @returns the guess, ready for `ImportedConfigMergeService`.
   */
  public guess(request: IImportSpecGuessRequest, collector: DiagnosticCollector): IInitEmitInput {
    const { document, positions } = request.spec;
    const { bootstrapModule } = this.parts;
    const organizationName =
      request.organizationName ?? this.parts.guessOrganizationName(document.info.title, collector);
    const resourceGuess = bootstrapModule.resourceGuessService.guess(document, positions);
    const methods = bootstrapModule.methodGuessService.nameMethods(resourceGuess, collector);
    return {
      organizationName,
      methods,
      models: bootstrapModule.modelGuessService.guessModels(document, methods, (className) =>
        request.targets.every((target) => this.parts.isModelNameFree(target, className)),
      ),
      pagination: bootstrapModule.paginationGuessService.guessPagination(document, methods),
      auth: bootstrapModule.authGuessService.guess(document, {
        org: organizationName,
        collector,
        positions,
        targets: request.targets,
        isClientOptionNameFree: (optionName, schemeNames) =>
          this.parts.isClientOptionNameFree(optionName, schemeNames),
      }),
      unspecifiedOperations: resourceGuess.unspecifiedOperations,
      assistProviders: [],
    };
  }

  /** One translated overlay action as the typed transform the loader runs. */
  private toTransformConfig(transform: IJsonObject): ITransformConfig {
    const { command, reason, args } = transform;
    const values: IJsonObject = isJsonObject(args) ? args : {};
    const readString = (key: string): string | undefined => {
      const value = values[key];
      return typeof value === 'string' ? value : undefined;
    };
    return {
      command: typeof command === 'string' ? command : undefined,
      reason: typeof reason === 'string' ? reason : undefined,
      args: {
        target: readString('target'),
        from: readString('from'),
        to: readString('to'),
        value: values.value,
      },
    };
  }
}
