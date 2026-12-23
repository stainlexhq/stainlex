import { EditionSwitch, type IResolvedEditions, type IStainlessConfig } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiSchema, OpenApiSchemaNode } from '@stainlex/openapi';

import {
  findNullableReference,
  readNullableVariantDescription,
} from '../constants/null-schema.constant.js';
import { firstFallbackSuffix } from '../constants/name-fallback.constant.js';
import { normalizerDifferences } from '../constants/normalizer-differences.constant.js';
import {
  onlyExtensionName,
  useExtensionNames,
} from '../constants/target-inclusion-extensions.constant.js';
import { NormalizerDifferenceKind } from '../enums/normalizer-difference-kind.enum.js';
import type { IReferencedUnionVariant } from '../interfaces/i-referenced-union-variant.js';
import type { IUnionTypeReference } from '../interfaces/i-union-type-reference.js';
import type { INormalizerFindingWording } from '../interfaces/i-normalizer-finding-wording.js';
import type { INormalizerParts } from '../interfaces/i-normalizer-parts.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import { sharedResourceName } from '../constants/reserved-resource-names.constant.js';
import type { ISharedTypeRegistry } from '../interfaces/i-shared-type-registry.js';
import type { ISharedTypeSource } from '../interfaces/i-shared-type-source.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { IUnionVariantModel } from '../interfaces/i-union-variant-model.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';

/** The pointer segments before a component schema's name: `#/components/schemas/<name>`. */
const componentSchemaSegments = ['components', 'schemas'];

/** A name that can start a type: a letter, `_` or `$` first. */
const typeStartPattern = /^[A-Za-z_$]/;

/** What a V1 finding tells the user to do, for a difference only V2 fixes. */
const useV2Fix =
  'Use normalizer v2: remove settings.normalizer: v1 under an edition that switches it on.';

/**
 * Decides between normalizer V1 and V2, and applies their pinned differences (F7, D34, D42).
 *
 * @remarks
 * - V2 is on when edition `2026-05-06`'s `normalizerV2` switch is (F3): `settings.normalizer: v1`
 *   keeps V1, which a config that names no edition also gets (P9).
 * - `duplicatedInlinedTypes`: V1 writes a `$ref`'d component schema that is not a model as its own
 *   inline type at each use; V2 registers it once in `ISchemaContext.sharedTypes` and every use is a
 *   model reference to it, declared under `$shared` with the schema's name, PascalCased. V2 shares
 *   at every use, one included, as the editions reference words it ("SDK types will now always use
 *   shared references"; UNCONFIRMED for a single use, D38).
 * - `genericMetadataWins`: V1 documents a property written `anyOf`/`oneOf` of one `$ref` and
 *   `{type: null}` with the referenced schema's description, as the Anthropic 0.85.0 SDK shows;
 *   V2 keeps the property's own. The same holds for a property written `anyOf`/`oneOf` of one
 *   inline schema and `{type: null}` where both carry a description: V1 documents it with the
 *   variant's (the isaacus SDKs show it, `isaacus-typescript src/resources/rerankings.ts:140-143`;
 *   V2 keeping the property's own is UNCONFIRMED there, as no V2 pin has the form, 432-D).
 *   Otherwise a property's own description wins under both, and a property with none takes the
 *   referenced schema's (also from that SDK).
 * - `inconsistentSimplification`: V1 merges the variants of a `$ref`'d union into the enclosing
 *   union, so `A | (B | C)` is written `A | B | C` as a union of three; V2 keeps the reference, one
 *   variant that is itself a union. Which simplifications V1 applies inconsistently is unknown, so
 *   this one is pinned from the task 27 brief alone (UNCONFIRMED, D38).
 * - Each V1 difference that changes the output raises `Schema/NormalizerV1Difference` (Warning)
 *   at the schema it changes, once, naming V2 (D42).
 */
export class NormalizerService {
  /**
   * @param parts - the edition, pointer, reference, diagnostic, naming and union services.
   */
  constructor(private readonly parts: INormalizerParts) {}

  /**
   * Tells whether normalizer V2 is on.
   *
   * @param editions - the config's resolved editions.
   * @param config - the validated config, whose `settings.normalizer: v1` opts out.
   * @returns `true` under edition `2026-05-06` or newer without the opt-out.
   */
  isV2(editions: IResolvedEditions, config: IStainlessConfig): boolean {
    return this.parts.editionService.isSwitchOn(EditionSwitch.normalizerV2, editions, config, null);
  }

  /**
   * Finds the shared type a `$ref` is already registered as under V2.
   *
   * @param reference - the `$ref` value.
   * @param context - the schema context, whose `sharedTypes` is `null` under V1.
   * @returns the shared type's name, or `null` when it is not registered or V1 is on.
   */
  findSharedName(reference: string, context: ISchemaContext): string | null {
    return context.sharedTypes?.namesByReference.get(reference) ?? null;
  }

