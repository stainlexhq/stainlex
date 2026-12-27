import { isJsonArray, type JsonValue, languageNames } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type {
  IOpenApiParameter,
  IOpenApiSchema,
  OpenApiSchemaNode,
  ReferenceResolverService,
} from '@stainlex/openapi';

import {
  onlyExtensionName,
  skipExtensionName,
  skipExtensionNames,
} from '../constants/target-inclusion-extensions.constant.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IDeprecatableNode } from '../interfaces/i-deprecatable-node.js';
import type { IDeprecationModel } from '../interfaces/i-deprecation-model.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { ITargetInclusion } from '../interfaces/i-target-inclusion.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { NamingOverrideExtensionService } from './naming-override-extension.service.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import type { TargetAttributeService } from './target-attribute.service.js';

/**
 * Reads the extensions any schema carries, wherever it sits (F7, F8, F21):
 * `x-stainless-typescript-use-array-suffix`, the deprecation of a schema or an operation, and the
 * targets a schema is excluded from.
 *
 * @remarks
 * - A deprecation is `deprecated: true`, with its `x-stainless-deprecation-message` or `''`. A
 *   message beside no `deprecated: true` is `Schema/DeprecationMessageWithoutDeprecation` (Warning)
 *   and ignored, at every placement that reads one: a declared model, a property, a union variant
 *   and an operation (ruling R24).
 * - `x-stainless-naming` is read, and handed to the type that carries it, by
 *   `NamingOverrideExtensionService`.
 * - `x-stainless-typescript-use-array-suffix` marks the object built from its schema, so as an
 *   array's item it is named its property's singular plus `Item` (Cloudflare's `Request.RequestItem`;
 *   erratum 33-R2, ruling R15). On another kind of schema nothing is named, so it changes nothing.
 *   On a declared model's schema its effect is UNCONFIRMED, and the extension scan reports it as
 *   not honoured there.
 * - The targets a schema is excluded from: `x-stainless-skip` and `x-stainless-model-skip` (`true` or
 *   a language list) and `x-stainless-model-only` (a language list), read on a declared model's
 *   schema, a property's and a union variant's. They resolve as a resource's `skip` and `only` do,
 *   in the config reference's language order with `node` read as `typescript`: `skip` wins over
 *   `only` (D47). A malformed extension is `Model/XStainlessInvalidSyntax` and ignored.
 * - A use of a component schema (a property, a union variant or a parameter's own schema that `$ref`s
 *   it, directly or as its lone `allOf` entry) takes the component's skip and deprecation too, unless
 *   the component is a declared model, which carries its own (F-3, confirmed against Cloudflare's
 *   `app_count`, `advertised` and `is_pending_reconnect`, task-9 research). The `$ref` is followed
 *   one hop: a component that is itself a bare `$ref` passes nothing on, and the extension scan
 *   reports the deeper one not honoured. An `allOf` entry with `x-stainless-skip: true` skips the
 *   whole schema it composes (ruling 9-a, Cloudflare's `created_at` and `last_seen_at`).
 */
export class SchemaExtensionService {
  /**
   * @param schemaDiagnosticService - raises the findings located in the spec, once per pointer.
   * @param targetAttributeService - resolves the targets a schema is excluded from.
   * @param namingOverrideExtensionService - reads a schema's naming overrides and hands them to the
   *   type that carries them.
   * @param referenceResolverService - looks up the component schema a use `$ref`s.
   */
  constructor(
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
    private readonly targetAttributeService: TargetAttributeService,
    private readonly namingOverrideExtensionService: NamingOverrideExtensionService,
    private readonly referenceResolverService: ReferenceResolverService,
  ) {}

  /**
   * Reads the target inclusion a schema's extensions give it.
   *
   * @param node - the schema as written, if there is one.
   * @param jsonPointer - where it is written; a malformed extension is reported under it.
   * @param context - the spec and the collector.
   * @returns its `skip`, from `x-stainless-skip` and `x-stainless-model-skip`, and its `only`, from
   *   `x-stainless-model-only`; a key the schema does not set stays unset.
   */
  readInclusion(
    node: OpenApiSchemaNode | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): ITargetInclusion {
    const schema = typeof node === 'object' ? node : undefined;
    const skips = skipExtensionNames.map((name) => {
      const skip = this.readSkipExtension(schema?.[name], name, jsonPointer, context);
      return skip === undefined ? {} : { skip };
    });
    const only = this.readOnlyExtension(
      schema?.[onlyExtensionName],
      `${jsonPointer}/${onlyExtensionName}`,
      context,
    );
    return this.targetAttributeService.mergeInclusions(
      ...skips,
      only === undefined ? {} : { only },
    );
  }

