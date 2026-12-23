import {
  type IClientModel,
  type IClientOptionModel,
  type IEnumTypeReference,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  type ISdkModel,
  ModelWireUse,
  PrimitiveKind,
  retryDefaults,
  timeoutDefaultMs,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ITargetWarning } from '@stainlex/writer-kit';

import { goTarget } from '../constants/go-target.constant.js';
import { goReadmeSectionsWithoutCode } from '../constants/go-shared-readme-text.constant.js';
import {
  goShapeOwner,
  listParamsFields,
  listRequestProperties,
  listResponseProperties,
  listV1ParamsFields,
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoBehaviourWarningParts } from '../interfaces/i-go-behaviour-warning-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoV1EnumUse } from '../interfaces/i-go-v1-enum-use.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** The catalogued Note for a name Go does not allow (stainless-diagnostics, F23). */
const nameNotAllowedCode = 'Go/NameNotAllowed';

/** The catalogued Note for a README code block left out (stainlex-only, F34). */
const readmeBlockOmittedCode = 'Unsupported/ReadmeBlockOmitted';

/** The catalogued Warning a behaviour the skeleton does not write raises (F4; M4 task 326). */
const behaviourNotWrittenCode = 'Unsupported/BehaviourNotWritten';

/**
 * Lists the client behaviours the SDK model asks for that the Go skeleton does not write yet, each
 * as an `Unsupported/BehaviourNotWritten` Warning, so none is dropped silently (P1) while the SDK is
 * still built; and the `Go/NameNotAllowed` findings (`listNameNotes`).
 *
 * @remarks
 * Each is a behaviour of a request the SDK sends, not part of its API: an option's transport, an
 * environment URL with a server variable, default client headers, a non-default timeout or retry
 * policy, and deprecations. An option's default and server variable and the omitted Stainless headers
 * are refused instead (`listClientBehaviourRefusals`, task 463). How a Go SDK writes each is F23's M5 work. The Go runtime's own defaults already match
 * F12's retry policy (H:internal/requestconfig/requestconfig.go@8dd4897) and Go sets no timeout
 * (F23, settled 2026-11-10), so only a configured value warns.
 */
export class GoBehaviourWarningService {
  /**
   * @param parts - the v1 type, naming and surface services the name findings are found with.
   */
  constructor(private readonly parts: IGoBehaviourWarningParts) {}

  /**
   * Lists the warnings in model order: the client, then each written resource and its methods.
   *
   * @param model - the SDK model.
   * @returns the warnings, each once.
   */
  listWarnings(model: ISdkModel): ITargetWarning[] {
    return [
      ...this.listClientWarnings(model.client),
      ...listWrittenResources(model.resources).flatMap((resource) =>
        this.listResourceWarnings(resource),
      ),
    ];
  }

  /**
   * Lists the README's omission: the code blocks that call an SDK method, which the pinned READMEs
   * choose by a rule no pin states, so none is written rather than invented (UNCONFIRMED).
   *
   * @returns one `Unsupported/ReadmeBlockOmitted` Note naming the sections, always in the README.
   */
  listReadmeNotes(): ITargetWarning[] {
    return [
      {
        code: readmeBlockOmittedCode,
        severity: DiagnosticSeverity.note,
        specPointer: null,
        description: `README sections ${goReadmeSectionsWithoutCode.join(', ')}: the code example is left out, because no pinned README states which method it calls`,
      },
    ];
  }

  /**
   * Lists the `Go/NameNotAllowed` findings: one per string enum the SDK would write with a value no
   * pin names (`findNameNote`), whose shape the shape finder refuses beside it (Go
   * plan correction 5), on both surfaces (task 460; v2's are 450-N's refused TTL values). The enums
   * are each written model's own and its properties', then each written method's fields': its params
   * struct's fields on both surfaces (`listV1ParamsFields` on v1, its body or else its query fields,
   * 457-E). An inline enum is `<Owner><Field>` on both surfaces (`V1TypeService.toInlineTypeName`,
   * `ParamTypeService`); on v1 a list's items are an enum too, `<Owner><Singular>`
   * (`V1InlineEnumService`, 457-E), while v2 writes such a list as `[]string` and declares no enum
   * (A:message.go:1039-1040@80df704).
   *
   * @param model - the SDK model.
   * @returns the findings.
   * @throws TargetConfigurationException (`Go/ConflictingSurfaceOptions`) when `code_style` and
   *   `enable_v2` name different surfaces.
   */
  listNameNotes(model: ISdkModel): ITargetWarning[] {
    const surface = this.parts.surfaceSelectionService.selectSurface(model.goTarget);
    const listFields = surface === GoSurface.v1 ? listV1ParamsFields : listParamsFields;
    const context: IGoTypeContext = { model, namingContext: { casing: model.casing, surface } };
    const bodyUses = listWrittenResources(model.resources).flatMap((resource) =>
      listWrittenMethods(resource.methods).flatMap((method) => {
        const owner = this.parts.goNamingService.toParamsTypeName(
          resource.resourcePath,
          method.name,
          context.namingContext,
        );
        return this.listFieldEnumUses(listFields(method), owner, context);
      }),
    );
    const modelUses = model.models
      .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
      .flatMap((definition) => this.listModelEnumUses(definition, context));
    return [...modelUses, ...bodyUses].flatMap(({ type, enumName, specPointer }) => {
      const note = this.findNameNote(type, enumName, specPointer, context);
      return note === null ? [] : [note];
    });
  }