  /**
   * Handles one use of a `$ref`'d object schema that is not a model (`duplicatedInlinedTypes`).
   *
   * @param reference - the `$ref` value; only a component schema (`#/components/schemas/<name>`)
   *   is shared.
   * @param target - the schema the reference resolves to, which is an object with properties.
   * @param context - the schema context, with the shared types under V2.
   * @param jsonPointer - the pointer of the schema holding the `$ref`: the use.
   * @returns under V2, the shared type's name, registering it on first use; under V1, `null` after
   *   raising `Schema/NormalizerV1Difference` at the use, so it is inlined. `null` also for a
   *   reference that is not a component schema, or whose name cannot start a type.
   */
  shareReference(
    reference: string,
    target: IOpenApiSchema,
    context: ISchemaContext,
    jsonPointer: string,
  ): string | null {
    const segments = this.parts.specPointerService.parse(reference.slice('#'.length)) ?? [];
    const [section, kind, componentName, ...rest] = segments;
    const isComponentSchema =
      [section, kind].join('/') === componentSchemaSegments.join('/') && rest.length === 0;
    if (!isComponentSchema || componentName === undefined) {
      return null;
    }
    const name = this.parts.modelNamingService.toPascalCase(componentName, context.casing);
    if (!typeStartPattern.test(name)) {
      return null;
    }
    if (context.sharedTypes === null) {
      this.reportV1Difference(
        context,
        jsonPointer,
        NormalizerDifferenceKind.duplicatedInlinedTypes,
        {
          subject: `${reference} is written here as its own inline type`,
          fix: `${useV2Fix} Or declare ${componentName} as a model.`,
        },
      );
      return null;
    }
    return this.registerSharedType(
      context.sharedTypes,
      { reference, componentName, name, target, jsonPointer },
      context,
    );
  }

  /**
   * Merges the variants of each `$ref`'d union into the union that names it (`inconsistentSimplification`).
   *
   * @param type - the typed union; any other type is returned as it is.
   * @param schema - the union's schema, whose entries locate the overrides a merge drops.
   * @param context - the schema context, whose `sharedTypes` is `null` under V1.
   * @param jsonPointer - the pointer of the union's schema, which locates the V1 finding.
   * @returns under V1, the union whose variants that `$ref` a union are replaced by that union's
   *   variants, in place, nullable when any merged union was and exclusive when any is, after raising
   *   `Schema/NormalizerV1Difference` once at the union; under V2, or when no variant `$ref`s a union,
   *   the type unchanged. A merged variant keeps its discriminator value only when both unions are
   *   discriminated by the same property.
   */
  mergeReferencedUnion(
    type: TypeReference,
    schema: IOpenApiSchema,
    context: ISchemaContext,
    jsonPointer: string,
  ): TypeReference {
    if (type.kind !== TypeReferenceKind.union || context.sharedTypes !== null) {
      return type;
    }
    if (!type.variants.some((variant) => this.isReferencedUnion(variant))) {
      return type;
    }
    this.reportV1Difference(
      context,
      jsonPointer,
      NormalizerDifferenceKind.inconsistentSimplification,
      {
        subject: `This union's referenced union variants are merged into it`,
        fix: useV2Fix,
      },
    );
    const variantPointers = this.parts.unionModelService.listVariantPointers(schema, jsonPointer);
    const variants = type.variants.flatMap((variant, index) => {
      if (!this.isReferencedUnion(variant)) {
        return [variant];
      }
      this.reportMergedNamingOverrides(variant, variantPointers[index] ?? jsonPointer, context);
      this.reportMergedUseExtensions(variant, variantPointers[index] ?? jsonPointer, context);
      return this.mergeVariants(variant.type, type.discriminatorProperty);
    });
    const merged = type.variants.flatMap((variant) =>
      this.isReferencedUnion(variant) ? [variant.type] : [],
    );
    const isNullable = type.isNullable || merged.some((union) => union.isNullable);
    const isExclusive = type.isExclusive || merged.some((union) => union.isExclusive);
    return { ...type, variants, isNullable, isExclusive };
  }

  /** Whether a variant `$ref`s a union, so V1 merges that union's variants into the enclosing one. */
  private isReferencedUnion(variant: IUnionVariantModel): variant is IReferencedUnionVariant {
    return variant.reference !== null && variant.type.kind === TypeReferenceKind.union;
  }

