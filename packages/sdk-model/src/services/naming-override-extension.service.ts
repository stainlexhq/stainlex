import { isJsonObject, languageNames, nodeTargetSynonyms } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { OpenApiSchemaNode } from '@stainlex/openapi';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IArrayTypeReference } from '../interfaces/i-array-type-reference.js';
import type { IEnumTypeReference } from '../interfaces/i-enum-type-reference.js';
import type { INamingOverrideCarrier } from '../interfaces/i-naming-override-carrier.js';
import type { INamingOverrideModel } from '../interfaces/i-naming-override-model.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { IUnionTypeReference } from '../interfaces/i-union-type-reference.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';

/** A name category of `x-stainless-naming`, such as `type_name`: a snake_case word, never a number. */
const nameCategoryPattern = /^[a-z][a-z0-9_]*$/;

/** The pointer of a `oneOf` or `anyOf` entry: a union variant, which carries what its type cannot. */
const unionVariantPointerPattern = /\/(?:oneOf|anyOf)\/\d+$/;

/**
 * Reads a schema's `x-stainless-naming` and hands the overrides to the type that carries them (F7).
 *
 * @remarks
 * - `x-stainless-naming` maps a language to a mapping of name category to name. A key that is not a
 *   language, a category that is not a snake_case name (the categories are UNCONFIRMED, D38), or a
 *   name that is not a string, is `OAS/ExtensionShapeInvalid` (Warning) and skipped; so no key is
 *   integer-like and the order is the spec's (P3). `node` is read as `typescript`.
 * - It is honoured on schemas only: component and property schemas, inline union variants and array
 *   `items`, as the extensions reference documents and the Anthropic spec uses it. No source places
 *   it on an operation, which the extension scan reports as `OAS/ExtensionMisplaced` (erratum 33-R1,
 *   ruling R14).
 * - Each schema's overrides have one carrier: the type built from it when that is an object, union,
 *   enum or array; else the union variant it is (a `$ref`, a constant or a scalar variant); else
 *   nothing, and they are `Config/NotYetHonoured`, never dropped (P1). The root of a declared
 *   model's type leaves them to the model. This single-carrier rule is UNCONFIRMED (D38): only
 *   where an override may stand is researched (Q14), not which type takes it.
 */
export class NamingOverrideExtensionService {
  /**
   * @param schemaDiagnosticService - raises the findings located in the spec, once per pointer.
   */
  constructor(private readonly schemaDiagnosticService: SchemaDiagnosticService) {}

  /**
   * Reads a schema's `x-stainless-naming`.
   *
   * @param node - the schema, if there is one.
   * @param schemaPointer - the schema's pointer; its findings sit under `/x-stainless-naming`.
   * @param context - the spec and the collector.
   * @returns one override per language and category, in the order the spec writes them.
   */
  readNamingOverrides(
    node: OpenApiSchemaNode | undefined,
    schemaPointer: string,
    context: ISpecContext,
  ): INamingOverrideModel[] {
    const value = typeof node === 'object' ? node['x-stainless-naming'] : undefined;
    if (value === undefined || !isJsonObject(value)) {
      return [];
    }
    const jsonPointer = `${schemaPointer}/x-stainless-naming`;
    return Object.entries(value).flatMap(([language, names]) => {
      if (!languageNames.includes(language) || !isJsonObject(names)) {
        this.reportShape(
          `${jsonPointer}/${language}`,
          'a mapping of name category to name, under a known language',
          context,
        );
        return [];
      }
      return Object.entries(names).flatMap(([category, name]) => {
        if (typeof name !== 'string' || !nameCategoryPattern.test(category)) {
          this.reportShape(`${jsonPointer}/${language}/${category}`, 'a string', context);
          return [];
        }
        return [{ target: nodeTargetSynonyms[language] ?? language, category, name }];
      });
    });
  }

  /**
   * Hands a schema's naming overrides to the type built from it, when that type carries them.
   *
   * @param type - the type built from the schema.
   * @param node - the schema as written: a `$ref` here names another schema's type, so its own
   *   overrides never go to that type.
   * @param jsonPointer - where the schema is written.
   * @param context - the schema context, whose `ownModelPointer` is a declared model's root.
   * @returns the type, with the overrides after any it already carries; unchanged when the schema
   *   has none, is a declared model's root, or is a union variant that carries them itself. An
   *   override nothing carries is `Config/NotYetHonoured`: an Error when it names TypeScript, whose
   *   output it would change, else a Note.
   */
  applyNamingOverrides(
    type: TypeReference,
    node: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISchemaContext,
  ): TypeReference {
    const overrides = this.readNamingOverrides(node, jsonPointer, context);
    if (overrides.length === 0 || jsonPointer === context.ownModelPointer) {
      return type;
    }
    if (!this.isReference(node) && this.isCarrier(type)) {
      this.updateCarrier(context, jsonPointer, 1);
      return { ...type, namingOverrides: [...type.namingOverrides, ...overrides] };
    }
    if (!unionVariantPointerPattern.test(jsonPointer)) {
      this.reportUncarried(overrides, jsonPointer, context);
    }
    // A union variant carries them, or `reportCollapsedVariantNamingOverrides` reports them.
    return type;
  }

  /**
   * Reads the naming overrides a union variant carries itself: its schema's, when its type cannot.
   *
   * @param type - the variant's type.
   * @param written - the variant's schema as written.
   * @param jsonPointer - where it is written.
   * @param context - the spec and the collector.
   * @returns the overrides, or none when its type carries them.
   */
  readVariantNamingOverrides(
    type: TypeReference,
    written: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISpecContext,
  ): INamingOverrideModel[] {
    const isCarriedByType = !this.isReference(written) && this.isCarrier(type);
    return isCarriedByType ? [] : this.readNamingOverrides(written, jsonPointer, context);
  }

