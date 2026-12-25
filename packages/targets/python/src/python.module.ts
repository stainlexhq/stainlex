import type { ModelNamingService } from '@stainlex/sdk-model';
import {
  createTestValueModule,
  ModelRenameService,
  SnippetCheckUnitService,
} from '@stainlex/writer-kit';

import type { IClientServices } from './interfaces/i-client-services.js';
import type { IPythonScopeParts } from './interfaces/i-python-scope-parts.js';
import type { IPythonModule } from './interfaces/i-python-module.js';
import type { IPythonWriterParts } from './interfaces/i-python-writer-parts.js';
import type { IPythonRuntimeLeg } from './interfaces/i-python-runtime-leg.js';
import type { ITypesFileParts } from './interfaces/i-types-file-parts.js';
import { pythonTarget } from './constants/python-target.constant.js';
import { defaultPythonRuntimeLeg } from './constants/python-runtime-leg.constant.js';
import { ClientAuthService } from './services/client-auth.service.js';
import { ClientHeadersService } from './services/client-headers.service.js';
import { ClientConstructorService } from './services/client-constructor.service.js';
import { ClientCopyService } from './services/client-copy.service.js';
import { ClientWrapperService } from './services/client-wrapper.service.js';
import { ClientEnvironmentService } from './services/client-environment.service.js';
import { ClientFileService } from './services/client-file.service.js';
import { ClientReplayService } from './services/client-replay.service.js';
import { ClientSecurityService } from './services/client-security.service.js';
import { ModelFileService } from './services/model-file.service.js';
import { PaginationFileService } from './services/pagination-file.service.js';
import { createPaginationSchemeService } from './python-pagination.module.js';
import { createPythonCodeSnippetService } from './python-documentation.module.js';
import { createUnwritableShapeFinder } from './python-shape-finder.module.js';
import { PackageFileService } from './services/package-file.service.js';
import { ParamsFileService } from './services/params-file.service.js';
import { PyprojectFileService } from './services/pyproject-file.service.js';
import { PythonAnnotationService } from './services/python-annotation.service.js';
import { PythonApiMdLineService } from './services/python-api-md-line.service.js';
import { PythonClassService } from './services/python-class.service.js';
import { PythonConformanceDriver } from './services/python.conformance-driver.js';
import { PythonLanguageProfile } from './services/python.language-profile.js';
import { PythonLayoutService } from './services/python-layout.service.js';
import { PythonNamingOverrideService } from './services/python-naming-override.service.js';
import { PythonNamingService } from './services/python-naming.service.js';
import { PythonSurfacePositionService } from './services/python-surface-position.service.js';
import { PythonScriptsService } from './services/python-scripts.service.js';
import { PythonVersionRangeService } from './services/python-version-range.service.js';
import { PythonWriter } from './services/python.writer.js';
import { RepositoryToolingFileService } from './services/repository-tooling-file.service.js';
import { ResourceFileService } from './services/resource-file.service.js';
import { ResourceMethodPartsService } from './services/resource-method-parts.service.js';
import { ResourceMethodService } from './services/resource-method.service.js';
import { ResourcePagePartsService } from './services/resource-page-parts.service.js';
import { ResourceStreamPartsService } from './services/resource-stream-parts.service.js';
import { ResourceWrapperService } from './services/resource-wrapper.service.js';
import { WebhookClassRenderService } from './services/webhook-class-render.service.js';
import { WebhookFileService } from './services/webhook-file.service.js';
import { WebhookScopeService } from './services/webhook-scope.service.js';
import { UploadBodyService } from './services/upload-body.service.js';
import { PythonMethodTestService } from './services/python-method-test.service.js';
import { PythonTestArgumentsService } from './services/python-test-arguments.service.js';
import { PythonTestFileService } from './services/python-test-file.service.js';
import { PythonTestValueService } from './services/python-test-value.service.js';
import { RuffFormatter } from './services/ruff.formatter.js';
import { RuntimeFilesService } from './services/runtime-files.service.js';
import { RuntimeTemplateService } from './services/runtime-template.service.js';
import { StreamingHandlerRenderService } from './services/streaming-handler-render.service.js';
import { TypesIndexService } from './services/types-index.service.js';
import { TypesModuleService } from './services/types-module.service.js';