  /**
   * Reports the naming overrides a merge leaves with no carrier (P1): the referenced union's own, at
   * its schema, unless a direct use carries them (reported at the build's end), and the variant's
   * (beside its `$ref`), at its entry, so each finding keeps its own pointer and severity.
   */
  private reportMergedNamingOverrides(
    variant: IReferencedUnionVariant,
    variantPointer: string,
    context: ISchemaContext,
  ): void {
    const { namingOverrideExtensionService, schemaDiagnosticService } = this.parts;
    namingOverrideExtensionService.withdrawMergedOverrides(
      variant.type.namingOverrides,
      schemaDiagnosticService.toSchemaPointer(variant.reference),
      context,
    );
    namingOverrideExtensionService.reportUncarried(
      variant.namingOverrides,
      variantPointer,
      context,
    );
  }

  /**
   * Reports the Stainless extensions a merge drops (P1, fix round 1 C1b): a variant that `$ref`s an
   * undeclared union takes the union's skip and deprecation (`SchemaExtensionService.readUseExtensions`),
   * but the merge replaces the variant with the union's own variants, so nothing carries them. Each
   * extension that had an effect is `Config/NotYetHonoured` where it is written, beside the `$ref` or
   * on the referenced union (an Error when a target is generated, else a Note): a skip or model skip
   * that is not `false`, a model only, and a deprecation message beside `deprecated: true` (one
   * without it is already `Schema/DeprecationMessageWithoutDeprecation`). A bare `deprecated: true`
   * the merge drops is not reported: it is an OpenAPI keyword, not a Stainless key (fix round 3).
   * A key the extension scan already reports is raised once (the shared finding keys).
   */
  private reportMergedUseExtensions(
    variant: IReferencedUnionVariant,
    variantPointer: string,
    context: ISchemaContext,
  ): void {
    if (variant.excludedTargets.length === 0 && variant.deprecation === null) {
      return;
    }
    const { referenceResolverService, schemaDiagnosticService } = this.parts;
    for (const pointer of [
      variantPointer,
      schemaDiagnosticService.toSchemaPointer(variant.reference),
    ]) {
      const node = referenceResolverService.lookUp(context.spec, `#${pointer}`);
      for (const name of useExtensionNames.filter((key) => this.isDroppedEffect(node, key))) {
        schemaDiagnosticService.report(context, {
          code: 'Config/NotYetHonoured',
          severity:
            context.generatedTargets.length === 0
              ? DiagnosticSeverity.note
              : DiagnosticSeverity.error,
          message: `${name} here is not honoured yet: normalizer V1 merges this union's variants into the union that names it, so nothing carries it.`,
          detail: 'Owner: F7.',
          jsonPointer: `${pointer}/${name}`,
          fix: 'Use normalizer V2 (edition 2026-05-06 or later), which keeps the variant.',
        });
      }
    }
  }

  /**
   * Whether a skip, only or deprecation-message key of a schema had an effect a V1 merge drops: set,
   * not `false`, a skip not an empty list (an empty `only` excludes every target), and, for a
   * message, beside `deprecated: true`.
   */
  private isDroppedEffect(
    node: IOpenApiSchema | null,
    key: (typeof useExtensionNames)[number],
  ): boolean {
    if (node === null) {
      return false;
    }
    const value = node[key];
    const isMessage = key === 'x-stainless-deprecation-message';
    const isEmptySkip = key !== onlyExtensionName && Array.isArray(value) && value.length === 0;
    const isSet = value !== undefined && value !== false && !isEmptySkip;
    return isSet && (!isMessage || node.deprecated === true);
  }

  /** The variants of a merged union, their discriminator values kept only for the same property. */
  private mergeVariants(
    merged: IUnionTypeReference,
    discriminatorProperty: string | null,
  ): IUnionVariantModel[] {
    return merged.variants.map((variant) =>
      merged.discriminatorProperty === discriminatorProperty
        ? variant
        : { ...variant, discriminatorValue: null },
    );
  }

  /**
   * Reads the description a property is documented with (`genericMetadataWins`).
   *
   * @param node - the property's schema, as written.
   * @param context - the schema context, with the shared types under V2.
   * @param jsonPointer - the property's pointer, which locates a V1 finding.
   * @returns under V1, the referenced schema's description for a nullable reference (`anyOf` or
   *   `oneOf` of one `$ref` and `{type: null}`), or the inline variant's for a nullable inline
   *   schema beside a description of its own, raising `Schema/NormalizerV1Difference` when the
   *   property's own differs; otherwise the property's own description, else the referenced
   *   schema's, else `null`.
   */
  resolvePropertyDescription(
    node: OpenApiSchemaNode,
    context: ISchemaContext,
    jsonPointer: string,
  ): string | null {
    if (typeof node === 'boolean') {
      return null;
    }
    const reference = node.$ref ?? findNullableReference(node);
    return (
      this.findGenericDescription(node, reference, context, jsonPointer) ??
      node.description ??
      this.readReferencedDescription(reference, context)
    );
  }