  /**
   * Reports the naming overrides of the one non-null entry a union collapses to: no union variant
   * is built to carry them, so they are reported unless the entry's own type carries them.
   *
   * @param type - the entry's type, which the collapsed union is.
   * @param written - the entry's schema as written.
   * @param jsonPointer - where it is written.
   * @param context - the spec and the collector.
   */
  reportCollapsedVariantNamingOverrides(
    type: TypeReference,
    written: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISchemaContext,
  ): void {
    this.reportUncarried(
      this.readVariantNamingOverrides(type, written, jsonPointer, context),
      jsonPointer,
      context,
    );
  }

  /**
   * Reports a schema's naming overrides where nothing carries them: a request body read only for
   * its fields, whose params type is a name, not a type.
   *
   * @param node - the schema.
   * @param jsonPointer - where it is written.
   * @param context - the spec and the collector.
   */
  reportUncarriedNamingOverrides(
    node: OpenApiSchemaNode,
    jsonPointer: string,
    context: ISchemaContext,
  ): void {
    this.reportUncarried(
      this.readNamingOverrides(node, jsonPointer, context),
      jsonPointer,
      context,
    );
  }

  /**
   * Withdraws a union's carried overrides when normalizer V1 merges it into another union: the type
   * built from it is not written, so its overrides are carried only if another use of the schema
   * carries them. The report waits for the build's end, so it does not depend on which use the build
   * reaches first.
   *
   * @param overrides - the merged union's own overrides.
   * @param jsonPointer - the pointer of the merged union's schema.
   * @param context - the build's carriers.
   */
  withdrawMergedOverrides(
    overrides: readonly INamingOverrideModel[],
    jsonPointer: string,
    context: ISchemaContext,
  ): void {
    if (overrides.length > 0) {
      this.updateCarrier(context, jsonPointer, -1, overrides);
    }
  }

  /**
   * Reports, once the build has walked every use, the overrides of each union normalizer V1 merged
   * away that no direct use carried (`reportUncarried`).
   *
   * @param context - the build's carriers and its collector.
   */
  reportUncarriedMergedOverrides(context: ISchemaContext): void {
    for (const [jsonPointer, { carrierCount, mergedOverrides }] of context.namingOverrideCarriers) {
      if (carrierCount <= 0) {
        this.reportUncarried(mergedOverrides, jsonPointer, context);
      }
    }
  }

  /** Counts a type that carries a schema's overrides, or a merge that withdraws one. */
  private updateCarrier(
    context: ISchemaContext,
    jsonPointer: string,
    change: number,
    mergedOverrides: readonly INamingOverrideModel[] = [],
  ): void {
    const carrier: INamingOverrideCarrier = context.namingOverrideCarriers.get(jsonPointer) ?? {
      carrierCount: 0,
      mergedOverrides: [],
    };
    context.namingOverrideCarriers.set(jsonPointer, {
      carrierCount: carrier.carrierCount + change,
      mergedOverrides: mergedOverrides.length > 0 ? mergedOverrides : carrier.mergedOverrides,
    });
  }

  /**
   * Reports overrides that nothing carries: a schema whose type and position take no name (a scalar
   * property, say), or a union normalizer V1 merges away. None is reported when there are none.
   *
   * @param overrides - the overrides.
   * @param jsonPointer - the pointer of the schema they sit on; the finding is under it.
   * @param context - the spec and the collector.
   */
  reportUncarried(
    overrides: readonly INamingOverrideModel[],
    jsonPointer: string,
    context: ISchemaContext,
  ): void {
    if (overrides.length === 0) {
      return;
    }
    const written = overrides.find(({ target }) => context.generatedTargets.includes(target));
    this.schemaDiagnosticService.report(context, {
      code: 'Config/NotYetHonoured',
      severity: written === undefined ? DiagnosticSeverity.note : DiagnosticSeverity.error,
      message:
        written === undefined
          ? 'x-stainless-naming here is not honoured yet: no type or union variant built from this schema takes a name, and no generated target reads these languages.'
          : `x-stainless-naming here is not honoured yet: no type or union variant built from this schema takes a name, so the ${written.target} override would be lost.`,
      jsonPointer: `${jsonPointer}/x-stainless-naming`,
      fix: null,
      detail: 'Owner: F7.',
    });
  }

  /** Whether a schema is a `$ref`, whose type is another schema's and never carries its overrides. */
  isReference(node: OpenApiSchemaNode): boolean {
    return typeof node === 'object' && node.$ref !== undefined;
  }

  /** Whether a type is of a kind that carries naming overrides: an object, union, enum or array. */
  private isCarrier(
    type: TypeReference,
  ): type is IObjectTypeReference | IUnionTypeReference | IEnumTypeReference | IArrayTypeReference {
    return (
      type.kind === TypeReferenceKind.object ||
      type.kind === TypeReferenceKind.union ||
      type.kind === TypeReferenceKind.enum ||
      type.kind === TypeReferenceKind.array
    );
  }

  /** Reports a misshapen part of the extension, which is skipped. */
  private reportShape(jsonPointer: string, expected: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'OAS/ExtensionShapeInvalid',
      severity: DiagnosticSeverity.warning,
      message: `This extension value must be ${expected}, so it is ignored.`,
      jsonPointer,
      fix: null,
    });
  }
}