/**
 * Wires the target-python package: constructs its services and hands them to the composition root.
 *
 * @param modelNamingService - the composition root's model naming service, which cases the class
 *   names the writer, its profile and its driver share.
 * @param runtimeLeg - the Python and the Pydantic major the conformance driver's venv gets (M5 task
 *   426); {@link defaultPythonRuntimeLeg}, 3.14 with Pydantic v2, by default.
 * @param repositoryDirectory - where the conformance driver looks for its seeds; its own repository
 *   root by default.
 * @returns the Python writer, its formatter and its conformance driver. Every service is stateless
 *   apart from the formatter's ruff workspace, which holds only its settings, so one instance serves
 *   the whole run.
 */
export function createPythonModule(
  modelNamingService: ModelNamingService,
  runtimeLeg: IPythonRuntimeLeg = defaultPythonRuntimeLeg,
  repositoryDirectory?: string,
): IPythonModule {
  const pythonNamingService = new PythonNamingService(modelNamingService);
  const pythonLayoutService = new PythonLayoutService(pythonNamingService);
  const pythonNamingOverrideService = createNamingOverrideService(pythonNamingService);
  const ruffFormatter = new RuffFormatter();
  const typesFileParts = createTypesFileParts(pythonLayoutService, pythonNamingService);
  const modelFileService = new ModelFileService(typesFileParts);
  const paginationSchemeService = createPaginationSchemeService(pythonNamingService);
  const paramsFileService = new ParamsFileService(typesFileParts);
  const clientServices = createClientServices(pythonNamingService);
  const resourceMethodService = createResourceMethodService(typesFileParts);
  const webhookServices = createWebhookServices(typesFileParts, modelFileService);
  const pythonLanguageProfile = createLanguageProfile(
    modelNamingService,
    typesFileParts,
    pythonNamingOverrideService,
  );
  const codeSnippetService = createPythonCodeSnippetService(pythonLanguageProfile, modelFileService);
  const pythonWriter = new PythonWriter(
    {
      pythonLayoutService,
      pythonNamingOverrideService,
      pythonUnwritableShapeFinder: createUnwritableShapeFinder(typesFileParts, modelFileService, {
        pythonLayoutService,
        paramsFileService,
        resourceMethodService,
        paginationSchemeService,
        clientAuthService: clientServices.clientAuthService,
        webhookScopeService: webhookServices.webhookScopeService,
      }),
      clientFileService: createClientFileService(typesFileParts, clientServices),
      ...createPyprojectFileParts(pythonLayoutService),
      ...createPackageIndexFileParts(pythonLayoutService, clientServices, typesFileParts),
      resourceFileService: createResourceFileService(typesFileParts, resourceMethodService),
      modelFileService,
      paramsFileService,
      paginationFileService: new PaginationFileService(paginationSchemeService, typesFileParts),
      webhookFileService: webhookServices.webhookFileService,
      clientSecurityService: clientServices.clientSecurityService,
      ...createRuntimeParts(typesFileParts, modelFileService, modelNamingService),
      pythonSurfacePositionService: new PythonSurfacePositionService(
        pythonLayoutService,
        pythonNamingService,
      ),
      snippetCheckUnitService: new SnippetCheckUnitService(codeSnippetService),
    },
    pythonLanguageProfile,
    ruffFormatter,
  );
  return {
    pythonWriter,
    ruffFormatter,
    codeSnippetService,
    pythonConformanceDriver: new PythonConformanceDriver(
      pythonLayoutService,
      clientServices.clientEnvironmentService,
      runtimeLeg,
      repositoryDirectory,
    ),
  };
}

/**
 * Wires the service that renames the models a `python` `type_name` renames.
 *
 * @param pythonNamingService - cases a `type_name`.
 * @returns the service, over the writer kit's model renamer.
 */
function createNamingOverrideService(
  pythonNamingService: PythonNamingService,
): PythonNamingOverrideService {
  return new PythonNamingOverrideService(pythonNamingService, new ModelRenameService());
}

/**
 * Wires the language profile the artefacts read, with the API reference line writer it renders
 * `api.md` lines through.
 *
 * @param modelNamingService - cases the class names.
 * @param typesFileParts - its naming and layout services name the Python types and list the written
 *   resources and methods.
 * @param pythonNamingOverrideService - the writer's own, which renames the models a `type_name`
 *   renames.
 * @returns the language profile.
 */
