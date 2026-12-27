import type { IMethodModel, IModelDefinition, TypeReference } from '@stainlex/sdk-model';

import { toFieldDocumentation } from '../constants/documented-field.constant.js';
import { GeneratedTypeKind } from '../enums/generated-type-kind.enum.js';
import type { IDeclarationWalk } from '../interfaces/i-declaration-walk.js';
import type { IDeclaredModelPath } from '../interfaces/i-declared-model-path.js';
import type { IGeneratedDeclaration } from '../interfaces/i-generated-declaration.js';
import type { IGeneratedMember } from '../interfaces/i-generated-member.js';
import type { IGeneratedMethod } from '../interfaces/i-generated-method.js';
import type { IGeneratedType } from '../interfaces/i-generated-type.js';
import type { ISdkJsonDeclaration } from '../interfaces/i-sdk-json-declaration.js';
import type { ISdkJsonDeclarationRequest } from '../interfaces/i-sdk-json-declaration-request.js';
import type { ISdkJsonLocatedMethod } from '../interfaces/i-sdk-json-located-method.js';
import type { ISdkJsonLocatedModel } from '../interfaces/i-sdk-json-located-model.js';
import type { ISdkJsonMethodDeclaration } from '../interfaces/i-sdk-json-method-declaration.js';
import type { IDeclarationDialect } from '../ports/declaration-dialect.port.js';
import type { IGeneratedSource } from '../ports/generated-source.port.js';
import { DeclarationChildrenService } from './declaration-children.service.js';

/** The return types that hold nothing to document. */
const emptyTypeNames: readonly string[] = ['void', 'None', 'error', 'undefined'];

/** The fields a plain name leaves empty in `IGeneratedType`. */
const noParts = { literal: null, parts: [], members: [] };

/** What ends the path of a model's declaration (docs-ui `components/sdk.tsx:617@5ae2b1f`). */
const schemaSegment = '(schema)';

/** What ends the path of a model's request form, when it is written apart (stainlex's own). */
const requestSegment = '(params)';

/**
 * Writes one language's SDKJSON declarations from its generated source (F45, D221, M20 task 1570).
 *
 * @remarks
 * - **No drift.** Every name, type, optionality and signature is read back from the source the
 *   target's own writer writes, never spelled a second time; the SDK model adds only what the
 *   source does not say (`DeclarationChildrenService`).
 * - **Shape.** A flat map, each declaration naming the ones below it by path, as docs-ui walks it
 *   (docs-platform `packages/docs-ui/src/components/sdk.tsx:488-526`,
 *   `markdown/index.ts:41-83@5ae2b1f`). A method's arguments are `paramsChildren`, without the
 *   request options; what it responds with is `responseChildren`, the wrapper (`APIPromise`, a page,
 *   a stream) taken off.
 * - **Order.** The methods in the request's order, then the models', arguments' and responses' types,
 *   each before what is below it (P3).
 */
export class DeclarationTreeService {
  private readonly declarationChildrenService: DeclarationChildrenService;

  /**
   * @param dialect - names the language's nodes.
   */
  constructor(private readonly dialect: IDeclarationDialect) {
    this.declarationChildrenService = new DeclarationChildrenService(dialect);
  }

  /**
   * Writes the declarations.
   *
   * @param request - the methods and models to declare.
   * @param source - the target's generated source.
   * @returns each declaration once; none for a method or model the target does not write.
   */
  buildDeclarations(
    request: ISdkJsonDeclarationRequest,
    source: IGeneratedSource,
  ): ISdkJsonDeclaration[] {
    const walk: IDeclarationWalk = {
      source,
      modelPaths: this.mapModelPaths(request.models, source),
      types: new Map(),
      sharedChildren: new Map(),
    };
    for (const { definition } of request.models) {
      for (const form of source.listModelForms(definition)) {
        this.addModel(definition, form, walk);
      }
    }
    const methods = request.methods.flatMap((method) => this.buildMethod(method, walk));
    for (const path of walk.sharedChildren.keys()) {
      this.shareChildren(path, walk);
    }
    return [...methods, ...walk.types.values()];
  }

  /** Gives each written form of each model its path. */
  private mapModelPaths(
    models: readonly ISdkJsonLocatedModel[],
    source: IGeneratedSource,
  ): Map<IGeneratedDeclaration, IDeclaredModelPath> {
    return new Map(
      models.flatMap(({ definition, stainlessPath }) =>
        source.listModelForms(definition).map((form, index) => {
          const segment = index === 0 ? schemaSegment : requestSegment;
          return [form, { path: `${stainlessPath} > ${segment}`, modelPath: stainlessPath }];
        }),
      ),
    );
  }

