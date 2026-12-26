import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  type JsonValue,
  typescriptTarget,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiParameter, IOpenApiSchema, OpenApiSchemaNode } from '@stainlex/openapi';

import { paginationPurposes } from '../constants/pagination-purposes.constant.js';
import type { IExtensionChoiceRule } from '../interfaces/i-extension-choice-rule.js';
import type { IPaginationPropertyModel } from '../interfaces/i-pagination-property-model.js';
import type { IParameterExtensionSource } from '../interfaces/i-parameter-extension-source.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { ITerraformPropertyModel } from '../interfaces/i-terraform-property-model.js';
import type { PropertyExtensions } from '../interfaces/i-property-extensions.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import type { SchemaExtensionService } from './schema-extension.service.js';

/** The values `x-stainless-terraform-configurability` takes, and its code for any other (F29). */
const configurabilityRule: IExtensionChoiceRule = {
  choices: ['required', 'optional', 'computed', 'computed_optional'],
  code: 'Terraform/XStainlessConfigurabilityInvalid',
};

/** The values `x-stainless-collection-type` takes, and its code for any other (F29). */
const collectionTypeRule: IExtensionChoiceRule = {
  choices: ['list', 'set'],
  code: 'Terraform/XStainlessCollectionInvalid',
};

/** The configurabilities `x-stainless-terraform-always-send` may be set beside (F29). */
const computedConfigurabilities: readonly string[] = ['computed', 'computed_optional'];

/**
 * Reads the extensions a property's (or a parameter's) schema hands to the SDK model for a later
 * feature to act on (F8, D31): its pagination purpose (F13) and its Terraform attribute (F29); and a
 * property's deprecation and excluded targets.
 *
 * @remarks
 * - A property's (and a parameter's) deprecation and excluded targets are read from its schema as
 *   written and from the undeclared component it `$ref`s (`SchemaExtensionService.readUseExtensions`,
 *   M2a task 9), so a `$ref` property is not deprecated by the declared model it names.
 * - `x-stainless-pagination-property` is read for its `purpose`; one without a documented `purpose`
 *   is `OAS/ExtensionShapeInvalid` (Warning). Its other keys act only in a `pagination` scheme's
 *   fragments, which `PaginationSchemeService` reads through {@link toPaginationProperty}; on a spec
 *   schema they are reported as `Config/NotYetHonoured` (Note).
 * - A configurability that is not one of the four, or a collection type that is not `list` or
 *   `set`, is `Terraform/XStainlessConfigurabilityInvalid` or `Terraform/XStainlessCollectionInvalid`
 *   (Warning) and ignored.
 * - `x-stainless-terraform-always-send` that is not a boolean, or sits beside a configurability that
 *   is `required` or `optional`, is `Terraform/XStainlessAlwaysSendInvalid` (Warning) and ignored.
 *   Beside no configurability it is kept: Terraform infers one, possibly computed (UNCONFIRMED, D38).
 */
export class PropertyExtensionService {
  /**
   * @param schemaDiagnosticService - raises the findings located in the spec, once per pointer.
   * @param schemaExtensionService - reads a property's deprecation.
   */
  constructor(
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
    private readonly schemaExtensionService: SchemaExtensionService,
  ) {}

  /**
   * Reads a property schema's carried extensions.
   *
   * @param node - the property's schema.
   * @param jsonPointer - the schema's pointer, where its findings are located.
   * @param context - the schema context, whose declared models stop a `$ref`.
   * @param referenced - the schema the property's bare `$ref` chain ends at, or `null` when it is
   *   not a `$ref` or the chain dangles or loops; its example is read when the property's own schema
   *   has none (OD-57). The chain does not stop at a declared model, so for a property that names one
   *   it is the model's own example, a whole-model value, which the match check still guards.
   * @returns its example, default, pagination purpose, deprecation, excluded targets and Terraform attribute.
   */
  readPropertyExtensions(
    node: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISchemaContext,
    referenced: IOpenApiSchema | null,
  ): PropertyExtensions {
    return {
      example: this.readExample(node) ?? this.readExample(referenced ?? undefined),
      defaultValue:
        (typeof node === 'boolean' ? null : node.default) ?? referenced?.default ?? null,
      paginationPurpose: this.readPaginationPurpose(node, jsonPointer, context),
      ...this.schemaExtensionService.readUseExtensions(node, jsonPointer, context),
      terraform: typeof node === 'boolean' ? null : this.readTerraform(node, jsonPointer, context),
    };
  }

