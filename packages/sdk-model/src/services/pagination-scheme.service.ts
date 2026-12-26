import {
  type IJsonObject,
  type IPaginationSchemeConfig,
  isJsonObject,
  type JsonValue,
  type KeyPathService,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { primitiveKindBySchemaType } from '../constants/primitive-kind-by-schema-type.constant.js';
import { PaginationKind } from '../enums/pagination-kind.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IConfigFinding } from '../interfaces/i-config-finding.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IPaginationFragmentScope } from '../interfaces/i-pagination-fragment-scope.js';
import type { IPaginationPropertyModel } from '../interfaces/i-pagination-property-model.js';
import type { IPaginationSchemeModel } from '../interfaces/i-pagination-scheme-model.js';
import type { IPrimitiveTypeReference } from '../interfaces/i-primitive-type-reference.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { PaginationPurposeCheckService } from './pagination-purpose-check.service.js';
import type { PropertyExtensionService } from './property-extension.service.js';

/** The extension that gives a fragment its role. */
const paginationPropertyKey = 'x-stainless-pagination-property';

/**
 * The name a single scheme takes when it writes none: `page`, written `Page`, as the reference SDK
 * names its first page class (UNCONFIRMED, D38: what Stainless names an unnamed scheme is not
 * documented).
 */
const unnamedSchemeName = 'page';

/** The type of a fragment that states none, and of an array fragment's items. */
const unknownType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * Reads the config's `pagination` into the SDK model's page schemes (F13): one scheme or a list,
 * each with its `request` and `response` fragments read into fields.
 *
 * @remarks
 * - Each fragment's `x-stainless-pagination-property` block is read by
 *   `PropertyExtensionService.toPaginationProperty`, the one reader of the extension. Findings are
 *   located at the config key, because the fragment lives in `stainless.yml`.
 * - A fragment's own `properties` are read as nested fields, and an array's `items.properties` as
 *   fields of each item, which is where `cursor_item_id` sits.
 * - A fragment is typed from its `type` alone: a primitive, an array or an object of its fields.
 * - A second scheme of a name already taken is `Pagination/DuplicateName` (Warning) and ignored. A
 *   scheme with no valid `type`, or no `name` in the list form, is `Config/SchemaViolation`. A
 *   scheme whose purposes fail a `PaginationPurposeCheckService` check is reported and left out,
 *   so no method pages by a scheme that cannot page. A scheme that would page forever past empty
 *   pages keeps paging, but with `continue_on_empty_items` refused
 *   (`PaginationPurposeCheckService.checkEmptyPageStop`).
 */
export class PaginationSchemeService {
  /**
   * @param propertyExtensionService - reads each `x-stainless-pagination-property` block.
   * @param paginationPurposeCheckService - checks each scheme's purposes.
   * @param keyPathService - writes each field's key path and locates every finding.
   */
  constructor(
    private readonly propertyExtensionService: PropertyExtensionService,
    private readonly paginationPurposeCheckService: PaginationPurposeCheckService,
    private readonly keyPathService: KeyPathService,
  ) {}

  /**
   * Builds every scheme that passes its checks, in config order.
   *
   * @param context - the config, its document and key order, and the collector.
   * @returns the schemes; empty when the config has no `pagination`.
   */
  buildSchemes(context: IModelDeclarationContext): IPaginationSchemeModel[] {
    const { pagination } = context.config;
    if (pagination === undefined) {
      return [];
    }
    const isList = Array.isArray(pagination);
    const entries: readonly IPaginationSchemeConfig[] = isList ? pagination : [pagination];
    const schemes: IPaginationSchemeModel[] = [];
    entries.forEach((entry, index) => {
      const tokens = isList
        ? ['pagination', this.keyPathService.toToken(String(index), true)]
        : ['pagination'];
      const scheme = this.buildScheme(entry, tokens, isList, context);
      if (scheme !== null && schemes.some(({ name }) => name === scheme.name)) {
        this.report(context, {
          code: 'Pagination/DuplicateName',
          severity: DiagnosticSeverity.warning,
          message: `Another pagination scheme is already named ${scheme.name}, so this one is ignored.`,
          keyTokens: [...tokens, 'name'],
          fix: 'Give each scheme its own name.',
        });
      } else if (scheme !== null) {
        schemes.push(scheme);
      }
    });
    return schemes;
  }