  /**
   * The referenced schema's description where V1's `genericMetadataWins` bug puts it over the
   * property's own, raising `Schema/NormalizerV1Difference` when that changes the text; `null`
   * where the bug does not apply.
   */
  private findGenericDescription(
    schema: IOpenApiSchema,
    reference: string | null,
    context: ISchemaContext,
    jsonPointer: string,
  ): string | null {
    const referenced =
      this.readReferencedDescription(reference, context) ?? readNullableVariantDescription(schema);
    if (!this.isGenericFirst(schema, context) || referenced === null) {
      return null;
    }
    const ownDescription = schema.description ?? null;
    if (ownDescription !== null && ownDescription !== referenced) {
      this.reportV1Difference(context, jsonPointer, NormalizerDifferenceKind.genericMetadataWins, {
        subject: `This property is documented with ${reference === null ? 'its variant' : String(reference)}'s description, not its own`,
        fix: useV2Fix,
      });
    }
    return referenced;
  }

  /** The description of the schema a reference names, read without reporting it again. */
  private readReferencedDescription(
    reference: string | null,
    context: ISchemaContext,
  ): string | null {
    if (reference === null) {
      return null;
    }
    return this.parts.referenceResolverService.lookUp(context.spec, reference)?.description ?? null;
  }

  /**
   * Whether V1's `genericMetadataWins` bug applies: V1 is on and the property is a nullable
   * reference or a nullable inline schema whose variant is documented (432-D), not a plain `$ref`.
   */
  private isGenericFirst(schema: IOpenApiSchema, context: ISchemaContext): boolean {
    return (
      context.sharedTypes === null &&
      (findNullableReference(schema) !== null || readNullableVariantDescription(schema) !== null)
    );
  }

  /**
   * Registers a schema as a shared type under a free name, as a model to define under `$shared`.
   */
  private registerSharedType(
    registry: ISharedTypeRegistry,
    shared: ISharedTypeSource,
    context: ISchemaContext,
  ): string {
    const { reference, componentName, name, target, jsonPointer } = shared;
    const uniqueName = this.findFreeName(name, registry);
    const location = this.parts.specPointerService.locateNode(
      context.spec.positions,
      reference.slice('#'.length),
    );
    if (uniqueName !== name) {
      context.collector.add({
        code: 'Name/Collision',
        severity: DiagnosticSeverity.warning,
        message: `The shared type of ${reference} would be named ${name}, which another type already is, so it is named ${uniqueName}.`,
        location: this.parts.specPointerService.locateNode(context.spec.positions, jsonPointer),
        target: null,
        fix: `Declare ${componentName} as a model with a name of its own.`,
      });
    }
    registry.claimedTypeNames.add(uniqueName);
    registry.namesByReference.set(reference, uniqueName);
    registry.typeNames.add(uniqueName);
    registry.models.push({
      name: uniqueName,
      nameBeforeClassRename: null,
      configKeyPath: null,
      configName: componentName,
      resourcePath: [sharedResourceName],
      isStandaloneApi: false,
      reference,
      schema: target,
      aliasTarget: null,
      paramsModelTarget: null,
      deprecation: null,
      excludedTargets: [],
      isForced: false,
      isParamsForced: false,
      duplicateReferences: [],
      location,
    });
    return uniqueName;
  }

  /** The name itself when no declared model or claimed type has it, else the first free `<name><n>`. */
  private findFreeName(name: string, registry: ISharedTypeRegistry): string {
    const isTaken = (candidate: string): boolean =>
      registry.declaredModelNames.has(candidate) || registry.claimedTypeNames.has(candidate);
    let candidate = name;
    for (let suffix = firstFallbackSuffix; isTaken(candidate); suffix += 1) {
      candidate = `${name}${String(suffix)}`;
    }
    return candidate;
  }

  /** Raises `Schema/NormalizerV1Difference` once at a schema, quoting the difference's summary. */
  private reportV1Difference(
    context: ISchemaContext,
    jsonPointer: string,
    kind: NormalizerDifferenceKind,
    wording: INormalizerFindingWording,
  ): void {
    const summary = normalizerDifferences.find((difference) => difference.kind === kind)?.summary;
    this.parts.schemaDiagnosticService.report(context, {
      code: 'Schema/NormalizerV1Difference',
      severity: DiagnosticSeverity.warning,
      message: `${wording.subject}, because normalizer v1 ${summary ?? kind} (D42).`,
      jsonPointer,
      fix: wording.fix,
    });
  }
}