  /**
   * Reads the example a schema documents: its `example`, else the first of its OpenAPI 3.1
   * `examples` (M2c task 123). Reads the schema it is given and never follows a `$ref` itself (a
   * property's caller passes the schema its bare `$ref` chain ends at as a second read, OD-57), and
   * never checks the example against the schema: a test value takes it only when it matches the
   * type.
   *
   * @param node - the schema, if there is one.
   * @returns the example, or `null` when the schema has none. A literal `null` example reads as none,
   *   which is harmless: `null` is valid only for a nullable type, where the derived value is too.
   */
  readExample(node: OpenApiSchemaNode | undefined): JsonValue | null {
    if (typeof node !== 'object') {
      return null;
    }
    const [firstExample] = isJsonArray(node.examples) ? node.examples : [];
    return node.example ?? firstExample ?? null;
  }

  /**
   * Reads a schema's `x-stainless-pagination-property` purpose.
   *
   * @param node - the schema, if there is one.
   * @param jsonPointer - the schema's pointer.
   * @param context - the spec and the collector.
   * @returns the purpose, or `null` when the schema has none.
   */
  readPaginationPurpose(
    node: OpenApiSchemaNode | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): string | null {
    const value = typeof node === 'object' ? node['x-stainless-pagination-property'] : undefined;
    if (value === undefined || !isJsonObject(value)) {
      return null;
    }
    const extensionPointer = `${jsonPointer}/x-stainless-pagination-property`;
    this.reportUnreadPaginationKeys(value, extensionPointer, context);
    const { purpose } = value;
    const { paginationPurpose } = this.toPaginationProperty(value);
    if (paginationPurpose !== null) {
      return paginationPurpose;
    }
    this.schemaDiagnosticService.report(context, {
      code: 'OAS/ExtensionShapeInvalid',
      severity: DiagnosticSeverity.warning,
      message: 'x-stainless-pagination-property must name a documented purpose, so it is ignored.',
      jsonPointer: purpose === undefined ? extensionPointer : `${extensionPointer}/purpose`,
      fix: `Use one of: ${paginationPurposes.join(', ')}.`,
    });
    return null;
  }

  /**
   * Reads an `x-stainless-pagination-property` block (F13): the one place its keys are read, so
   * every reader agrees on what a block says.
   *
   * @param value - the block.
   * @returns its purpose when it is a documented one (else `null`), `from_header` when it is a
   *   string, and `is_top_level_array` and `required` when they are `true`. The caller reports a
   *   key of the wrong shape where the block is written.
   */
  toPaginationProperty(
    value: IJsonObject,
  ): Pick<
    IPaginationPropertyModel,
    'paginationPurpose' | 'fromHeader' | 'isTopLevelArray' | 'isRequired'
  > {
    const { purpose, from_header: fromHeader } = value;
    return {
      paginationPurpose:
        typeof purpose === 'string' && paginationPurposes.includes(purpose) ? purpose : null,
      fromHeader: typeof fromHeader === 'string' ? fromHeader : null,
      isTopLevelArray: value.is_top_level_array === true,
      isRequired: value.required === true,
    };
  }

  /**
   * Reads the fields a path, query, header or cookie parameter carries for F19 and F13: its
   * example (the Parameter Object's, else its schema's, M2c task 123), its description (M2c task 114),
   * its schema's `default`, whether `x-stainless-useDefault` sends it, and its schema's pagination
   * purpose, each from the schema itself or else from the schema its `$ref` chain ends at; and its
   * schema's deprecation and excluded targets, as a property's (M2a task 9, pending row 25).
   *
   * @param source - the parameter, its schema's `$ref` chain end, and where the parameter and its schema
   *   are written.
   * @param context - the schema context, whose declared models stop a `$ref`.
   * @returns the parameter's carried fields. A path parameter is never excluded from typescript:
   *   no source says how a URL segment is left out, so the extension scan reports that skip as not
   *   honoured (UNCONFIRMED). A path parameter's deprecation is not carried either: TypeScript
   *   would tag one written into the params type but not a positional one, which the config decides,
   *   so the scan reports it as not honoured (fix round 1).
   */
  readParameterExtensions(
    source: IParameterExtensionSource,
    context: ISchemaContext,
  ): Pick<
    IParameterModel,
    | 'defaultValue'
    | 'description'
    | 'example'
    | 'isDefaultSent'
    | 'paginationPurpose'
    | 'deprecation'
    | 'excludedTargets'
  > {
    const { parameter, resolved, schemaPointer } = source;
    const { schema } = parameter;
    const isOwnPurpose = schema?.['x-stainless-pagination-property'] !== undefined;
    return {
      ...this.readParameterUse(source, context),
      ...this.readParameterValues(parameter, resolved, context),
      isDefaultSent: parameter['x-stainless-useDefault'] === true,
      paginationPurpose: isOwnPurpose
        ? this.readPaginationPurpose(schema, schemaPointer, context)
        : this.readReferencedPurpose(schema, resolved, context),
    };
  }

