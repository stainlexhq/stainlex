import { type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';
import {
  type IComposedTypeSource,
  type IScalarComposition,
  type IUnwritableShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { toUnwritableShape } from '../constants/unwritable-shape-owners.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import type { IComposedConflictScope } from '../interfaces/i-composed-conflict-scope.js';
import type { IComposedPart } from '../interfaces/i-composed-part.js';
import type { IComposedPropertyDeclaration } from '../interfaces/i-composed-property-declaration.js';
import type { ITypeRenderer } from '../interfaces/i-type-renderer.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { IndexSignatureService } from './index-signature.service.js';
import type { ScalarCompositionService } from './scalar-composition.service.js';
import type { TypePositionService } from './type-position.service.js';

/**
 * Writes `allOf` compositions and intersections as TypeScript (F7, F21), and lists the ones it
 * cannot write: a property two parts declare with different types, and an index signature a
 * composed model's own index does not admit (`IndexSignatureService`).
 *
 * @remarks
 * A declared model whose composed models are all declared as interfaces, and whose parts agree on
 * every property's optionality, writes `export interface Account extends Base { id: string }`: TypeScript
 * rejects an `extends` whose property is optional where a base requires it. Everything else writes
 * the intersection `Base & Audit & { … }`, which is what `allOf` means: a composed alias or union
 * model, parts that disagree on optionality, an inline object, a response type and a nested type.
 * UNCONFIRMED (D38): the `&` fallback is this writer's choice; the observed Stainless SDKs show
 * `extends` for an interface model only. A part no object can merge (`unmergedTypes`) joins as
 * `& (U)`.
 *
 * In a request position a composed model with a params model is that params model (F7, F21): its
 * `extends`, its required fields and its conflicts are read from the params model's definition.
 * A declared model's own properties are written as its spec authors them, in any position.
 *
 * Every method is pure: it reads what it is given and keeps no state.
 */
export class ComposedTypeService {
  /**
   * @param typePositionService - names the model a composed model is written as in a position.
   * @param indexSignatureService - lists the index signatures a composition cannot satisfy.
   * @param scalarCompositionService - decides what a composition of scalars is.
   */
  constructor(
    private readonly typePositionService: TypePositionService,
    private readonly indexSignatureService: IndexSignatureService,
    private readonly scalarCompositionService: ScalarCompositionService,
  ) {}

  /**
   * Names what an interface extends when a composition can be written as `interface X extends A, B`:
   * it composes models, every one of them is declared as an interface, no part is one no object can
   * merge, and the parts agree on the optionality of every property.
   *
   * @param source - the composed type.
   * @param scope - where the type is written, and every declared model of the SDK model. In a request
   *   position a composed model is its params model.
   * @returns the models, comma separated, or `null` when the type is written as an intersection.
   */
  buildHeritage(source: IComposedTypeSource, scope: ITypeScope): string | null {
    const written = this.resolveSource(source, scope);
    if (written.composedModels.length === 0) {
      return null;
    }
    return this.canExtend(written, scope, new Set())
      ? written.composedModels
          .map(({ name }) => this.typePositionService.qualifyModelName(name, scope))
          .join(', ')
      : null;
  }

  /**
   * Whether any property of the declared models a type composes is required, so a params object
   * that composes them cannot be left out.
   *
   * @param source - the composed type, whose own properties are not read.
   * @param scope - where the type is written, and every declared model of the SDK model. In a request
   *   position a composed model is its params model, whose required fields count.
   * @returns `true` when some composed model, or a model it composes, requires a property.
   */
  hasRequiredProperty(
    source: Pick<IComposedTypeSource, 'composedModels'>,
    scope: ITypeScope,
  ): boolean {
    const modelScope = this.typePositionService.changePosition(scope, TypePosition.response);
    return this.typePositionService
      .resolveComposedModels(source.composedModels, scope)
      .flatMap(({ name }) => this.listModelParts(name, modelScope, new Set()))
      .some(({ properties }) => properties.some(({ isRequired }) => isRequired));
  }

  /**
   * Reads a composition as it is written: its composed models named as the position writes them.
   */
  private resolveSource(source: IComposedTypeSource, scope: ITypeScope): IComposedTypeSource {
    return {
      ...source,
      composedModels: this.typePositionService.resolveComposedModels(source.composedModels, scope),
    };
  }

  /**
   * Whether a composition can be written as `interface X extends …`, as `buildHeritage` decides it.
   */
  private canExtend(
    source: IComposedTypeSource,
    scope: ITypeScope,
    visiting: ReadonlySet<string>,
  ): boolean {
    const { composedModels, unmergedTypes } = source;
    return (
      composedModels.length > 0 &&
      unmergedTypes.length === 0 &&
      composedModels.every(({ name }) => this.isInterfaceModel(name, scope, visiting)) &&
      !this.hasOptionalityMismatch(source, scope)
    );
  }

  /**
   * Whether a declared model is written as an interface, which an interface can extend: no alias, no
   * non-object schema, no part no object can merge, and, when it composes, an `extends` of its own.
   */
  private isInterfaceModel(
    name: string,
    scope: ITypeScope,
    visiting: ReadonlySet<string>,
  ): boolean {
    const definition = scope.definitions.get(name);
    if (definition === undefined || visiting.has(name)) {
      return false;
    }
    const isPlain =
      definition.aliasOf === null &&
      definition.nonObjectType === null &&
      definition.unmergedTypes.length === 0;
    return (
      isPlain &&
      (definition.composedModels.length === 0 ||
        this.canExtend(definition, scope, new Set([...visiting, name])))
    );
  }

  /**
   * Whether two parts of a composition, own properties included, disagree on whether a property is
   * required: an interface cannot extend a base that requires what it declares optional (TS2430), nor
   * two bases that disagree (TS2320).
   */
  private hasOptionalityMismatch(source: IComposedTypeSource, scope: ITypeScope): boolean {
    const properties = this.listParts(source, scope).flatMap((part) => part.properties);
    return properties.some((property) =>
      properties.some(
        (other) => other.wireName === property.wireName && other.isRequired !== property.isRequired,
      ),
    );
  }

  /**
   * Writes a composition as an intersection: the composed models, then the object of its own
   * properties, then each part no object can merge in parentheses, as `A & B & { … } & (C | D)`.
   *
   * @param source - the composed type.
   * @param body - the object of the type's own members, for example `{ id: string; }`. Left out
   *   when the type has no property or extra properties of its own beside other parts.
   * @param renderer - writes each part no object can merge; a union is written through
   *   `LiteralTypeService.renderUnion`, as every union is.
   * @param scope - where the type is written. In a request position a composed model is its params
   *   model.
   * @returns the type expression; `body` alone when nothing is composed.
   */
  renderComposed(
    source: IComposedTypeSource,
    body: string,
    renderer: ITypeRenderer,
    scope: ITypeScope,
  ): string {
    const { properties, additionalProperties, composedModels, unmergedTypes } = this.resolveSource(
      source,
      scope,
    );
    const hasOtherParts = composedModels.length > 0 || unmergedTypes.length > 0;
    const hasOwnMembers = properties.length > 0 || additionalProperties !== null;
    return [
      ...composedModels.map(({ name }) => this.typePositionService.qualifyModelName(name, scope)),
      ...(hasOwnMembers || !hasOtherParts ? [body] : []),
      ...unmergedTypes.map((type) => `(${renderer.renderType(type, scope)})`),
    ].join(' & ');
  }

  /**
   * Lists the properties two parts of a composition declare with different types, in an object and
   * in every inline object it holds: no single type can be written for them without choosing one
   * silently.
   *
   * @param subject - what the object is, for example `model Account`.
   * @param root - the composed object or model.
   * @param scope - the declared models, and the writer that spells a property's type.
   * @param specPointer - the spec node that locates a finding, or `null`.
   * @returns one shape per such property.
   */
  listConflictShapes(
    subject: string,
    root: IComposedTypeSource,
    scope: IComposedConflictScope,
    specPointer: string | null,
  ): IUnwritableShape[] {
    const { typeScope, renderer } = scope;
    const written = this.resolveSource(root, typeScope);
    const parts = this.listParts(written, typeScope);
    const declarations = parts.flatMap(({ label, properties, typeScope: partScope }) =>
      properties.map((property): IComposedPropertyDeclaration => ({
        wireName: property.wireName,
        label,
        typeText: renderer.renderType(property.type, partScope),
        isInlineObject: property.type.kind === TypeReferenceKind.object,
      })),
    );
    const conflicts = [
      ...[...new Set(declarations.map(({ wireName }) => wireName))].flatMap((wireName) =>
        this.describeConflict(subject, wireName, declarations, specPointer),
      ),
      ...this.indexSignatureService.listConflictShapes(
        { subject, source: written, parts, specPointer },
        renderer,
      ),
    ];
    const inner = [...root.properties.map(({ type }) => type), ...root.unmergedTypes].flatMap(
      (type) => this.listTypeConflictShapes(subject, type, scope, specPointer),
    );
    return [...conflicts, ...inner];
  }

  /**
   * Lists the parts of a composition as it is written: the parts of each model it composes (in a
   * request position, its params models), then its own properties, last.
   *
   * @param source - the composed type.
   * @param scope - where the type is written.
   * @returns the parts, each with the properties and index type it declares and the scope they are
   *   written in.
   */
  listPartMembers(source: IComposedTypeSource, scope: ITypeScope): IComposedPart[] {
    return this.listParts(this.resolveSource(source, scope), scope);
  }

  /**
   * Decides what a composition with a scalar part, of lists, or with a non-object part is, from the
   * parts it is written as (`ScalarCompositionService`).
   *
   * @param source - the composed type.
   * @param scope - where the type is written.
   * @returns the outcome, or `null` when every part is object-shaped, so the composition is an
   *   object as usual.
   */
  resolveScalarComposition(
    source: IComposedTypeSource,
    scope: ITypeScope,
  ): IScalarComposition | null {
    return this.scalarCompositionService.resolveScalarComposition(
      this.listPartMembers(source, scope),
    );
  }

  /**
   * Lists the parts of a composition: the parts of each model it composes, then its own properties.
   */
  private listParts(source: IComposedTypeSource, scope: ITypeScope): IComposedPart[] {
    const modelScope = this.typePositionService.changePosition(scope, TypePosition.response);
    return [
      ...source.composedModels.flatMap(({ name }) =>
        this.listModelParts(name, modelScope, new Set()),
      ),
      {
        label: 'its own properties',
        properties: source.properties,
        additionalProperties: source.additionalProperties,
        valueTypes: source.unmergedTypes,
        typeScope: scope,
      },
    ];
  }

  /**
   * Describes a property the parts of a composition declare with different types, naming each part
   * and its type. Two inline objects are different types even when they have the same shape, because
   * each is written under the name of the type that holds it.
   *
   * @returns one shape, or none when every part gives the property the same type.
   */
  private describeConflict(
    subject: string,
    wireName: string,
    declarations: readonly IComposedPropertyDeclaration[],
    specPointer: string | null,
  ): IUnwritableShape[] {
    const declared = declarations.filter((declaration) => declaration.wireName === wireName);
    if (new Set(declared.map(({ typeText }) => typeText)).size < 2) {
      return [];
    }
    const parts = [...new Set(declared.map(({ label, typeText }) => `${label} (${typeText})`))];
    const separateTypes = declared.every(({ isInlineObject }) => isInlineObject)
      ? '; each part declares its own inline type, so they are separate types'
      : '';
    return [
      toUnwritableShape(
        UnwritableShapeKind.intersection,
        specPointer,
        `${subject}: property ${wireName} is declared with different types by ${parts.join(', ')}${separateTypes}`,
      ),
    ];
  }

  /**
   * Lists the conflicts of the inline objects a type holds, through arrays and union variants.
   *
   * @param subject - what holds the type, for example `the response of method accounts.list`.
   * @param type - the type to search.
   * @param scope - the declared models, and the writer that spells a property's type.
   * @param specPointer - the spec node that locates a finding, or `null`.
   * @returns one shape per conflicting property.
   */
  listTypeConflictShapes(
    subject: string,
    type: TypeReference,
    scope: IComposedConflictScope,
    specPointer: string | null,
  ): IUnwritableShape[] {
    if (type.kind === TypeReferenceKind.array) {
      return this.listTypeConflictShapes(subject, type.items, scope, specPointer);
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.flatMap((variant) =>
        this.listTypeConflictShapes(subject, variant.type, scope, specPointer),
      );
    }
    return type.kind === TypeReferenceKind.object
      ? this.listConflictShapes(`${subject}, an inline object`, type, scope, specPointer)
      : [];
  }

  /**
   * Lists the parts a declared model is made of: the parts of the models it composes, then its own
   * properties, written as the spec authors them (`modelScope` is a response scope). An alias is its
   * target; a model met twice, or on a cycle, counts once.
   */
  private listModelParts(
    name: string,
    modelScope: ITypeScope,
    visited: Set<string>,
  ): IComposedPart[] {
    const definition = modelScope.definitions.get(name);
    if (definition === undefined || visited.has(name)) {
      return [];
    }
    visited.add(name);
    if (definition.aliasOf !== null) {
      return this.listModelParts(definition.aliasOf, modelScope, visited);
    }
    return [
      ...definition.composedModels.flatMap((composed) =>
        this.listModelParts(composed.name, modelScope, visited),
      ),
      {
        label: name,
        properties: definition.properties,
        additionalProperties: definition.additionalProperties,
        valueTypes: [
          ...definition.unmergedTypes,
          ...(definition.nonObjectType === null ? [] : [definition.nonObjectType]),
        ],
        typeScope: modelScope,
      },
    ];
  }
}
