import {
  type CodeSnippetService,
  createCodeSnippetService,
  type ILanguageProfile,
} from '@stainlex/writer-kit';

import { GoApiMdService } from './services/go-api-md.service.js';
import type { GoReadmeExampleService } from './services/go-readme-example.service.js';
import { GoReadmeService } from './services/go-readme.service.js';
import { GoScalarTestValueTypeReader } from './services/go-scalar.test-value-type-reader.js';
import { GoServiceRenderer } from './services/go-service-renderer.service.js';
import { GoLanguageProfile } from './services/go.language-profile.js';
import type { IGoSharedServices } from './interfaces/i-go-shared-services.js';
import type { ModulePathService } from './services/module-path.service.js';
import type { SurfaceSelectionService } from './services/surface-selection.service.js';

/**
 * Builds the Go language profile with the services that write the README's sections and `api.md`
 * (task 467), which name and type as the writer does.
 *
 * @param shared - the services `createGoModule` built once.
 * @param modulePathService - resolves the module the README installs and `api.md` links to.
 * @param surfaceSelectionService - selects the surface the README and `api.md` are written for.
 * @param goReadmeExampleService - writes the README's code blocks that call an SDK method.
 * @returns the profile. The service renderer it declares arguments with is its own instance of the
 *   writer's, which is stateless.
 */
export function createGoLanguageProfile(
  shared: IGoSharedServices,
  modulePathService: ModulePathService,
  surfaceSelectionService: SurfaceSelectionService,
  goReadmeExampleService: GoReadmeExampleService,
): GoLanguageProfile {
  const { goNamingService } = shared;
  return new GoLanguageProfile(
    goNamingService,
    surfaceSelectionService,
    new GoReadmeService(modulePathService, surfaceSelectionService, goReadmeExampleService),
    new GoApiMdService({
      ...shared,
      goServiceRenderer: new GoServiceRenderer(shared),
      modulePathService,
      surfaceSelectionService,
    }),
  );
}

/**
 * Builds the Go snippet renderer (F36, D173) over the writer's profile: the README's Usage program
 * around each method's call, its values read as the generated tests read them, scalars only
 * (`GoScalarTestValueTypeReader`).
 *
 * @param languageProfile - the Go writer's profile.
 * @returns the renderer.
 */
export function createGoCodeSnippetService(languageProfile: ILanguageProfile): CodeSnippetService {
  return createCodeSnippetService(languageProfile, () => new GoScalarTestValueTypeReader());
}