  /**
   * Reads the values a parameter documents: its schema's `default`, and its example and description,
   * the Parameter Object's own, else its schema's, else the schema its `$ref` chain ends at (OD-57).
   */
  private readParameterValues(
    parameter: IOpenApiParameter,
    resolved: IOpenApiSchema | null,
    context: ISchemaContext,
  ): Pick<IParameterModel, 'defaultValue' | 'description' | 'example'> {
    const { schema } = parameter;
    return {
      defaultValue: schema?.default ?? resolved?.default ?? null,
      description: this.schemaExtensionService.readParameterDescription(
        parameter,
        resolved,
        context,
      ),
      example:
        parameter.example ?? this.readExample(schema) ?? this.readExample(resolved ?? undefined),
    };
  }

  /**
   * Reads a parameter's deprecation and excluded targets. The deprecation is the Parameter Object's own
   * `deprecated` (M2c task 115), else its schema's, which follows an undeclared `$ref` as a property's
   * does; the excluded targets are its schema's. A path parameter keeps
   * no deprecation and is never excluded from typescript (see {@link readParameterExtensions}).
   */
  private readParameterUse(
    { parameter, parameterPointer, schemaPointer }: IParameterExtensionSource,
    context: ISchemaContext,
  ): Pick<IParameterModel, 'deprecation' | 'excludedTargets'> {
    const use = this.schemaExtensionService.readUseExtensions(
      parameter.schema,
      schemaPointer,
      context,
    );
    return parameter.in === 'path'
      ? {
          deprecation: null,
          excludedTargets: use.excludedTargets.filter((target) => target !== typescriptTarget),
        }
      : {
          ...use,
          deprecation:
            this.schemaExtensionService.readDeprecation(parameter, parameterPointer, context) ??
            use.deprecation,
        };
  }

  /**
   * Reads a parameter's schema with the parameter's own `x-stainless-empty-object` applied to the
   * schema its `$ref` chain ends at: the flag is about that object, not about the reference.
   *
   * @param parameter - the parameter.
   * @param resolved - the schema its schema's `$ref` chain ends at, or `null`.
   * @param context - the schema context, whose declared models a `$ref` may name.
   * @returns the schema to type the parameter from. When it is a `$ref` to a declared model, the
   *   reference is kept with the flag beside it, so the type is the model by name with
   *   `isEmptyObject` set (F19, M58): inlining the model would lose its name.
   */
  applyParameterEmptyObject(
    parameter: IOpenApiParameter,
    resolved: IOpenApiSchema | null,
    context: ISchemaContext,
  ): IOpenApiSchema | undefined {
    const { schema } = parameter;
    if (parameter['x-stainless-empty-object'] !== true || schema === undefined) {
      return schema;
    }
    const isDeclaredModel =
      schema.$ref !== undefined && context.modelNamesByReference.has(schema.$ref);
    return {
      ...(isDeclaredModel ? schema : (resolved ?? schema)),
      'x-stainless-empty-object': true,
    };
  }

  /**
   * Reads the pagination purpose of the schema a parameter schema's `$ref` names, located there.
   */
  private readReferencedPurpose(
    schema: IOpenApiSchema | undefined,
    resolved: IOpenApiSchema | null,
    context: ISpecContext,
  ): string | null {
    const reference = schema?.$ref;
    return reference === undefined || resolved === null
      ? null
      : this.readPaginationPurpose(resolved, reference.slice('#'.length), context);
  }

