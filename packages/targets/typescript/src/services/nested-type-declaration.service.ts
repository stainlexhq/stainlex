import {
  type IObjectTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type IComposedTypeSource,
  type IUnwritableShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { toUnwritableShape } from '../constants/unwritable-shape-owners.constant.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { INestedTypeHolder } from '../interfaces/i-nested-type-holder.js';
import type { INestedTypeDeclaration } from '../interfaces/i-nested-type-declaration.js';
import type { ITypeMemberWriter } from '../interfaces/i-type-member-writer.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { ITypeShapeLister } from '../interfaces/i-type-shape-lister.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { ITypeScriptMember } from '../interfaces/i-typescript-member.js';
import type { SourceFileRendererService } from './source-file-renderer.service.js';

/**
 * Declares the nested types of a named type as Stainless SDKs write them (F7):
 * `export namespace AccountCreateParams { export interface Address {…} }`, used as
 * `AccountCreateParams.Address`.
 *
 * @remarks
 * Each nested type's interface comes first, then the namespace of its own nested types. A nested
 * type named like a model one of the namespace's types uses is listed as unwritable: inside the
 * namespace the name would mean the nested type, so the model could not be reached. The members are
 * written by the `ITypeMemberWriter` passed in, so property and type rendering stay in one place.
 */
export class NestedTypeDeclarationService {
  /**
   * @param sourceFileRendererService - writes the doc comments of nested types' members.
   */
  constructor(private readonly sourceFileRendererService: SourceFileRendererService) {}

  /**
   * Declares the namespace of a named type's nested types.
   *
   * @param rootName - the named type, for example `AccountCreateParams`.
   * @param holders - its properties, or the union it is, whose named inline objects are declared, at
   *   every depth.
   * @param scope - where the named type is written, which its nested types' members are written in.
   * @param writer - writes each property.
   * @returns the namespace, or nothing when none holds a named object.
   */
  buildNestedNamespaces(
    rootName: string,
    holders: readonly INestedTypeHolder[],
    scope: ITypeScope,
    writer: ITypeMemberWriter,
  ): ITypeScriptDeclaration[] {
    const members = this.buildNestedMembers(rootName, holders, scope, writer);
    if (members.length === 0) {
      return [];
    }
    return [
      {
        kind: TypeScriptDeclarationKind.typeNamespace,
        name: rootName,
        isExported: true,
        docComment: null,
        heritage: null,
        members,
        initializer: null,
      },
    ];
  }

  /**
   * Writes the nested types under one parent: each one's interface, then the namespace of its own
   * nested types.
   */
  private buildNestedMembers(
    parentPath: string,
    holders: readonly INestedTypeHolder[],
    scope: ITypeScope,
    writer: ITypeMemberWriter,
  ): ITypeScriptMember[] {
    return this.listNestedObjects(holders).flatMap((object) => {
      const name = object.nestedName?.name ?? '';
      const path = `${parentPath}.${name}`;
      const inner = this.buildNestedMembers(path, object.properties, scope, writer);
      const innerCode = inner.map(({ code }) => code).join('\n\n');
      return [
        {
          docComment: null,
          code: this.renderNestedDeclaration(name, object, scope, writer),
        },
        ...(inner.length === 0
          ? []
          : [{ docComment: null, code: `export namespace ${name} {\n${innerCode}\n}` }]),
      ];
    });
  }

  /**
   * Writes one nested type: an interface of its properties, or a type alias of the intersection
   * when it composes declared models or holds a part no object can merge.
   */
  private renderNestedDeclaration(
    name: string,
    object: IObjectTypeReference,
    scope: ITypeScope,
    writer: ITypeMemberWriter,
  ): string {
    if (object.composedModels.length > 0 || object.unmergedTypes.length > 0) {
      return `export type ${name} = ${writer.renderComposedObject(object, scope)};`;
    }
    return `export interface ${name} {\n${this.renderMembers(object, scope, writer)}\n}`;
  }

  /**
   * Writes the members of an interface or an object type, each after its doc comment: the
   * properties, then the index signature of any extra properties.
   *
   * @param source - the object whose members are written.
   * @param scope - where the members are written.
   * @param writer - writes each member.
   * @returns the members, separated by a blank line.
   */
  renderMembers(source: IComposedTypeSource, scope: ITypeScope, writer: ITypeMemberWriter): string {
    return writer
      .buildMembers(source, scope)
      .map(
        (member) =>
          `${this.sourceFileRendererService.renderDocComment(member.docComment)}${member.code}`,
      )
      .join('\n\n');
  }

  /**
   * Lists what the namespace of a named type's nested types cannot hold: a nested object an
   * interface cannot hold, a type its members use that cannot be written, and a nested type named
   * like a model a nested type uses, which TypeScript would silently resolve to the nested type.
   *
   * @param rootName - the named type, for example `AccountCreateParams`.
   * @param holders - its properties, or the union it is, whose named inline objects are declared, at
   *   every depth.
   * @param scope - where the named type is written, which names the models its nested types use.
   * @param lister - lists what each nested object and member type cannot hold.
   * @returns the shapes, nested type by nested type, depth first.
   */
  listNestedShapes(
    rootName: string,
    holders: readonly INestedTypeHolder[],
    scope: ITypeScope,
    lister: ITypeShapeLister,
  ): IUnwritableShape[] {
    const nestedTypes = this.listNestedTypes(rootName, holders);
    const usedModelNames = nestedTypes.flatMap(({ object }) =>
      lister.listModelNames(object, scope),
    );
    return nestedTypes.flatMap(({ path, object, specPointer }) => {
      const name = object.nestedName?.name ?? '';
      const subject = `nested type ${path}`;
      return [
        ...(usedModelNames.includes(name)
          ? [
              toUnwritableShape(
                UnwritableShapeKind.hiddenModel,
                specPointer,
                `${subject}: inside namespace ${rootName} it would hide the model ${name}, which a nested type uses; rename the property or the model`,
              ),
            ]
          : []),
        ...lister.listMemberTypeShapes(subject, object, specPointer),
      ];
    });
  }

  /**
   * Lists every nested type under a parent, at every depth, with its dotted path and the pointer of
   * the property that holds it.
   */
  private listNestedTypes(
    parentPath: string,
    holders: readonly INestedTypeHolder[],
  ): INestedTypeDeclaration[] {
    return holders.flatMap(({ type, specPointer }) =>
      this.findNestedObject(type).flatMap((object) => {
        const path = `${parentPath}.${object.nestedName?.name ?? ''}`;
        return [{ path, object, specPointer }, ...this.listNestedTypes(path, object.properties)];
      }),
    );
  }

  /** Lists the named objects the holders hold, directly, as array items or as union variants, in order. */
  private listNestedObjects(holders: readonly INestedTypeHolder[]): IObjectTypeReference[] {
    return holders.flatMap(({ type }) => this.findNestedObject(type));
  }

  /**
   * The named object a type is, or holds as an array's item, as a union's variants or as an unnamed
   * map's values (`credentials` gives `InstanceCreateParams.Credentials`, hypeman-ts 22f83f9d
   * `src/resources/instances/instances.ts:822,915`; the SDK model names it since M18 task 1325).
   */
  private findNestedObject(type: TypeReference): IObjectTypeReference[] {
    if (type.kind === TypeReferenceKind.array) {
      return this.findNestedObject(type.items);
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.flatMap((variant) => this.findNestedObject(variant.type));
    }
    if (type.kind !== TypeReferenceKind.object) {
      return [];
    }
    if (type.nestedName !== null) {
      return [type];
    }
    return type.additionalProperties === null
      ? []
      : this.findNestedObject(type.additionalProperties);
  }
}
