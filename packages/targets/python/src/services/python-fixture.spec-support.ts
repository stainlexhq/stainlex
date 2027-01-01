import { fileURLToPath } from 'node:url';

import {
  defaultInitialisms,
  type ICasingModel,
  type IMethodModel,
  type IModelDefinition,
  type IModelTypeReference,
  type IPropertyModel,
  type ISdkModel,
  type IUnionVariantModel,
  ModelNamingService,
  ModelWireUse,
  ParameterLocation,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IOutputFile } from '@stainlex/writer-kit';

import { createPythonModule } from '../python.module.js';
import { createPaginationSchemeService } from '../python-pagination.module.js';
import type { IPythonModule } from '../interfaces/i-python-module.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { ITestTypesServices } from '../interfaces/i-test-types-services.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import { ModelFileService } from './model-file.service.js';
import { PaginationFileService } from './pagination-file.service.js';
import { ParamsFileService } from './params-file.service.js';
import { PythonAnnotationService } from './python-annotation.service.js';
import { PythonClassService } from './python-class.service.js';
import { PythonLayoutService } from './python-layout.service.js';
import { PythonNamingService } from './python-naming.service.js';
import { ResourceFileService } from './resource-file.service.js';
import { ResourceMethodPartsService } from './resource-method-parts.service.js';
import { ResourceMethodService } from './resource-method.service.js';
import { ResourcePagePartsService } from './resource-page-parts.service.js';
import { ResourceStreamPartsService } from './resource-stream-parts.service.js';
import { ResourceWrapperService } from './resource-wrapper.service.js';
import { UploadBodyService } from './upload-body.service.js';
import { RuffFormatter } from './ruff.formatter.js';
import { TypesIndexService } from './types-index.service.js';
import { TypesModuleService } from './types-module.service.js';

/** The default casing, no `custom_casings`: what a spec with no fixture model names modules by. */
export const defaultCasing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };

/** The Python skeleton's reduction of the conformance `client-core` fixture. */
export const skeletonFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/client-core/', import.meta.url),
);

/**
 * The Python module, wired as the composition root wires it.
 *
 * @returns the writer, the formatter and the driver.
 */
export function createTestPythonModule(): IPythonModule {
  return createPythonModule(new ModelNamingService());
}

/**
 * Gives a fixture model a Python package name, which the conformance fixtures, written for
 * TypeScript, do not set.
 *
 * @param model - the SDK model.
 * @param packageName - the package name.
 * @returns the model with `targets.python.package_name` set.
 */
export function withPythonPackage(model: ISdkModel, packageName: string): ISdkModel {
  return { ...model, pythonTarget: { target: 'python', packageName } };
}

/**
 * The `types/` services, wired as the composition root wires them.
 *
 * @returns the layout, the model and params services and the index service.
 */
export function createTestTypesServices(): ITestTypesServices {
  const pythonNamingService = new PythonNamingService(new ModelNamingService());
  const pythonLayoutService = new PythonLayoutService(pythonNamingService);
  const pythonAnnotationService = new PythonAnnotationService(
    pythonLayoutService,
    pythonNamingService,
  );
  const typesModuleService = new TypesModuleService();
  const parts: ITypesFileParts = {
    pythonLayoutService,
    pythonNamingService,
    pythonAnnotationService,
    pythonClassService: new PythonClassService(pythonAnnotationService, pythonNamingService),
    typesModuleService,
  };
  const paginationSchemeService = createPaginationSchemeService(pythonNamingService);
  return {
    pythonLayoutService,
    paginationSchemeService,
    paginationFileService: new PaginationFileService(paginationSchemeService, parts),
    modelFileService: new ModelFileService(parts),
    paramsFileService: new ParamsFileService(parts),
    typesIndexService: new TypesIndexService(pythonLayoutService, typesModuleService),
  };
}

/**
 * The resource module writer, wired as the composition root wires it.
 *
 * @returns the service.
 */