  /** Builds one scheme, or returns `null` when it cannot page. */
  private buildScheme(
    entry: IPaginationSchemeConfig,
    tokens: readonly string[],
    isList: boolean,
    context: IModelDeclarationContext,
  ): IPaginationSchemeModel | null {
    const kind = this.resolveKind(entry, tokens, isList, context);
    if (kind === null) {
      return null;
    }
    const scheme: IPaginationSchemeModel = {
      name: entry.name ?? unnamedSchemeName,
      kind,
      description: entry.description ?? null,
      paramLocation:
        entry.param_location === 'body' ? ParameterLocation.body : ParameterLocation.query,
      continuesOnEmptyItems: entry.continue_on_empty_items === true,
      requestProperties: this.readFragments(
        entry.request,
        { tokens: [...tokens, 'request'], path: [], isItemField: false },
        context,
      ),
      responseProperties: this.readFragments(
        entry.response,
        { tokens: [...tokens, 'response'], path: [], isItemField: false },
        context,
      ),
    };
    const findings = this.paginationPurposeCheckService.checkScheme(scheme, tokens);
    findings.forEach((finding) => {
      this.report(context, finding);
    });
    if (findings.length > 0) {
      return null;
    }
    const emptyPageFinding = this.paginationPurposeCheckService.checkEmptyPageStop(scheme, tokens);
    if (emptyPageFinding === null) {
      return scheme;
    }
    this.report(context, emptyPageFinding);
    return { ...scheme, continuesOnEmptyItems: false };
  }

  /**
   * Reads a scheme's page type, reporting a scheme with no valid `type`, or no `name` in the list
   * form, as `Config/SchemaViolation`.
   *
   * @returns the kind, or `null` when the scheme cannot be built.
   */
  private resolveKind(
    entry: IPaginationSchemeConfig,
    tokens: readonly string[],
    isList: boolean,
    context: IModelDeclarationContext,
  ): PaginationKind | null {
    const kind = Object.values(PaginationKind).find((value) => value === entry.type);
    const isNameMissing = isList && entry.name === undefined;
    if (kind !== undefined && !isNameMissing) {
      return kind;
    }
    this.report(context, {
      code: 'Config/SchemaViolation',
      severity: DiagnosticSeverity.error,
      message: `This pagination scheme has no valid ${kind === undefined ? 'type' : 'name'}, so it is not built.`,
      keyTokens: tokens,
      fix: null,
    });
    return null;
  }

  /**
   * Reads the fragments one key holds, each followed by its nested fields.
   *
   * @param holder - the fragments by wire name, if the key is a mapping.
   * @param scope - where they sit.
   * @param context - the config's key order and the collector.
   * @returns the fields, in config order.
   */
  private readFragments(
    holder: JsonValue | undefined,
    scope: IPaginationFragmentScope,
    context: IModelDeclarationContext,
  ): IPaginationPropertyModel[] {
    if (holder === undefined || !isJsonObject(holder)) {
      return [];
    }
    return context.keyOrder.listChildNames(scope.tokens).flatMap((wireName) => {
      const value = holder[wireName];
      const fragment = value !== undefined && isJsonObject(value) ? value : {};
      const tokens = [...scope.tokens, wireName];
      const path = [...scope.path, wireName];
      const children = this.readChildren(fragment, { ...scope, tokens, path }, context);
      const ownFields = children.filter((child) => child.path.length === path.length + 1);
      const property: IPaginationPropertyModel = {
        wireName,
        specPointer: this.keyPathService.format(tokens),
        type: this.buildNullableFragmentType(fragment, ownFields),
        description: typeof fragment.description === 'string' ? fragment.description : null,
        example: null,
        terraform: null,
        defaultValue: null,
        cliDataAliases: [],
        deprecation: null,
        excludedTargets: [],
        isReadOnly: false,
        isWriteOnly: false,
        path,
        isItemField: scope.isItemField,
        ...this.readBlock(fragment, tokens, context),
      };
      return [property, ...children];
    });
  }