  /**
   * Resolves the targets a property or union variant is excluded from by its schema's extensions.
   *
   * @param node - the property's or variant's schema as written.
   * @param jsonPointer - where it is written, which locates the findings.
   * @param context - the spec and the collector.
   * @param inheritedTargets - the targets already excluded by another carrier, united with the
   *   schema's own (M2a task 9: a request body's, a use's); none by default.
   * @returns the targets, in the config reference's order; `Unsupported/SkipAndOnly` (Warning) is
   *   raised once when the schema sets both.
   */
  resolveExcludedTargets(
    node: OpenApiSchemaNode | undefined,
    jsonPointer: string,
    context: ISpecContext,
    inheritedTargets: readonly string[] = [],
  ): string[] {
    return this.targetAttributeService.resolveExcludedTargets(
      this.readInclusion(node, jsonPointer, context),
      inheritedTargets,
      () => {
        this.reportSkipAndOnly(jsonPointer, context);
      },
    );
  }

  /**
   * Reads the deprecation and the excluded targets of a use of a schema: a property, a union variant
   * or a parameter's own schema (M2a task 9; F-3, ruling 9-a).
   *
   * @param written - the use's schema as written.
   * @param jsonPointer - where it is written.
   * @param context - the schema context, whose declared models stop the `$ref`.
   * @returns the deprecation, the use's own else the component's; and the excluded targets, the
   *   use's and the component's each resolved alone and then united, so an `only` on one never widens
   *   the other (both UNCONFIRMED: no Cloudflare instance), each widened to every target by an
   *   `allOf` entry with `x-stainless-skip: true`.
   */
  readUseExtensions(
    written: OpenApiSchemaNode | undefined,
    jsonPointer: string,
    context: ISchemaContext,
  ): Pick<IPropertyModel, 'deprecation' | 'excludedTargets'> {
    const schema = typeof written === 'object' ? written : undefined;
    const ownTargets = this.resolveComposedTargets(schema, jsonPointer, context, []);
    const ownDeprecation = this.readDeprecation(schema, jsonPointer, context);
    const reference = schema?.$ref ?? this.readLoneEntryReference(schema);
    const component = this.findUndeclaredComponent(reference, context);
    if (reference === undefined || component === null) {
      return { deprecation: ownDeprecation, excludedTargets: ownTargets };
    }
    const componentPointer = reference.slice('#'.length);
    return {
      deprecation: ownDeprecation ?? this.readDeprecation(component, componentPointer, context),
      excludedTargets: this.resolveComposedTargets(
        component,
        componentPointer,
        context,
        ownTargets,
      ),
    };
  }