function createLanguageProfile(
  modelNamingService: ModelNamingService,
  typesFileParts: ITypesFileParts,
  pythonNamingOverrideService: PythonNamingOverrideService,
): PythonLanguageProfile {
  const { pythonNamingService, pythonLayoutService } = typesFileParts;
  return new PythonLanguageProfile(modelNamingService, pythonNamingService, pythonLayoutService, {
    pythonApiMdLineService: new PythonApiMdLineService(pythonLayoutService, pythonNamingService),
    pythonNamingOverrideService,
  });
}

/**
 * Wires the resource method writer: the method reader, its stream reader, and the writer itself.
 *
 * @param parts - the `types/` services, whose annotation, layout and naming services it shares.
 * @returns the method writer.
 */
function createResourceMethodService(parts: ITypesFileParts): ResourceMethodService {
  return new ResourceMethodService(
    createResourceMethodPartsService(parts),
    new UploadBodyService(),
  );
}

/**
 * Wires the runtime readers and the generated-test writer (task 421), whose templates the runtime
 * reader reads; the test writer has its own method reader, and the writer-kit test-value deriver
 * (task 474), whose values it writes as Python.
 *
 * @param parts - the `types/` services, whose layout and naming services it shares.
 * @param modelFileService - maps the written models by name.
 * @param modelNamingService - singularises a resource's name and words an option's placeholder.
 * @returns the runtime reader, the template filler and the test suite writer.
 */
function createRuntimeParts(
  parts: ITypesFileParts,
  modelFileService: ModelFileService,
  modelNamingService: ModelNamingService,
): Pick<
  IPythonWriterParts,
  'runtimeFilesService' | 'runtimeTemplateService' | 'pythonTestFileService'
> {
  const testValueModule = createTestValueModule(pythonTarget);
  return {
    runtimeFilesService: new RuntimeFilesService(),
    runtimeTemplateService: new RuntimeTemplateService(new StreamingHandlerRenderService()),
    pythonTestFileService: new PythonTestFileService({
      pythonLayoutService: parts.pythonLayoutService,
      modelFileService,
      pythonMethodTestService: new PythonMethodTestService(
        createResourceMethodPartsService(parts),
        new PythonTestArgumentsService(
          testValueModule,
          new PythonTestValueService(parts.pythonNamingService),
          parts.pythonLayoutService,
        ),
        testValueModule.parts.testValueFindingService,
      ),
      modelNamingService,
      pythonNamingService: parts.pythonNamingService,
    }),
  };
}

/**
 * Wires the resource method reader and its stream, upload and page readers, which the method writer
 * and the generated tests (task 421) each read a method with.
 *
 * @param parts - the `types/` services, whose annotation, layout and naming services it shares.
 * @returns the method reader.
 */
function createResourceMethodPartsService(parts: ITypesFileParts): ResourceMethodPartsService {
  const { pythonAnnotationService, pythonLayoutService, pythonNamingService } = parts;
  return new ResourceMethodPartsService(pythonAnnotationService, pythonLayoutService, {
    resourceStreamPartsService: new ResourceStreamPartsService(
      pythonAnnotationService,
      pythonNamingService,
    ),
    uploadBodyService: new UploadBodyService(),
    resourcePagePartsService: new ResourcePagePartsService(
      pythonAnnotationService,
      pythonNamingService,
      pythonLayoutService,
    ),
  });
}

/**
 * Wires the client's environment, credential and security writers, which the scope check and the
 * client writer share.
 *
 * @param pythonNamingService - names each scheme's helper.
 * @returns the three writers.
 */
function createClientServices(pythonNamingService: PythonNamingService): IClientServices {
  const clientAuthService = new ClientAuthService(pythonNamingService);
  return {
    clientEnvironmentService: new ClientEnvironmentService(),
    clientAuthService,
    clientSecurityService: new ClientSecurityService(clientAuthService, new ClientReplayService()),
  };
}

/**
 * Wires the resource module writer: its method writer, wrapper writer and the `types/` module paths.
 *
 * @param parts - the `types/` services, whose layout, naming and module services it shares.
 * @param resourceMethodService - writes each resource method.
 * @returns the resource module writer.
 */
function createResourceFileService(
  parts: ITypesFileParts,
  resourceMethodService: ResourceMethodService,
): ResourceFileService {
  return new ResourceFileService({
    pythonNamingService: parts.pythonNamingService,
    pythonLayoutService: parts.pythonLayoutService,
    resourceMethodService,
    resourceWrapperService: new ResourceWrapperService(),
    typesModuleService: parts.typesModuleService,
  });
}