  /** Reads a fragment's nested fields: an object's `properties`, or an array item's. */
  private readChildren(
    fragment: IJsonObject,
    scope: IPaginationFragmentScope,
    context: IModelDeclarationContext,
  ): IPaginationPropertyModel[] {
    if (fragment.type === 'object') {
      return this.readFragments(
        fragment.properties,
        { ...scope, tokens: [...scope.tokens, 'properties'] },
        context,
      );
    }
    const { items } = fragment;
    if (fragment.type === 'array' && items !== undefined && isJsonObject(items)) {
      return this.readFragments(
        items.properties,
        { tokens: [...scope.tokens, 'items', 'properties'], path: [], isItemField: true },
        context,
      );
    }
    return [];
  }

  /**
   * Reads a fragment's `x-stainless-pagination-property`, reporting a purpose that is not a
   * documented one, which is ignored.
   */
  private readBlock(
    fragment: IJsonObject,
    tokens: readonly string[],
    context: IModelDeclarationContext,
  ): Pick<
    IPaginationPropertyModel,
    'paginationPurpose' | 'fromHeader' | 'isTopLevelArray' | 'isRequired'
  > {
    const block = fragment[paginationPropertyKey];
    if (block === undefined || !isJsonObject(block)) {
      return {
        paginationPurpose: null,
        fromHeader: null,
        isTopLevelArray: false,
        isRequired: false,
      };
    }
    const read = this.propertyExtensionService.toPaginationProperty(block);
    if (read.paginationPurpose === null) {
      this.report(context, {
        code: 'OAS/ExtensionShapeInvalid',
        severity: DiagnosticSeverity.warning,
        message: `${paginationPropertyKey} must name a documented purpose, so it is ignored.`,
        keyTokens: [...tokens, paginationPropertyKey, 'purpose'],
        fix: null,
      });
    }
    return read;
  }

  /**
   * Types a fragment and reads whether it may be `null`. The `request` and `response` maps are
   * OpenAPI-style property maps (F13), so OpenAPI 3.0's `nullable: true` makes a field nullable, as
   * the reference SDK's `PageCursorParams.page?: string | null` is. An `anyOf` with a `{ type: null }`
   * variant is read the same way, typed by its first other variant (UNCONFIRMED: no Stainless
   * example of an `anyOf` fragment is recorded).
   */
  private buildNullableFragmentType(
    fragment: IJsonObject,
    properties: readonly IPaginationPropertyModel[],
  ): TypeReference {
    const variants = Array.isArray(fragment.anyOf) ? fragment.anyOf.filter(isJsonObject) : [];
    const typedVariant = variants.find((variant) => variant.type !== 'null');
    const isNullable = fragment.nullable === true || variants.some(({ type }) => type === 'null');
    return { ...this.buildFragmentType(typedVariant ?? fragment, properties), isNullable };
  }

  /** Types a fragment from its `type`: a primitive, an array of unknown items, or an object. */
  private buildFragmentType(
    fragment: IJsonObject,
    properties: readonly IPaginationPropertyModel[],
  ): TypeReference {
    if (fragment.type === 'array') {
      return {
        kind: TypeReferenceKind.array,
        items: unknownType,
        minItems: null,
        maxItems: null,
        isNullable: false,
        namingOverrides: [],
      };
    }
    if (fragment.type === 'object') {
      return {
        kind: TypeReferenceKind.object,
        properties,
        additionalProperties: null,
        isClosed: false,
        composedModels: [],
        unmergedTypes: [],
        objectConstraints: null,
        isNullable: false,
        description: null,
        isEmptyObject: false,
        nestedName: null,
        hasArraySuffix: false,
        namingOverrides: [],
      };
    }
    const primitive =
      typeof fragment.type === 'string' ? primitiveKindBySchemaType.get(fragment.type) : undefined;
    return { ...unknownType, primitive: primitive ?? PrimitiveKind.unknown };
  }

  /** Raises one finding at the config key it is about. */
  private report(context: IModelDeclarationContext, finding: IConfigFinding): void {
    context.collector.add({
      code: finding.code,
      severity: finding.severity,
      message: finding.message,
      location: this.keyPathService.locateConfigKey(context.configDocument, finding.keyTokens),
      target: null,
      fix: finding.fix,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
    });
  }
}
