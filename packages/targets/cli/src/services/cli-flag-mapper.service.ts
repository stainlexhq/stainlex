import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  isParameterFilledBySdk,
  isParameterRequiredInSignature,
  type ModelNamingService,
  ParameterLocation,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { isStreamSwitch } from '@stainlex/target-go/naming';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  listOwnFlagNames,
  takeFlagName,
  takeName,
  toUncasedFlagName,
} from '../constants/cli-flag-name.constant.js';
import { listCredentialFlagNames } from '../constants/cli-client-flag.constant.js';
import { toMarkedUsage } from '../constants/cli-deprecation.constant.js';
import { toFlagHelpText } from '../constants/cli-help-text.constant.js';
import { cliTarget } from '../constants/cli-target.constant.js';
import { isExcludedFromCli } from '../constants/cli-written-scope.constant.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliFlagField } from '../interfaces/i-cli-flag-field.js';
import type { ICliInnerFlag } from '../interfaces/i-cli-inner-flag.js';
import { CliFlagTypeService } from './cli-flag-type.service.js';
import { listAllowedValues } from './list-allowed-values.function.js';

/** The flag location of each parameter location; a cookie has none (`CLI/UnsupportedCookie`). */
const flagLocations: ReadonlyMap<ParameterLocation, CliFlagLocation> = new Map([
  [ParameterLocation.path, CliFlagLocation.path],
  [ParameterLocation.query, CliFlagLocation.query],
  [ParameterLocation.header, CliFlagLocation.header],
  [ParameterLocation.body, CliFlagLocation.body],
]);

/** Whose flag keeps its plain name when two parameters of a command share it (ruling R46). */
const flagNameOrder: readonly CliFlagLocation[] = [
  CliFlagLocation.path,
  CliFlagLocation.query,
  CliFlagLocation.header,
  CliFlagLocation.body,
  CliFlagLocation.bodyRoot,
];

/**
 * Maps a method's parameters to the request flags of its command (F30, M10 task 807; design §3.3).
 *
 * @remarks
 * - **Every parameter has a flag**, so each required one is reachable, but for what the user cannot set:
 *   one skipped for the CLI or for the Go SDK, a header the client sends itself, and the body field that
 *   switches a stream on, which the Go SDK sets. A `default` is documentation, not sent, as in the SDKs.
 * - **A constant the SDK fills in** has a flag that always sends it: the command passes the Go SDK empty
 *   params and its own body, so nothing else would.
 * - Order is the SDK model's, which carries the shared property order (`applySchemaPropertyOrder`),
 *   then the fields of the models the body composes.
 * - **A name taken twice** goes to the path parameter, then the query, header and body one; the others
 *   take their location before it (`takeFlagName`). None takes a credential flag's name (ruling R46). One named
 *   like another global flag, `format`, keeps its name and hides the global one after the command.
 * - Inner flags are for a body field's object, one level deep; anything deeper is YAML or JSON in the
 *   outer flag.
 */
export class CliFlagMapper {
  /**
   * @param modelNamingService - spells a name's words, `custom_casings` included.
   * @param cliFlagTypeService - picks the flags' Go types; stateless, so one of its own by default.
   */
  constructor(
    private readonly modelNamingService: ModelNamingService,
    private readonly cliFlagTypeService: CliFlagTypeService = new CliFlagTypeService(),
  ) {}

  /**
   * Maps one command's flags.
   *
   * @param leaf - the command.
   * @param model - the SDK model.
   * @returns its request flags, in order, each with a name of its own.
   */
  mapFlags(
    { handlerKind, method }: Pick<ICliCommandLeaf, 'handlerKind' | 'method'>,
    model: ISdkModel,
  ): ICliFlag[] {
    const usedNames = new Set([
      ...listOwnFlagNames(handlerKind),
      ...listCredentialFlagNames(model),
    ]);
    const locatedFields = this.listFields(method, model).map((field) => ({
      field,
      location: this.toFlagLocation(field, method),
    }));
    const names = new Map(
      flagNameOrder.flatMap((namedLocation) =>
        locatedFields
          .filter(({ location }) => location === namedLocation)
          .map(({ field, location }): [ICliFlagField, string] => [
            field,
            takeFlagName(this.toFlagName(field.name, location, model), location, usedNames),
          ]),
      ),
    );
    return locatedFields.map(({ field, location }) => {
      const name = names.get(field) ?? field.name;
      const hasInnerFlags =
        location === CliFlagLocation.body || location === CliFlagLocation.bodyRoot;
      return {
        ...this.toFlag(field, location, model),
        name,
        innerFlags: hasInnerFlags ? this.toInnerFlags(field, name, model, usedNames) : [],
      };
    });
  }