export function createTestResourceFileService(): ResourceFileService {
  const uploadBodyService = new UploadBodyService();
  const pythonNamingService = new PythonNamingService(new ModelNamingService());
  const pythonLayoutService = new PythonLayoutService(pythonNamingService);
  const pythonAnnotationService = new PythonAnnotationService(
    pythonLayoutService,
    pythonNamingService,
  );
  return new ResourceFileService({
    pythonNamingService,
    pythonLayoutService,
    resourceMethodService: new ResourceMethodService(
      new ResourceMethodPartsService(pythonAnnotationService, pythonLayoutService, {
        resourceStreamPartsService: new ResourceStreamPartsService(
          pythonAnnotationService,
          pythonNamingService,
        ),
        uploadBodyService,
        resourcePagePartsService: new ResourcePagePartsService(
          pythonAnnotationService,
          pythonNamingService,
          pythonLayoutService,
        ),
      }),
      uploadBodyService,
    ),
    resourceWrapperService: new ResourceWrapperService(),
    typesModuleService: new TypesModuleService(),
  });
}

/** Formats with the writer's own ruff settings, so a snapshot is the bytes the writer writes. */
const testFormatter = new RuffFormatter();

/**
 * Formats a written `types/` module as the writer does, without the generated-file header.
 *
 * @param module - the module.
 * @returns its formatted content.
 */
export async function formatTypeModule(module: IPythonTypeModule): Promise<string> {
  const formatted = await testFormatter.format({
    path: `${module.modulePath.join('/')}.py`,
    content: module.content,
  });
  return formatted.content;
}

/**
 * Formats a written file as the writer does, without the generated-file header.
 *
 * @param file - the file.
 * @returns its formatted content.
 */
export async function formatPythonSource(file: IOutputFile): Promise<string> {
  return (await testFormatter.format(file)).content;
}

/**
 * A model reference, as the SDK model writes one.
 *
 * @param name - the model's name.
 * @returns the reference.
 */
export function toModelReference(name: string): IModelTypeReference {
  return { kind: TypeReferenceKind.model, name, isNullable: false, isEmptyObject: false };
}

/**
 * Builds the `TypeAlias` and discriminated-union models the fixtures lack, from a fixture model
 * used as the template for the fields every definition carries:
 * - `Status`, an enum alias, used by both sides (so its twin is an alias too);
 * - `Circle` and `Square`, object models with a constant `kind`;
 * - `Shape`, their union discriminated by `kind`;
 * - `Drawing`, an object model holding a `Shape` and a `Status`.
 *
 * @param template - any declared model whose property list holds at least one property.
 * @returns the five models.
 */
export function buildAliasModels(template: IModelDefinition): IModelDefinition[] {
  const [property] = template.properties;
  if (property === undefined) {
    throw new Error('the template model has a property');
  }
  const toKind = (value: string): IPropertyModel => ({
    ...property,
    wireName: 'kind',
    isRequired: true,
    type: {
      kind: TypeReferenceKind.constant,
      value,
      isNullable: false,
      isNominal: false,
      isAutoFilled: false,
    },
  });
  const base = { ...template, wireUse: ModelWireUse.response };
  return [
    buildStatusModel(base),
    { ...base, name: 'Circle', properties: [toKind('circle')] },
    { ...base, name: 'Square', properties: [toKind('square')] },
    buildShapeModel(base),
    {
      ...base,
      name: 'Drawing',
      properties: [
        { ...property, wireName: 'shape', isRequired: true, type: toModelReference('Shape') },
        { ...property, wireName: 'status', isRequired: false, type: toModelReference('Status') },
      ],
    },
  ];
}

/** `Status`, an enum alias both sides use (see `buildAliasModels`). */
function buildStatusModel(base: IModelDefinition): IModelDefinition {
  return {
    ...base,
    name: 'Status',
    properties: [],
    wireUse: ModelWireUse.both,
    nonObjectType: {
      kind: TypeReferenceKind.enum,
      primitive: PrimitiveKind.string,
      members: ['open', 'closed'].map((value) => ({
        value,
        name: null,
        description: null,
        deprecation: null,
      })),
      isNullable: false,
      isNominal: false,
      namingOverrides: [],
    },
  };
}

/** `Shape`, the union of `Circle` and `Square` discriminated by `kind` (see `buildAliasModels`). */
function buildShapeModel(base: IModelDefinition): IModelDefinition {
  const toVariant = (name: string, value: string): IUnionVariantModel => ({
    name,
    type: toModelReference(name),
    discriminatorValue: value,
    reference: null,
    deprecation: null,
    excludedTargets: [],
    namingOverrides: [],
  });
  return {
    ...base,
    name: 'Shape',
    properties: [],
    nonObjectType: {
      kind: TypeReferenceKind.union,
      variants: [toVariant('Circle', 'circle'), toVariant('Square', 'square')],
      discriminatorProperty: 'kind',
      isExclusive: true,
      isNullable: false,
      namingOverrides: [],
    },
  };
}