  /** Declares one form of a model. */
  private addModel(
    definition: IModelDefinition,
    form: IGeneratedDeclaration,
    walk: IDeclarationWalk,
  ): void {
    const place = walk.modelPaths.get(form);
    if (place === undefined) {
      return;
    }
    const { name, specPointer, nonObjectType, description, deprecation } = definition;
    this.declarationChildrenService.addDeclaration(
      {
        path: place.path,
        type: { kind: GeneratedTypeKind.reference, text: form.name, name: form.name, ...noParts },
        reference: nonObjectType,
        fields: nonObjectType === null ? definition.properties : null,
        scope: form.scope,
        trail: [],
      },
      form,
      toFieldDocumentation(
        { wireName: name, specPointer, type: nonObjectType, description, deprecation },
        this.dialect.target,
      ),
      walk,
    );
  }

  /** Declares a method, its arguments and what it responds with. */
  private buildMethod(
    { located, stainlessPath }: ISdkJsonLocatedMethod,
    walk: IDeclarationWalk,
  ): ISdkJsonMethodDeclaration[] {
    const method = walk.source.findMethod(located);
    if (method === null) {
      return [];
    }
    const declaration = {
      kind: `${this.dialect.declarationPrefix}Function`,
      stainlessPath,
      ident: method.name,
      ...this.dialect.toMethodFields(located, method, (type) =>
        this.declarationChildrenService.toTypeNode(type, method.scope, walk),
      ),
      text: method.text,
      paramsChildren: this.dialect
        .listDocumentedParameters(method)
        .map((argument) => this.addArgument(argument, method, { located, stainlessPath }, walk)),
      responseChildren: this.addResponses(method, { located, stainlessPath }, walk),
    };
    return [declaration];
  }

  /** Declares one argument: a parameter of its own, or the params object that holds the others. */
  private addArgument(
    argument: IGeneratedMember,
    { scope }: IGeneratedMethod,
    { located, stainlessPath }: ISdkJsonLocatedMethod,
    walk: IDeclarationWalk,
  ): string {
    const { parameters } = located.method;
    const parameter =
      parameters.find((candidate) => this.dialect.isParameterArgument(argument, candidate)) ?? null;
    return this.declarationChildrenService.addMember(
      {
        path: `${stainlessPath} > (param) ${argument.name}`,
        type: argument.type,
        reference: parameter?.type ?? null,
        fields: parameter === null ? parameters : null,
        scope,
        trail: [],
      },
      argument,
      parameter,
      walk,
    );
  }

  /** Declares what a method responds with: one type, or a second when it also streams. */
  private addResponses(
    method: IGeneratedMethod,
    { located, stainlessPath }: ISdkJsonLocatedMethod,
    walk: IDeclarationWalk,
  ): string[] {
    const references = listResponseReferences(located.method);
    const types = method.returns
      .flatMap((type) => this.unwrapResponse(type, method.scope, walk))
      .filter(({ name }) => name === null || !emptyTypeNames.includes(name));
    const distinct = types.filter(
      ({ text }, index) => types.findIndex((type) => type.text === text) === index,
    );
    return distinct.map((type, index) =>
      this.declarationChildrenService.addType(
        {
          path: `${stainlessPath} > (response)${index === 0 ? '' : ` ${index + 1}`}`,
          type,
          reference: references[index] ?? null,
          fields: null,
          scope: method.scope,
          trail: [],
        },
        walk,
      ),
    );
  }

  /** Takes a promise, a page, a stream or a pointer off what a method returns. */
  private unwrapResponse(
    type: IGeneratedType,
    scope: string,
    walk: IDeclarationWalk,
  ): IGeneratedType[] {
    if (type.kind === GeneratedTypeKind.union) {
      return type.parts.flatMap((part) => this.unwrapResponse(part, scope, walk));
    }
    const inner = type.parts.at(-1);
    const isWrapper =
      type.kind === GeneratedTypeKind.pointer ||
      (type.kind === GeneratedTypeKind.reference &&
        type.name !== null &&
        walk.source.findDeclaration(type.name, scope) === null);
    return isWrapper && inner !== undefined && inner.kind !== GeneratedTypeKind.literal
      ? this.unwrapResponse(inner, scope, walk)
      : [type];
  }

  /** Gives a declaration typed by a model that model's children, a model's alias's first. */
  private shareChildren(path: string, walk: IDeclarationWalk): void {
    const source = walk.sharedChildren.get(path);
    if (source === undefined) {
      return;
    }
    walk.sharedChildren.delete(path);
    this.shareChildren(source, walk);
    const declaration = walk.types.get(path);
    const shared = walk.types.get(source);
    if (declaration !== undefined && shared !== undefined) {
      const { children, childrenParentSchema } = shared;
      walk.types.set(path, {
        ...declaration,
        children,
        ...(childrenParentSchema === undefined ? {} : { childrenParentSchema }),
      });
    }
  }
}

/** Lists the SDK model's types of what a method responds with: its response or item, its event. */
function listResponseReferences(method: IMethodModel): Array<TypeReference | null> {
  const eventType = method.streaming?.eventType ?? null;
  const response = method.pagination?.itemType ?? method.responseType;
  const isStreamOnly = method.streaming !== null && method.streaming.paramDiscriminator === null;
  return isStreamOnly ? [eventType] : [response, eventType];
}
