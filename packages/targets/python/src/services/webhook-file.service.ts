import {
  type ICasingModel,
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IUnionTypeReference,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type IOutputFile,
  type IWrittenResource,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import {
  listWrittenWebhookMethods,
  parsedWebhookEventName,
} from '../constants/webhook-method.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { ModelFileService } from './model-file.service.js';
import type { WebhookClassRenderService } from './webhook-class-render.service.js';
import type { IWebhookClassSource } from '../interfaces/i-webhook-class-source.js';

/** The event union's module, `types/parsed_webhook_event.py` (`L types/parsed_webhook_event.py@a345491`). */
const parsedWebhookEventModulePath: readonly string[] = ['types', 'parsed_webhook_event'];

/**
 * Writes the webhooks resource (`resources/<name>.py`) and its event union module (F17, M5 task
 * 416), from the one observed instance, lithic-python 0.130.0 (ON-49).
 *
 * @remarks
 * Each resource class, sync and async alike with plain `def` methods
 * (`L resources/webhooks.py:22,88@a345491`), holds four methods:
 * - `<name>`, the config's method name, which verifies and returns `json.loads` of the payload,
 *   untyped (`L resources/webhooks.py:23-32@a345491`);
 * - `verify_signature`, which delegates to `standardwebhooks.Webhook(secret).verify`. The import is
 *   lazy and a missing package raises the package's base error naming the extra
 *   (`L resources/webhooks.py:34-59@a345491`), with no `tolerance` argument;
 * - `parse`, which verifies and builds the event union with `construct_type`, and `parse_unsafe`,
 *   which builds it without verifying (`L resources/webhooks.py:61-85@a345491`).
 *
 * The strings are L's with the option name and the client's name substituted: both docstrings and the
 * missing-secret `ValueError` (`L resources/webhooks.py:30,41,51@a345491`). The event union is
 * `Annotated[..., PropertyInfo(discriminator=...)]` when the method sets `discriminator`, the general
 * union writer's form (openai-python, python-output-observed-v1-2.md section 15.2); L's is plain.
 *
 * UNCONFIRMED, so recorded and not Stainless behaviour (full list: `wiki/02-spec/f22-python-webhooks.md`): whether `verify_signature`, `parse` and
 * `parse_unsafe` are fixed output or come from method config (part 3 section 7.2); the class names,
 * since lithic-python's are `Webhooks` and `AsyncWebhooks` while the other observed SDKs name a
 * resource class with a `Resource` suffix, so the writer's one resource naming is used; and the
 * event union module's name, taken from lithic-python. The scope check refuses the shapes with no
 * instance: a second method, an unverified method, a `utf-8` key.
 */
export class WebhookFileService {
  /**
   * @param parts - the layout, naming, annotation and module services.
   * @param modelFileService - writes each object event as a response model.
   * @param classRenderService - writes the resource classes' methods.
   */
  constructor(
    private readonly parts: ITypesFileParts,
    private readonly modelFileService: ModelFileService,
    private readonly classRenderService: WebhookClassRenderService,
  ) {}

  /**
   * Builds a webhooks resource's module.
   *
   * @param model - the SDK model, inside the writer's scope.
   * @param location - the resource and its file.
   * @returns the file, unformatted and without its header.
   * @throws UnwritableSdkModelException, as an internal guard: the scope check refuses a resource
   *   with no written method first.
   */
  buildWebhooksFile(model: ISdkModel, { resource, filePath }: IWrittenResource): IOutputFile {
    const method = this.requireMethod(resource.name, listWrittenWebhookMethods(resource));
    const { pythonNamingService } = this.parts;
    const classNames = pythonNamingService.toResourceClassNames(resource.name, model.casing);
    const source = this.toClassSource(model, method);
    const { syncApiResource, asyncApiResource } = pythonImports;
    const publicNames = [classNames.sync, classNames.async];
    return {
      path: filePath,
      content: [
        'from __future__ import annotations',
        '',
        'import json',
        'from typing import Mapping, cast',
        '',
        'from .._types import HeadersLike',
        'from .._utils import get_required_header',
        'from .._models import construct_type',
        `from .._resource import ${syncApiResource.name}, ${asyncApiResource.name}`,
        `from .._exceptions import ${source.errorClass}`,
        `from ..types.${pythonNamingService.toModuleName(parsedWebhookEventName, model.casing)} import ${parsedWebhookEventName}`,
        '',
        `__all__ = [${publicNames.map((name) => JSON.stringify(name)).join(', ')}]`,
        '',
        '',
        ...this.classRenderService.renderClass(classNames.sync, syncApiResource.name, source),
        '',
        '',
        ...this.classRenderService.renderClass(classNames.async, asyncApiResource.name, source),
        '',
      ].join('\n'),
    };
  }

  /**
   * Builds the event modules: one class module per event that is an inline object, named after its
   * variant (`L types/card_created_webhook_event.py@a345491`, one file per event), then the union
   * module, `types/parsed_webhook_event.py`: `ParsedWebhookEvent` as a `TypeAlias` of the union.
   * Each object event is written as a declared response model by `ModelFileService`; an event that is
   * already a declared model is imported from its own module.
   *
   * @param location - the webhooks resource whose written method names the events.
   * @param modelsByName - the written models.
   * @param casing - the SDK model's casing, which names the modules.
   * @returns the modules, the union's last, unformatted and without headers.
   * @throws UnwritableSdkModelException for an event that is neither a declared model nor an object,
   *   an object event named like a declared model, or a shape the model or annotation writer refuses.
   */
  buildEventModules(
    { resource }: IWrittenResource,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    casing: ICasingModel,
  ): IPythonTypeModule[] {
    const method = this.requireMethod(resource.name, listWrittenWebhookMethods(resource));
    const subject = `webhook method ${resource.name}.${method.name}`;
    const event = this.requireEventUnion(method, subject);
    const variants = event.variants.filter(
      ({ excludedTargets }) => !excludedTargets.includes(pythonTarget),
    );
    const eventDefinitions = variants.flatMap((variant) =>
      variant.type.kind === TypeReferenceKind.object
        ? [this.toEventDefinition(variant.name, variant.type, resource.name)]
        : [],
    );
    const scopeModels = new Map<string, IModelDefinition>(modelsByName);
    for (const definition of eventDefinitions) {
      scopeModels.set(definition.name, definition);
    }
    this.assertNoNameClash(eventDefinitions, modelsByName, casing, subject);
    const eventReferences = new Map(
      eventDefinitions.map(({ name }) => [name, this.toModelReference(name)]),
    );
    const unionAnnotation = this.parts.pythonAnnotationService.toAnnotation(
      {
        ...event,
        variants: event.variants.map((variant) => ({
          ...variant,
          type: eventReferences.get(variant.name) ?? variant.type,
        })),
      },
      {
        side: PythonTypeSide.model,
        modelsByName: scopeModels,
        casing,
        subject,
        nestedClassModule: null,
        sortsRequestFields: true,
      },
    );
    return [
      ...eventDefinitions.map((definition) =>
        this.modelFileService.buildModelModule(
          definition,
          { modelsByName: scopeModels, casing, sortsRequestFields: true },
          PythonTypeSide.model,
        ),
      ),
      this.renderUnionModule(unionAnnotation),
    ];
  }

  /** `ParsedWebhookEvent: TypeAlias = <union>`, as the module `types/parsed_webhook_event.py`. */
  private renderUnionModule(unionAnnotation: IPythonAnnotation): IPythonTypeModule {
    return this.parts.typesModuleService.assembleModule({
      exportedName: parsedWebhookEventName,
      publicNames: [parsedWebhookEventName],
      blocks: [
        {
          lines: [`${parsedWebhookEventName}: TypeAlias = ${unionAnnotation.text}`],
          imports: [pythonImports.typeAlias, ...unionAnnotation.imports],
        },
      ],
      modulePath: parsedWebhookEventModulePath,
      hasFutureAnnotations: false,
    });
  }

  /** What the resource class is written from: the method, the key option, the error and the extra. */
  private toClassSource(model: ISdkModel, method: IWebhookUnwrapMethodModel): IWebhookClassSource {
    const { key } = method;
    if (key === null) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        `webhook method ${method.name}`,
        'no key, so nothing to verify with',
      );
    }
    return {
      unwrapName: method.name,
      secretOption: key.optionName,
      clientName: model.client.className,
      errorClass: `${model.client.className}Error`,
      install: this.toInstallName(model),
    };
  }

  /** What to install for the extra, `<project>[<extra>]`; the scope check refuses an unset extra name first. */
  private toInstallName(model: ISdkModel): string {
    const extraName = model.pythonTarget?.standardwebhooksExtraName;
    if (extraName === undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        'the webhooks extra',
        'targets.python.options.standardwebhooks_extra_name is not set',
      );
    }
    const projectName =
      model.pythonTarget?.projectName ?? this.parts.pythonLayoutService.requirePackageName(model);
    return `${projectName}[${extraName}]`;
  }

  /** The method's event union, every written variant a declared model or an object. */
  private requireEventUnion(
    { event }: IWebhookUnwrapMethodModel,
    subject: string,
  ): IUnionTypeReference {
    const isEveryEventWritable =
      event.kind === TypeReferenceKind.union &&
      event.variants.every(
        ({ type, excludedTargets }) =>
          excludedTargets.includes(pythonTarget) ||
          type.kind === TypeReferenceKind.model ||
          type.kind === TypeReferenceKind.object,
      );
    if (event.kind !== TypeReferenceKind.union || !isEveryEventWritable) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        subject,
        'an event that is neither a declared model nor an object',
      );
    }
    return event;
  }

  /** The response model an object event is written as: its properties, under its variant's name. */
  private toEventDefinition(
    name: string,
    event: IObjectTypeReference,
    resourceName: string,
  ): IModelDefinition {
    return {
      name,
      nameBeforeClassRename: null,
      specPointer: null,
      configKeyPath: null,
      resourcePath: [resourceName],
      isStandaloneApi: false,
      properties: event.properties,
      additionalProperties: event.additionalProperties,
      isClosed: event.isClosed,
      composedModels: event.composedModels,
      unmergedTypes: event.unmergedTypes,
      objectConstraints: event.objectConstraints,
      nonObjectType: null,
      description: null,
      aliasOf: null,
      deprecation: null,
      paramsModelName: null,
      excludedTargets: [],
      isForced: false,
      isParamsForced: false,
      keepsGoParamsName: false,
      namingOverrides: event.namingOverrides,
      wireUse: ModelWireUse.response,
      isReachedByMethod: true,
      isReachedByForcedModel: false,
    };
  }

  /** A reference to a declared model by name. */
  private toModelReference(name: string): IModelTypeReference {
    return { kind: TypeReferenceKind.model, name, isNullable: false, isEmptyObject: false };
  }

  /** Refuses an object event whose module another written model, or another event, already takes. */
  private assertNoNameClash(
    eventDefinitions: readonly IModelDefinition[],
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    casing: ICasingModel,
    subject: string,
  ): void {
    const { pythonNamingService } = this.parts;
    const takenModules = [...modelsByName.keys(), parsedWebhookEventName].map((name) =>
      pythonNamingService.toModuleName(name, casing),
    );
    const eventModules = eventDefinitions.map(({ name }) =>
      pythonNamingService.toModuleName(name, casing),
    );
    const isClash = eventModules.some(
      (module, index) => takenModules.includes(module) || eventModules.indexOf(module) !== index,
    );
    if (isClash) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        subject,
        'an event module another written type takes',
      );
    }
  }

  /** The resource's one written method; the scope check refuses any other count first. */
  private requireMethod(
    resourceName: string,
    methods: readonly IWebhookUnwrapMethodModel[],
  ): IWebhookUnwrapMethodModel {
    const [method] = methods;
    if (method === undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        `resource ${resourceName}`,
        'no written webhook-unwrap method',
      );
    }
    return method;
  }
}
