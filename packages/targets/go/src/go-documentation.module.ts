import { ModelWireUseService } from '@stainlex/sdk-model';
import {
  type CodeSnippetService,
  createCodeSnippetService,
  type ILanguageProfile,
} from '@stainlex/writer-kit';

import { GoApiMdService } from './services/go-api-md.service.js';
import { GoDeclarationWriter } from './services/go-declaration.writer.js';
import type { GoNamingService } from './services/go-naming.service.js';
import { GoReadmeService } from './services/go-readme.service.js';
import { GoSampleTestValueTypeReader } from './services/go-sample.test-value-type-reader.js';
import { GoSourceReaderService } from './services/go-source-reader.service.js';
import { GoTypeReaderService } from './services/go-type-reader.service.js';
import { GoServiceRenderer } from './services/go-service-renderer.service.js';
import { GoLanguageProfile } from './services/go.language-profile.js';
import type { GoWriter } from './services/go.writer.js';
import type { IGoDocumentationParts } from './interfaces/i-go-documentation-parts.js';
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
 * @param parts - what writes the README's code blocks that call an SDK method, and the SDKJSON
 *   declarations.
 * @returns the profile. The service renderer it declares arguments with is its own instance of the
 *   writer's, which is stateless.
 */
export function createGoLanguageProfile(
  shared: IGoSharedServices,
  modulePathService: ModulePathService,
  surfaceSelectionService: SurfaceSelectionService,
  { goReadmeExampleService, declarationWriter }: IGoDocumentationParts,
): GoLanguageProfile {
  const { goNamingService } = shared;
  return new GoLanguageProfile(goNamingService, surfaceSelectionService, {
    goReadmeService: new GoReadmeService({
      modulePathService,
      surfaceSelectionService,
      goReadmeExampleService,
      goNamingService,
      modelWireUseService: new ModelWireUseService(),
    }),
    goApiMdService: new GoApiMdService({
      ...shared,
      goServiceRenderer: new GoServiceRenderer(shared),
      modulePathService,
      surfaceSelectionService,
    }),
    declarationWriter,
  });
}

/**
 * Builds the Go SDKJSON declaration writer (F45, M20 task 1570).
 *
 * @param goNamingService - finds a method and an argument by the name the writer gives it.
 * @param getWriter - gives the Go writer, whose source is read; a function, because the writer is
 *   built with the profile this writer is reached through.
 * @returns the writer.
 */
export function createGoDeclarationWriter(
  goNamingService: GoNamingService,
  getWriter: () => GoWriter,
): GoDeclarationWriter {
  return new GoDeclarationWriter(
    (model) => getWriter().buildDeclarationSource(model),
    new GoSourceReaderService(new GoTypeReaderService()),
    goNamingService,
  );
}

/**
 * Builds the Go snippet renderer (F36, D173) over the writer's profile: the README's Usage program
 * around each method's call, its values of any shape a params field takes (`GoSampleTestValueTypeReader`).
 *
 * @param languageProfile - the Go writer's profile.
 * @returns the renderer.
 */
export function createGoCodeSnippetService(languageProfile: ILanguageProfile): CodeSnippetService {
  return createCodeSnippetService(
    languageProfile,
    (model) => new GoSampleTestValueTypeReader(model),
  );
}