  /**
   * Reports, at each request-body property, the Terraform extensions its body parameter cannot
   * carry: a parameter has no Terraform attribute (ruling M52; F29 is a phase 5 target).
   *
   * @param properties - the body's properties, with what their Terraform extensions say.
   * @param bodyPointer - where the body's schema is written.
   * @param context - the spec and the collector.
   */
  reportUncarriedTerraform(
    properties: readonly IPropertyModel[],
    bodyPointer: string,
    context: ISpecContext,
  ): void {
    for (const { wireName, terraform } of properties) {
      if (terraform !== null) {
        this.schemaDiagnosticService.report(context, {
          code: 'Config/NotYetHonoured',
          severity: DiagnosticSeverity.note,
          message: `The Terraform extensions of the request-body property ${wireName} are not honoured yet; no generated target writes them.`,
          jsonPointer: `${bodyPointer}/properties/${wireName}`,
          fix: null,
          detail: 'Owner: F29.',
        });
      }
    }
  }

  /**
   * Reports each `x-stainless-pagination-property` key other than `purpose` on a spec schema.
   * Pagination (F13) reads those keys in a scheme's `request` and `response` fragments, the only
   * placement Stainless documents (`openapi-extensions.md:85`); on a spec schema no generated output
   * depends on them, so this is a Note. A spec-schema overlay has no source and is phase 2 (D86).
   */
  private reportUnreadPaginationKeys(
    value: IJsonObject,
    extensionPointer: string,
    context: ISpecContext,
  ): void {
    for (const key of Object.keys(value).filter((name) => name !== 'purpose')) {
      this.schemaDiagnosticService.report(context, {
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.note,
        message: `x-stainless-pagination-property.${key} is honoured in a pagination scheme's request and response fragments only, where Stainless documents it; on a spec schema it is ignored (F13: config placement only, a spec-schema overlay is phase 2).`,
        jsonPointer: `${extensionPointer}/${key}`,
        fix: null,
      });
    }
  }

  /** Reads the three Terraform extensions, or `null` when the schema sets none. */
  private readTerraform(
    node: Exclude<OpenApiSchemaNode, boolean>,
    jsonPointer: string,
    context: ISpecContext,
  ): ITerraformPropertyModel | null {
    const {
      'x-stainless-terraform-configurability': configurability,
      'x-stainless-collection-type': collectionType,
      'x-stainless-terraform-always-send': alwaysSend,
    } = node;
    if (configurability === undefined && collectionType === undefined && alwaysSend === undefined) {
      return null;
    }
    const checkedConfigurability = this.readChoice(
      configurability,
      configurabilityRule,
      `${jsonPointer}/x-stainless-terraform-configurability`,
      context,
    );
    return {
      configurability: checkedConfigurability,
      collectionType: this.readChoice(
        collectionType,
        collectionTypeRule,
        `${jsonPointer}/x-stainless-collection-type`,
        context,
      ),
      isAlwaysSent: this.readAlwaysSend(alwaysSend, checkedConfigurability, jsonPointer, context),
    };
  }

  /**
   * Reads a value that must be one of a list, reporting any other.
   *
   * @returns the value, or `null` when it is absent or not one of the list.
   */
  private readChoice(
    value: JsonValue | undefined,
    rule: IExtensionChoiceRule,
    jsonPointer: string,
    context: ISpecContext,
  ): string | null {
    if (value === undefined) {
      return null;
    }
    if (typeof value === 'string' && rule.choices.includes(value)) {
      return value;
    }
    this.schemaDiagnosticService.report(context, {
      code: rule.code,
      severity: DiagnosticSeverity.warning,
      message: `This value must be one of ${rule.choices.join(', ')}, so it is ignored.`,
      jsonPointer,
      fix: null,
    });
    return null;
  }

  /** Reads `x-stainless-terraform-always-send`, reporting a value or a placement it cannot take. */
  private readAlwaysSend(
    value: JsonValue | undefined,
    configurability: string | null,
    jsonPointer: string,
    context: ISpecContext,
  ): boolean {
    if (value === undefined) {
      return false;
    }
    const isAllowed =
      configurability === null || computedConfigurabilities.includes(configurability);
    if (typeof value === 'boolean' && isAllowed) {
      return value;
    }
    this.schemaDiagnosticService.report(context, {
      code: 'Terraform/XStainlessAlwaysSendInvalid',
      severity: DiagnosticSeverity.warning,
      message:
        'x-stainless-terraform-always-send must be true or false, on a computed or computed_optional attribute, so it is ignored.',
      jsonPointer: `${jsonPointer}/x-stainless-terraform-always-send`,
      fix: null,
    });
    return false;
  }
}