  /**
   * Reports a schema that sets both a skip and an only extension, once per pointer.
   *
   * @param jsonPointer - the schema's pointer.
   * @param context - the spec and the collector.
   */
  reportSkipAndOnly(jsonPointer: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'Unsupported/SkipAndOnly',
      severity: DiagnosticSeverity.warning,
      message: 'This schema sets both skip and only, so only skip applies.',
      jsonPointer,
      fix: 'Remove only, or remove skip.',
    });
  }

  /**
   * Reports a malformed `x-stainless-*` model extension, which is ignored.
   *
   * @param jsonPointer - the extension's pointer.
   * @param problem - what is wrong, as a sentence opening.
   * @param context - the spec and the collector.
   */
  reportInvalidSyntax(jsonPointer: string, problem: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'Model/XStainlessInvalidSyntax',
      severity: DiagnosticSeverity.warning,
      message: `${problem}, so it is ignored.`,
      jsonPointer,
      fix: null,
    });
  }

  /**
   * Reads the deprecation message of a schema or an operation.
   *
   * @param node - the schema or operation as written, if there is one.
   * @param jsonPointer - where it is written; a message with no `deprecated: true` is reported
   *   under `/x-stainless-deprecation-message` there.
   * @param context - the spec and the collector.
   * @returns the message, `''` for a deprecation without one, or `null` when it is not deprecated.
   */
  readDeprecationMessage(
    node: IDeprecatableNode | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): string | null {
    const message = node?.['x-stainless-deprecation-message'];
    const hasMessage = typeof message === 'string';
    if (node?.deprecated === true) {
      return hasMessage ? message : '';
    }
    if (hasMessage) {
      this.schemaDiagnosticService.report(context, {
        code: 'Schema/DeprecationMessageWithoutDeprecation',
        severity: DiagnosticSeverity.warning,
        message:
          'x-stainless-deprecation-message is set but deprecated is not true, so it is ignored.',
        jsonPointer: `${jsonPointer}/x-stainless-deprecation-message`,
        fix: 'Add deprecated: true, or remove the message.',
      });
    }
    return null;
  }

  /**
   * Reads the deprecation of a schema or an operation as the message every target shares.
   *
   * @param node - the schema or operation as written, if there is one.
   * @param jsonPointer - where it is written.
   * @param context - the spec and the collector.
   * @returns the deprecation, or `null` when it is not deprecated.
   */
  readDeprecation(
    node: IDeprecatableNode | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): IDeprecationModel | null {
    const message = this.readDeprecationMessage(node, jsonPointer, context);
    return message === null ? null : { defaultMessage: message, byTarget: [] };
  }

  /**
   * Hands a schema's extensions to the type built from it: its naming overrides, when that type
   * carries them, and the array suffix, when it is an object.
   *
   * @param type - the type built from the schema.
   * @param node - the schema as written; a `$ref` here names another schema's type.
   * @param jsonPointer - where the schema is written.
   * @param context - the schema context, whose `ownModelPointer` is a declared model's root.
   * @returns the type, with what the schema's extensions say about it.
   */
  applySchemaExtensions(
    type: TypeReference,
    node: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISchemaContext,
  ): TypeReference {
    const named = this.namingOverrideExtensionService.applyNamingOverrides(
      type,
      node,
      jsonPointer,
      context,
    );
    const hasArraySuffix =
      typeof node === 'object' && node['x-stainless-typescript-use-array-suffix'] === true;
    return hasArraySuffix &&
      !this.namingOverrideExtensionService.isReference(node) &&
      named.kind === TypeReferenceKind.object
      ? { ...named, hasArraySuffix }
      : named;
  }

  /**
   * Resolves a schema's excluded targets, united with those already excluded, every target when an
   * `allOf` entry carries `x-stainless-skip: true` (ruling 9-a; its list form is not read).
   */
  private resolveComposedTargets(
    schema: IOpenApiSchema | undefined,
    jsonPointer: string,
    context: ISpecContext,
    inheritedTargets: readonly string[],
  ): string[] {
    const isSkippedByEntry = (schema?.allOf ?? []).some(
      (entry) => typeof entry === 'object' && entry[skipExtensionName] === true,
    );
    return this.resolveExcludedTargets(schema, jsonPointer, context, [
      ...inheritedTargets,
      ...(isSkippedByEntry ? this.targetAttributeService.listTargets() : []),
    ]);
  }

  /**
   * Reads a parameter's description: the Parameter Object's own, else its schema's, else the schema
   * its `$ref` chain ends at (M2c task 114, OD-57), unless the schema is a `$ref` to a declared
   * model: that description documents the model's type, not each field that uses it (OD-71).
   *
   * @param parameter - the parameter.
   * @param resolved - the schema its schema's `$ref` chain ends at, or `null`.
   * @param context - the schema context, whose declared models stop a `$ref`.
   * @returns the description, or `null`.
   */
  readParameterDescription(
    parameter: IOpenApiParameter,
    resolved: IOpenApiSchema | null,
    context: ISchemaContext,
  ): string | null {
    const { schema } = parameter;
    const isDeclaredModel = context.modelNamesByReference.has(schema?.$ref ?? '');
    return (
      parameter.description ??
      schema?.description ??
      this.readUndeclaredDescription(resolved, isDeclaredModel)
    );
  }

  /**
   * Reads the description of the schema a `$ref` chain ends at, unless the chain starts at a declared
   * model. Split out of `readParameterDescription` to keep its complexity within the cap.
   */
  private readUndeclaredDescription(
    resolved: IOpenApiSchema | null,
    isDeclaredModel: boolean,
  ): string | null {
    return isDeclaredModel ? null : (resolved?.description ?? null);
  }

  /**
   * Reads a schema's `default`: its own, else that of the schema it refers to, by a bare `$ref` or by an `allOf` of one
   * part, which is how OpenAPI 3.0 adds a description to a `$ref`.
   *
   * @param node - the schema, if there is one.
   * @param context - the spec.
   * @param followed - the references followed so far, so a loop ends.
   * @returns the default, or `null` for none, as for a literal `null`.
   */
  readDefault(
    node: OpenApiSchemaNode | undefined,
    context: ISpecContext,
    followed: readonly string[] = [],
  ): JsonValue | null {
    if (typeof node !== 'object') {
      return null;
    }
    const { default: own, $ref: reference } = node;
    if (own !== undefined) {
      return own;
    }
    if (reference === undefined) {
      return this.readDefault(this.findLoneEntry(node), context, followed);
    }
    const target = followed.includes(reference)
      ? null
      : this.referenceResolverService.lookUp(context.spec, reference);
    return this.readDefault(target ?? undefined, context, [...followed, reference]);
  }

  /**
   * Reads the default of a parameter's schema. One the SDK sends (`x-stainless-useDefault`) is not read through an
   * `allOf`, as that would change what the SDK sends; the documentation shows any other.
   *
   * @param parameter - the parameter.
   * @param resolved - the schema its schema's `$ref` chain ends at, or `null`.
   * @param context - the spec.
   * @returns the default, or `null` for none.
   */
  readParameterDefault(
    parameter: IOpenApiParameter,
    resolved: IOpenApiSchema | null,
    context: ISpecContext,
  ): JsonValue | null {
    const { schema } = parameter;
    return parameter['x-stainless-useDefault'] === true
      ? (schema?.default ?? resolved?.default ?? null)
      : this.readDefault(schema, context);
  }

  /**
   * Looks up the component a use `$ref`s, unless it is a declared model, which carries its own
   * extensions (F-3: stop at a declared model).
   */
  private findUndeclaredComponent(
    reference: string | undefined,
    context: ISchemaContext,
  ): IOpenApiSchema | null {
    return reference === undefined || context.modelNamesByReference.has(reference)
      ? null
      : this.referenceResolverService.lookUp(context.spec, reference);
  }

  /** Reads the `$ref` of a schema's lone `allOf` entry, which stands for the schema (F-3). */
  private readLoneEntryReference(schema: IOpenApiSchema | undefined): string | undefined {
    const entry = this.findLoneEntry(schema);
    return typeof entry === 'object' ? entry.$ref : undefined;
  }

  /** Finds the one part of an `allOf` that has no other. */
  private findLoneEntry(schema: IOpenApiSchema | undefined): OpenApiSchemaNode | undefined {
    const entries = schema?.allOf ?? [];
    return entries.length === 1 ? entries[0] : undefined;
  }

  /** Reads a `true`-or-language-list skip extension; `false` and an absent value are unset. */
  private readSkipExtension(
    value: JsonValue | undefined,
    name: string,
    schemaPointer: string,
    context: ISpecContext,
  ): boolean | readonly string[] | undefined {
    if (value === undefined || value === false) {
      return undefined;
    }
    if (value === true || this.isLanguageList(value)) {
      return value;
    }
    this.reportInvalidSyntax(
      `${schemaPointer}/${name}`,
      `${name} must be true or a list of languages`,
      context,
    );
    return undefined;
  }

  /** Reads a language-list `only` extension. */
  private readOnlyExtension(
    value: JsonValue | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): readonly string[] | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (this.isLanguageList(value)) {
      return value;
    }
    this.reportInvalidSyntax(
      jsonPointer,
      'x-stainless-model-only must be a list of languages',
      context,
    );
    return undefined;
  }

  /** Whether an extension value, read from an untrusted spec, really is a list of known languages. */
  private isLanguageList(value: JsonValue): value is readonly string[] {
    return (
      isJsonArray(value) &&
      value.every((item) => typeof item === 'string' && languageNames.includes(item))
    );
  }
}