  /** A model's own enum, then its written properties' inline enums. */
  private listModelEnumUses(definition: IModelDefinition, context: IGoTypeContext): IGoV1EnumUse[] {
    const { name, nonObjectType, properties, specPointer, wireUse } = definition;
    return [
      ...(nonObjectType?.kind === TypeReferenceKind.enum
        ? [{ type: nonObjectType, enumName: name, specPointer, description: null }]
        : []),
      ...this.listFieldEnumUses(
        properties.filter((property) => this.isWrittenProperty(property, wireUse)),
        name,
        context,
      ),
    ];
  }

  /** The inline enums of fields (`V1InlineEnumService.listInlineEnums`), but a list's on v2. */
  private listFieldEnumUses(
    fields: ReadonlyArray<IParameterModel | IPropertyModel>,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoV1EnumUse[] {
    const isV1 = context.namingContext.surface === GoSurface.v1;
    return this.parts.v1TypeService.v1InlineEnumService.listInlineEnums(
      fields.filter(({ type }) => isV1 || type.kind === TypeReferenceKind.enum),
      ownerName,
      context,
    );
  }

  /**
   * Whether a property is declared on a side of the wire its model is used on, so no finding is
   * raised for a property neither side writes, and none without its refused shape.
   */
  private isWrittenProperty(property: IPropertyModel, wireUse: ModelWireUse): boolean {
    return (
      (wireUse !== ModelWireUse.request && listResponseProperties([property]).length > 0) ||
      (wireUse !== ModelWireUse.response && listRequestProperties([property]).length > 0)
    );
  }

  /** The client's options, environments, headers and request policy. */
  private listClientWarnings(client: IClientModel): ITargetWarning[] {
    const descriptions = [
      ...client.options.flatMap((option) => this.describeOptionBehaviours(option)),
      ...client.environments
        .filter(({ baseUrl }) => baseUrl.includes('{'))
        .map(({ name }) => `environment ${name} server variable`),
      ...client.defaultHeaders.map(({ name }) => `default header ${name}`),
      ...(client.timeoutMs === timeoutDefaultMs ? [] : ['the configured timeout']),
      ...(this.isDefaultRetryPolicy(client) ? [] : ['the configured retry policy']),
    ];
    return descriptions.map((description) => this.toWarning(`client: ${description}`, null));
  }

  /** Where an option is sent; its default and server variable are refused (`listClientBehaviourRefusals`). */
  private describeOptionBehaviours(option: IClientOptionModel): string[] {
    const subject = `option ${option.name}`;
    return [
      ...(option.transport === null ? [] : [`${subject} sent in the ${option.transport.location}`]),
    ];
  }

  /** Whether the client keeps F12's default retry policy. */
  private isDefaultRetryPolicy(client: IClientModel): boolean {
    const { retryPolicy } = client;
    return (
      retryPolicy.maxRetries === retryDefaults.maxRetries &&
      retryPolicy.initialDelayMs === retryDefaults.initialDelayMs &&
      retryPolicy.maxDelayMs === retryDefaults.maxDelayMs
    );
  }

  /** A resource's deprecation, and its methods' deprecations. */
  private listResourceWarnings(resource: IGoWrittenResource): ITargetWarning[] {
    return [
      ...(resource.deprecation === null
        ? []
        : [this.toWarning(`resource ${resource.resourcePath.join('.')}: deprecation`, null)]),
      ...listWrittenMethods(resource.methods).flatMap((method) => {
        const subject = `method ${resource.resourcePath.join('.')}.${method.name}`;
        return [...(method.deprecation === null ? [] : [`${subject}: deprecation`])].map(
          (description) => this.toWarning(description, method.specPointer),
        );
      }),
    ];
  }

  /**
   * Builds one warning.
   *
   * @param description - the behaviour, naming its subject.
   * @param specPointer - its spec node, or `null`.
   * @returns the warning.
   */
  private toWarning(description: string, specPointer: string | null): ITargetWarning {
    return {
      code: behaviourNotWrittenCode,
      specPointer,
      description: `${description} is not written yet`,
      detail: `Owner: ${goShapeOwner}.`,
    };
  }

  /**
   * Finds why a string enum cannot be written: a value with no Go name a pin shows (ON-50), which
   * `GoNamingService.toEnumConstantName` leaves to its caller. The shape is refused beside it (Go
   * plan correction 5), as Python's `findNameNote` pairs with its refusal. Moved here from
   * `V1TypeService` (task 636 B3-v1, unchanged), its only caller.
   *
   * @param type - the enum.
   * @param enumName - its Go type name.
   * @param specPointer - the JSON pointer of its spec node, or `null`.
   * @param context - the SDK model and its naming.
   * @returns the `Go/NameNotAllowed` finding naming the first such value, or `null`.
   */
  private findNameNote(
    type: IEnumTypeReference,
    enumName: string,
    specPointer: string | null,
    context: IGoTypeContext,
  ): ITargetWarning | null {
    const memberWithoutName = type.members.find(
      ({ value }) =>
        this.parts.goNamingService.toEnumConstantName(
          enumName,
          String(value),
          context.namingContext,
        ) === null,
    );
    return type.primitive === PrimitiveKind.string && memberWithoutName !== undefined
      ? {
          code: nameNotAllowedCode,
          severity: DiagnosticSeverity.note,
          specPointer,
          description: `enum ${enumName}: the value '${String(memberWithoutName.value)}' has no Go name a pinned SDK shows (ON-50)`,
        }
      : null;
  }
}
