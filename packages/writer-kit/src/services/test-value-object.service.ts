import {
  type IModelDefinition,
  type IModelTypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { fitsComposedUnion } from '../constants/composed-union-fit.constant.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { IComposedTypeSource } from '../interfaces/i-composed-type-source.js';
import type { IDiscriminatorSetting } from '../interfaces/i-discriminator-setting.js';
import type { ITestValueEntry } from '../interfaces/i-test-value-entry.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { IUnionPart } from '../interfaces/i-union-part.js';

import type { ITestEntryCollection } from '../interfaces/i-test-entry-collection.js';
import type { ITestValueFindings } from '../interfaces/i-test-value-findings.js';
import type { ITestValueParts } from '../interfaces/i-test-value-parts.js';
import type { ITestValueScope } from '../interfaces/i-test-value-scope.js';

/**
 * Fills the objects and declared models of a test value: the entries of a type's properties, of
 * the models it composes and of the parts no object can merge (F35).
 *
 * @remarks
 * This is the object half of `TestValueDeriverService`. The two recurse into each other (an object's
 * property is any type, and a union's variant is an object), so this service calls back into
 * `scope.renderer.deriveValue` for every property, and `TestValueDeriverService` calls `deriveObject`,
 * `deriveModel` and `collectComposedEntries` for the object-shaped types. Rules about what an
 * object's entries are (which properties, which key wins, how many fields) belong here; rules about
 * which value a scalar, list or union takes belong in `TestValueDeriverService` and
 * `TestValueVariantService`.
 *
 * It does not depend on `TestValueDeriverService`: the writer that gives each property its value rides in
 * the `ITestValueScope` passed to every call.
 * Entries are keyed by wire name, which the writer cases as property keys (T8a).
 */
export class TestValueObjectService {
  /**
   * @param parts - the services that case keys, derive scalar values, name models, decide a
   *   composition of scalars, choose a union's variant and record what no value satisfies.
   */
  constructor(private readonly parts: ITestValueParts) {}

  /**
   * Collects the entries a params object sends for the declared models its body composes: each
   * model's required fields, or every field when the test fills optional ones too.
   *
   * @param composedModels - the models, `IMethodModel.paramsComposedModels`.
   * @param scope - whether optional fields are filled, the SDK model, and the models in progress.
   * @returns one entry per field, in composition order.
   */
  collectComposedEntries(
    composedModels: readonly IModelTypeReference[],
    scope: ITestValueScope,
  ): ITestValueEntry[] {
    return [...this.collectModelEntries(composedModels, scope, []).entries.values()];
  }

  /**
   * Derives an object of the properties that are required, or all of them, the values of the models
   * it composes, and the discriminator property when one is set. A composition that adds no entry
   * and whose parts are scalars takes the value of the type it is, the intersection of those
   * scalars: the one value `ITestValueTypeReader.resolveScalarComposition` proves.
   */
  deriveObject(
    source: IComposedTypeSource,
    name: string,
    scope: ITestValueScope,
    discriminator: IDiscriminatorSetting | null,
  ): TestValue {
    const part = this.parts.objectVariantService.findObjectUnion(source);
    if (part !== null) {
      return (
        this.deriveVariantObject(part, name, scope, discriminator) ?? {
          kind: TestValueKind.object,
          entries: [],
        }
      );
    }
    const { entries, marks, omissions } = this.collectEntries(source, name, scope, discriminator);
    const [omitted] = omissions;
    if (omitted !== undefined) {
      return omitted;
    }
    const value = this.resolveComposedValue(source, [...entries.values()], name, scope);
    const [mark] = marks;
    return mark === undefined || value.kind !== TestValueKind.object
      ? value
      : { ...mark, name, value };
  }

  /**
   * Gives an object's entries as its value, or, for a composition that adds no entry and whose parts
   * are scalars, the value of the one scalar `ITestValueTypeReader.resolveScalarComposition` proves.
   */
  private resolveComposedValue(
    source: IComposedTypeSource,
    entries: ITestValueEntry[],
    name: string,
    scope: ITestValueScope,
  ): TestValue {
    const object: TestValue = { kind: TestValueKind.object, entries };
    const isPlainObject = source.unmergedTypes.length === 0 && source.composedModels.length === 0;
    if (entries.length > 0 && isPlainObject) {
      return object;
    }
    const scalar = scope.typeReader.resolveScalarComposition(source);
    if (scalar === null) {
      return object;
    }
    if (scalar.valueType === null) {
      return this.parts.testValueFindingService.resolveScalarRefusal(scalar, name, scope);
    }
    return scope.renderer.deriveValue(scalar.valueType, name, scope) ?? object;
  }

  /**
   * Derives a declared model, or its params model or Param form (TS-2) in a request scope, whose
   * fields are filled in the scope its declaration writes them in: an object of its properties,
   * or the value of the enum, constant, primitive or array it is a type alias of
   * (`deriveDefinition`). A model already being filled further out
   * cannot be written again, so it is `null` (the value) when the reference allows that, else left
   * out.
   *
   * @param reference - the reference to the model: its name, and whether it allows `null`.
   * @param valueName - the property or parameter the value is for, which a string takes as its text.
   * @param discriminator - the discriminator property to set on the model's object, or `null`.
   */
  deriveModel(
    reference: IModelTypeReference,
    valueName: string,
    scope: ITestValueScope,
    discriminator: IDiscriminatorSetting | null,
  ): TestValue | null {
    const name = scope.typeReader.resolveModelName(reference.name);
    if (scope.modelsInProgress.includes(name)) {
      return reference.isNullable ? { kind: TestValueKind.scalar, value: null } : null;
    }
    const definition: IModelDefinition | undefined = scope.typeReader.findDefinition(name);
    const authored = {
      ...scope,
      typeReader: scope.typeReader.resolveFieldReader(reference.name),
    };
    const aliasOf = definition?.aliasOf ?? null;
    if (aliasOf !== null) {
      return this.deriveModel({ ...reference, name: aliasOf }, valueName, authored, discriminator);
    }
    if (definition === undefined) {
      return { kind: TestValueKind.object, entries: [] };
    }
    const insideModel = {
      ...authored,
      modelsInProgress: [...scope.modelsInProgress, name],
      findings: this.locateFindings(scope.findings, definition),
    };
    return this.deriveDefinition(definition, valueName, insideModel, discriminator);
  }

  /**
   * Derives a declared model being filled: its object, the value of the type it aliases, or, for an
   * alias of a model that requires names of it (`objectConstraints.composedRequired`, D2 N1), that
   * model with those names required.
   */
  private deriveDefinition(
    definition: IModelDefinition,
    valueName: string,
    insideModel: ITestValueScope,
    discriminator: IDiscriminatorSetting | null,
  ): TestValue | null {
    const { nonObjectType } = definition;
    if (nonObjectType?.kind === TypeReferenceKind.model && definition.objectConstraints !== null) {
      const composing = { ...definition, composedModels: [nonObjectType] };
      return this.deriveObject(composing, valueName, insideModel, discriminator);
    }
    return nonObjectType === null
      ? this.deriveObject(definition, valueName, insideModel, discriminator)
      : insideModel.renderer.deriveValue(nonObjectType, valueName, insideModel);
  }

  /**
   * Moves the findings' subject and spec pointer to a declared model being filled, so a refusal
   * inside it names the model.
   */
  private locateFindings(
    findings: ITestValueFindings | null,
    definition: IModelDefinition,
  ): ITestValueFindings | null {
    return findings === null
      ? null
      : {
          ...findings,
          subject: `model ${definition.name}`,
          specPointer: definition.specPointer ?? findings.specPointer,
        };
  }

  /**
   * Collects an object's entries by wire name: the composed models' first, then the entries of a
   * part no object can merge whose value is an object, then the object's own properties that
   * `FieldSelectionService` selects. An own property replaces an earlier entry of the same key in
   * its place, even when it is optional (T7), so no key is written twice. A union of objects among
   * the parts is merged in as one variant first (`deriveVariantObject`). The marks of ambiguous parts
   * are collected beside the entries, and `deriveObject` keeps the first on the object (D3 I1).
   *
   * @remarks
   * A selection the object's keywords refuse makes the object a value with no valid derivation
   * (D4, rulings D2-c, D4-b), which a union skips for its next variant (T2).
   */
  private collectEntries(
    source: IComposedTypeSource,
    name: string,
    scope: ITestValueScope,
    discriminator: IDiscriminatorSetting | null,
  ): ITestEntryCollection {
    const part = this.parts.objectVariantService.findObjectUnion(source);
    if (part !== null) {
      const collection: ITestEntryCollection = { entries: new Map(), marks: [], omissions: [] };
      this.mergeValue(collection, this.deriveVariantObject(part, name, scope, discriminator));
      return collection;
    }
    const collection = this.collectPartEntries(source, scope);
    const { entries } = collection;
    const presetNames = source.properties
      .map(({ wireName }) => wireName)
      .filter((wireName) => entries.has(wireName));
    const selection = this.parts.fieldSelectionService.selectFields(
      source.properties,
      source.objectConstraints,
      scope.includesOptional,
      discriminator === null ? presetNames : [discriminator.propertyName, ...presetNames],
    );
    if (selection.refusal !== null) {
      collection.omissions.push(
        this.parts.testValueFindingService.toOmittedValue(
          name,
          selection.refusal,
          scope,
          source.objectConstraints ?? undefined,
        ),
      );
    }
    this.parts.testValueEntryService.applyOwnEntries(
      entries,
      selection.fields,
      scope,
      discriminator,
    );
    return collection;
  }

  /**
   * Collects the entries of an object's composed models, with the names `composedRequired` lists
   * required of them, and the entries of each part no object can merge whose value is an object,
   * merged in by key as a spread would be (T8a), an ambiguous one's too, its mark kept (D3 I1). A composed
   * union the object's own properties already fit adds none (`fitsComposedUnion`).
   */
  private collectPartEntries(
    source: IComposedTypeSource,
    scope: ITestValueScope,
  ): ITestEntryCollection {
    const collection = this.collectModelEntries(
      source.composedModels.filter(
        ({ name }) => !fitsComposedUnion(name, source, scope.typeReader),
      ),
      scope,
      source.objectConstraints?.composedRequired ?? [],
    );
    for (const type of source.unmergedTypes) {
      this.mergeValue(collection, scope.renderer.deriveValue(type, 'unmerged', scope));
    }
    return collection;
  }

  /**
   * Merges a part's value into a collection: keeps a value with no valid derivation (D4), else
   * merges its entries (`mergeEntries`).
   */
  private mergeValue(collection: ITestEntryCollection, value: TestValue | null): void {
    if (value?.kind === TestValueKind.omitted) {
      collection.omissions.push(value);
    } else {
      this.mergeEntries(collection, value);
    }
  }

  /**
   * Merges a part's value into a collection by key when it is an object, or an ambiguous object,
   * whose mark is kept; any other value adds nothing.
   */
  private mergeEntries(collection: ITestEntryCollection, value: TestValue | null): void {
    const object = value?.kind === TestValueKind.ambiguous ? value.value : value;
    if (object?.kind !== TestValueKind.object) {
      return;
    }
    object.entries.forEach((entry) => collection.entries.set(entry.wireName, entry));
    if (value?.kind === TestValueKind.ambiguous) {
      collection.marks.push(value);
    }
  }

  /**
   * Derives an object one of whose parts is a union of objects, with the union replaced by one object
   * variant (`ObjectVariantService.mergeVariant`), chosen as a union's variant is
   * (`TestValueVariantService.chooseValue`): for a `oneOf`, a value that matches that variant alone
   * and still satisfies the object (T8b). A discriminated union sets the variant's discriminator
   * value, unless the object already sets one.
   */
  private deriveVariantObject(
    part: IUnionPart,
    name: string,
    scope: ITestValueScope,
    discriminator: IDiscriminatorSetting | null,
  ): TestValue | null {
    const { objectVariantService, testValueVariantService } = this.parts;
    const options = part.union.variants.flatMap((variant, variantIndex) => {
      if (variant.type.kind !== TypeReferenceKind.object) {
        return [];
      }
      const source = objectVariantService.mergeVariant(part.source, part.unionIndex, variant.type);
      if (source === null) {
        return [];
      }
      const variantDiscriminator =
        discriminator ??
        testValueVariantService.toDiscriminator(part.union, variant.discriminatorValue);
      return [
        {
          variantIndex,
          derive: (optionScope: ITestValueScope): TestValue | null =>
            this.deriveObject(source, name, optionScope, variantDiscriminator),
        },
      ];
    });
    return testValueVariantService.chooseValue(
      { union: part.union, options, holder: part.source },
      name,
      scope,
    );
  }

  /**
   * Collects the entries of one composed model: an object's own, or, for a model whose type is no plain
   * object, such as a declared `oneOf`, those of its value.
   */
  private collectDefinitionEntries(
    definition: IModelDefinition,
    insideModel: ITestValueScope,
  ): ITestEntryCollection {
    if (definition.nonObjectType === null) {
      return this.collectEntries(definition, definition.name, insideModel, null);
    }
    const collection: ITestEntryCollection = { entries: new Map(), marks: [], omissions: [] };
    this.mergeValue(
      collection,
      this.deriveDefinition(definition, definition.name, insideModel, null),
    );
    return collection;
  }

  /**
   * Collects the entries of composed declared models, flattened. One that is a union of objects adds
   * those of the variant chosen as a value of the model takes it (R-H). A model already being filled
   * further out, one that is not found and one that is not an object add none. The names in
   * `requiredNames` (`IObjectConstraintsModel.composedRequired`) are filled as required fields of
   * each model, for this use only (I4).
   */
  private collectModelEntries(
    composedModels: readonly IModelTypeReference[],
    scope: ITestValueScope,
    requiredNames: readonly string[],
  ): ITestEntryCollection {
    const collection: ITestEntryCollection = { entries: new Map(), marks: [], omissions: [] };
    for (const reference of composedModels) {
      const name = scope.typeReader.resolveModelName(reference.name);
      const definition = scope.typeReader.findDefinition(name);
      if (definition !== undefined && !scope.modelsInProgress.includes(name)) {
        const insideModel = {
          ...scope,
          typeReader: scope.typeReader.resolveFieldReader(reference.name),
          modelsInProgress: [...scope.modelsInProgress, name],
          findings: this.locateFindings(scope.findings, definition),
        };
        const required = {
          ...definition,
          properties: definition.properties.map((property) =>
            requiredNames.includes(property.wireName)
              ? { ...property, isRequired: true }
              : property,
          ),
        };
        const own =
          definition.aliasOf === null
            ? this.collectDefinitionEntries(required, insideModel)
            : this.collectModelEntries(
                [
                  {
                    kind: TypeReferenceKind.model,
                    name: definition.aliasOf,
                    isNullable: false,
                    isEmptyObject: false,
                  },
                ],
                insideModel,
                requiredNames,
              );
        own.entries.forEach((entry, key) => collection.entries.set(key, entry));
        collection.marks.push(...own.marks);
        collection.omissions.push(...own.omissions);
      }
    }
    return collection;
  }
}