/**
 * Wires the client writer: its constructor, `copy` and base URL writers share one environment writer.
 *
 * @param parts - the `types/` services, whose layout and naming services it shares.
 * @param clientServices - the environment, credential and security writers, which the scope check and
 *   the writer share.
 * @returns the client writer.
 */
function createClientFileService(
  parts: ITypesFileParts,
  clientServices: IClientServices,
): ClientFileService {
  const { clientEnvironmentService, clientAuthService, clientSecurityService } = clientServices;
  const clientHeadersService = new ClientHeadersService(clientAuthService);
  return new ClientFileService({
    pythonLayoutService: parts.pythonLayoutService,
    pythonNamingService: parts.pythonNamingService,
    clientAuthService,
    clientSecurityService,
    clientHeadersService,
    clientConstructorService: new ClientConstructorService(
      clientEnvironmentService,
      clientSecurityService,
      clientHeadersService,
    ),
    clientCopyService: new ClientCopyService(clientEnvironmentService),
    clientEnvironmentService,
    clientWrapperService: new ClientWrapperService(parts.pythonNamingService),
  });
}

/**
 * Wires the writer of the package's files and the writer of the types index.
 *
 * @param pythonLayoutService - names the package.
 * @param clientServices - the client's writers, whose environment service the package file reads.
 * @param typesFileParts - the types file's services, whose module service the index reads.
 * @returns the two writers.
 */
function createPackageIndexFileParts(
  pythonLayoutService: PythonLayoutService,
  clientServices: IClientServices,
  typesFileParts: ITypesFileParts,
): Pick<IPythonWriterParts, 'packageFileService' | 'typesIndexService'> {
  return {
    packageFileService: new PackageFileService(
      pythonLayoutService,
      clientServices.clientEnvironmentService,
    ),
    typesIndexService: new TypesIndexService(
      pythonLayoutService,
      typesFileParts.typesModuleService,
    ),
  };
}

/**
 * Wires the writers of `pyproject.toml` and the tooling files beside it: both read the Python version
 * range through one range service.
 *
 * @param pythonLayoutService - names the package.
 * @returns the two writers.
 */
function createPyprojectFileParts(
  pythonLayoutService: PythonLayoutService,
): Pick<
  IPythonWriterParts,
  'pyprojectFileService' | 'repositoryToolingFileService' | 'pythonScriptsService'
> {
  const pythonVersionRangeService = new PythonVersionRangeService();
  return {
    pyprojectFileService: new PyprojectFileService(pythonLayoutService, pythonVersionRangeService),
    repositoryToolingFileService: new RepositoryToolingFileService(pythonVersionRangeService),
    pythonScriptsService: new PythonScriptsService(pythonLayoutService, pythonVersionRangeService),
  };
}

/**
 * Wires the webhook writers: the resource and event module writer, and the scope check that reports
 * what it refuses.
 *
 * @param parts - the `types/` services, whose layout it shares.
 * @param modelFileService - writes each object event as a response model, and lists the models.
 * @returns the writer and the scope check.
 */
function createWebhookServices(
  parts: ITypesFileParts,
  modelFileService: ModelFileService,
): Pick<IPythonWriterParts, 'webhookFileService'> & Pick<IPythonScopeParts, 'webhookScopeService'> {
  const webhookFileService = new WebhookFileService(
    parts,
    modelFileService,
    new WebhookClassRenderService(),
  );
  return {
    webhookFileService,
    webhookScopeService: new WebhookScopeService({
      pythonLayoutService: parts.pythonLayoutService,
      modelFileService,
      webhookFileService,
    }),
  };
}

/**
 * Wires the `types/` services every file writer shares.
 *
 * @param pythonLayoutService - lists what is written and names each module.
 * @param pythonNamingService - names the types.
 * @returns the layout, naming, annotation, class and module services.
 */
function createTypesFileParts(
  pythonLayoutService: PythonLayoutService,
  pythonNamingService: PythonNamingService,
): ITypesFileParts {
  const pythonAnnotationService = new PythonAnnotationService(
    pythonLayoutService,
    pythonNamingService,
  );
  return {
    pythonLayoutService,
    pythonNamingService,
    pythonAnnotationService,
    pythonClassService: new PythonClassService(pythonAnnotationService, pythonNamingService),
    typesModuleService: new TypesModuleService(),
  };
}