/** The webhook key option of the conformance `webhooks` fixture. */
const keyOptionName = 'webhook_secret';

/**
 * The skeleton's client around the conformance `webhooks` fixture's webhooks resource, its key
 * option and its event models. The fixture declares three methods; only the verified, base64 one,
 * `unwrap`, is kept, since the writer refuses a second.
 *
 * @param skeleton - the skeleton fixture's model, which names the client and its credential.
 * @param fixture - the webhooks fixture's model.
 * @param extraName - `targets.python.options.standardwebhooks_extra_name`, unset when `undefined`.
 * @returns the model to inspect or write.
 */
export function graftWebhooks(
  skeleton: ISdkModel,
  fixture: ISdkModel,
  extraName: string | undefined,
): ISdkModel {
  const keyOption = fixture.client.options.find(({ name }) => name === keyOptionName);
  const webhooks = fixture.resources.find(({ name }) => name === 'webhooks');
  const { pythonTarget } = skeleton;
  if (keyOption === undefined || webhooks === undefined || pythonTarget === null) {
    throw new Error('the fixtures have a key option, a webhooks resource and a Python target');
  }
  return {
    ...skeleton,
    client: { ...skeleton.client, options: [...skeleton.client.options, keyOption] },
    resources: [
      {
        ...webhooks,
        webhookUnwrapMethods: webhooks.webhookUnwrapMethods.filter(({ name }) => name === 'unwrap'),
      },
    ],
    models: fixture.models,
    pythonTarget: {
      ...pythonTarget,
      projectName: 'acme-sdk',
      standardwebhooksExtraName: extraName,
    },
  };
}

/**
 * The skeleton's client around a conformance fixture's `files` resource and models. The fixtures
 * declare no credential, so each method takes the skeleton's security, and the form-urlencoded
 * `forms` resource, which the writer refuses (F15), is left out.
 * `files.upload` is there twice: as it is, and below a workspace as `upload_scoped` (`scopeUpload`).
 *
 * @param skeleton - the skeleton fixture's model, which names the client.
 * @param fixture - the uploads fixture's model.
 * @returns the model to write.
 */
export function graftUploads(skeleton: ISdkModel, fixture: ISdkModel): ISdkModel {
  const securityAlternatives = skeleton.resources.flatMap(({ methods }) => methods)[0]
    ?.securityAlternatives;
  if (securityAlternatives === undefined) {
    throw new Error('the skeleton has a method');
  }
  return {
    ...skeleton,
    resources: fixture.resources
      .filter(({ name }) => name === 'files')
      .map((resource) => ({
        ...resource,
        methods: [
          ...resource.methods,
          ...resource.methods
            .filter(({ name }) => name === 'upload')
            .map((method) => ({ ...scopeUpload(method), name: 'upload_scoped' })),
        ].map((method) => ({ ...method, securityAlternatives })),
      })),
    models: fixture.models,
    multipartSettings: fixture.multipartSettings,
  };
}

/**
 * Puts an upload below a workspace, with a header beside it: a keyword path parameter
 * `workspace_id` (`H resources/workspaces/sessions/messages.py` writes its upload so) and an
 * optional `X-Trace-Id` header, neither of which is a field of the form.
 *
 * @param method - a multipart method.
 * @returns the method, its path and parameters extended.
 * @throws Error when the method has no parameter to copy.
 */
export function scopeUpload(method: IMethodModel): IMethodModel {
  const purpose = method.parameters.find(({ name }) => name === 'purpose');
  if (purpose === undefined) {
    throw new Error(`method ${method.name} has no purpose`);
  }
  return {
    ...method,
    path: `/workspaces/{workspace_id}${method.path}`,
    parameters: [
      {
        ...purpose,
        name: 'workspace_id',
        wireName: 'workspace_id',
        location: ParameterLocation.path,
        isRequired: true,
      },
      {
        ...purpose,
        name: 'X-Trace-Id',
        wireName: 'X-Trace-Id',
        location: ParameterLocation.header,
        isRequired: false,
      },
      ...method.parameters,
    ],
  };
}
