import type { IBootstrapModule } from '@stainlex/bootstrap';
import type { SpecLoaderService } from '@stainlex/openapi';
import type { ITargetWriter } from '@stainlex/writer-kit';

/**
 * The collaborators of `ImportSpecGuessService` (M19 design §4.2 step 3).
 */
export interface IImportSpecGuessParts {
  /** Reads the spec, applying the transforms. */
  specLoaderService: SpecLoaderService;
  /** The guesses `init` makes: resources, methods, models, pagination and auth. */
  bootstrapModule: IBootstrapModule;
  /** The registered writers, whose profiles refuse the option names their clients use. */
  writers: readonly ITargetWriter[];
}