  /** The parameters with a flag, then the fields of the models the body composes. */
  private listFields(method: IMethodModel, model: ISdkModel): ICliFlagField[] {
    const parameters: ICliFlagField[] = method.parameters.filter((parameter) =>
      this.isFlagged(parameter, method),
    );
    const composedFields = method.paramsComposedModels
      .flatMap((composed) => this.cliFlagTypeService.listObjectFields(composed, model))
      .filter(
        ({ wireName }, index, fields) =>
          !method.parameters.some(
            (parameter) =>
              parameter.location === ParameterLocation.body && parameter.wireName === wireName,
          ) && fields.findIndex((field) => field.wireName === wireName) === index,
      )
      .map((property) => ({
        ...property,
        name: property.wireName,
        location: ParameterLocation.body,
        contentMediaType: null,
        isSoftRequired: false,
      }));
    return [...parameters, ...composedFields];
  }

  /** Whether a parameter has a flag (see the class remarks). */
  private isFlagged(parameter: IParameterModel, method: IMethodModel): boolean {
    const isSentByClient = parameter.isClientManaged && !isParameterFilledBySdk(parameter);
    return (
      !isExcludedFromCli(parameter.excludedTargets) &&
      !isSentByClient &&
      !isStreamSwitch(method, parameter)
    );
  }

  /** The one location a field is sent at; the parameter that holds a whole body is that body. */
  private toFlagLocation(
    { location, name }: ICliFlagField,
    { bodyParameterName, name: methodName }: IMethodModel,
  ): CliFlagLocation {
    if (location === ParameterLocation.body && name === bodyParameterName) {
      return CliFlagLocation.bodyRoot;
    }
    const flagLocation = flagLocations.get(location);
    if (flagLocation === undefined) {
      throw new UnwritableSdkModelException(
        cliTarget,
        `the command ${methodName}`,
        `no flag sends a ${location} parameter`,
      );
    }
    return flagLocation;
  }

  /** A field's flag, but for its name and inner flags, which depend on the command's other flags. */
  private toFlag(
    field: ICliFlagField,
    location: CliFlagLocation,
    model: ISdkModel,
  ): Omit<ICliFlag, 'innerFlags' | 'name'> {
    const { cliDataAliases, contentMediaType, type, wireName } = field;
    const constantValue =
      type.kind === TypeReferenceKind.constant && isParameterFilledBySdk(field) ? type.value : null;
    const shared = {
      wireName,
      location,
      constantValue,
      dataAliases: cliDataAliases,
      isRequired: isParameterRequiredInSignature(field),
      // Help shows a constant as the flag's default.
      allowedValues: constantValue === null ? listAllowedValues(type, model) : [],
      isFileInput: this.cliFlagTypeService.isFileType(type, model),
      isNullableList: this.cliFlagTypeService.isNullableList(type, model),
    };
    const usage = toFlagHelpText(
      toMarkedUsage(
        field.description ?? `The ${field.location} parameter ${wireName}`,
        field.deprecation,
      ),
    );
    if (contentMediaType !== null) {
      return { ...shared, goType: 'string', usage: `${usage} (${contentMediaType} text)` };
    }
    return { ...shared, goType: this.toGoType(type, location, constantValue, model), usage };
  }

  /** The Go type of a flag: a constant's own, a path argument's, or the one its schema has. */
  private toGoType(
    type: TypeReference,
    location: CliFlagLocation,
    constantValue: ICliFlag['constantValue'],
    model: ISdkModel,
  ): string {
    if (constantValue !== null) {
      return this.cliFlagTypeService.toConstantType(constantValue);
    }
    return location === CliFlagLocation.path
      ? this.cliFlagTypeService.toPathFlagType(type, model)
      : this.cliFlagTypeService.toFlagType(type, model);
  }

  /** The flags of an object's fields, `--<outer>.<field>` (M10 appendix A.9). */
  private toInnerFlags(
    { type }: ICliFlagField,
    outerName: string,
    model: ISdkModel,
    usedNames: Set<string>,
  ): ICliInnerFlag[] {
    return this.cliFlagTypeService.listInnerFields(type, model).map((property) => {
      const { cliDataAliases, deprecation, isRequired, type: fieldType, wireName } = property;
      const fieldName = this.toFlagName(wireName, CliFlagLocation.body, model);
      const description = property.description ?? `The field ${wireName} of --${outerName}`;
      return {
        name: takeName(`${outerName}.${fieldName}`, usedNames),
        goType: this.cliFlagTypeService.toFlagType(fieldType, model),
        isNullableList: this.cliFlagTypeService.isNullableList(fieldType, model),
        isRequired,
        allowedValues: listAllowedValues(fieldType, model),
        usage: toFlagHelpText(toMarkedUsage(description, deprecation)),
        wireName,
        dataAliases: cliDataAliases,
      };
    });
  }

  /** Spells a name in kebab case, as `custom_casings` spells its words. */
  private toFlagName(name: string, location: CliFlagLocation, model: ISdkModel): string {
    const kebabName = this.modelNamingService.toSnakeCase(name, model.casing).replaceAll('_', '-');
    return kebabName === '' ? toUncasedFlagName(name, location) : kebabName;
  }
}
