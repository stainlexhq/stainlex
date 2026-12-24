import { listNamedModels, listPartTypes } from '../constants/model-reach.constant.js';
import { listOperationModelNames } from '../constants/operation-reach.constant.js';
import { ModelWireUse } from '../enums/model-wire-use.enum.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IModelSpecReach } from '../interfaces/i-model-spec-reach.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceTree } from '../interfaces/i-resource-tree.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/**
 * Records which sides of the wire use each declared model (TS-2, OD-6), so a target writer can write
 * `X` and `XParam` only for a model used on both sides, as Cloudflare's SDK does (CF-M2c 6).
 *
 * @remarks
 * Split out of `ModelDefinitionService`, which builds each model from its schema alone and would
 * pass the file cap with the walk: this pass needs every built method, which only exists after the
 * resource tree is built.
 *
 * It walks the SDK model's types, never the spec, so it sees each method as the writer does. The
 * TypeScript writer's `TypePositionService.listModelNames` walks the same types for imports, but a
 * target cannot be imported here, and it lists names in a position rather than closing over models.
 */
export class ModelWireUseService {
  /**
   * Records which sides of the wire use each model, once every method is built: a model reached
   * from a request type is request-used, one reached from a response type response-used.
   *
   * @remarks
   * - Request types are each method's parameters (its body among them) and the models its params
   *   compose, and a websocket method's client events and handshake query. Response types are each
   *   method's response and stream event, a websocket method's server events and each
   *   webhook-unwrap method's event. This is the split the TypeScript writer's `TypePosition` makes
   *   (`MethodOwnedTypeService`, `MethodTypeDeclarationService`); a dual-mode streaming method's
   *   params split adds no type of its own.
   * - A model reached through an inline type, a union variant, an `allOf` or another model's fields
   *   takes the use of every path that reaches it. A model reached from nothing is `response`,
   *   which writes it unchanged. An alias model is never reached: it has no schema, so no type
   *   names it (a link such as `param_model` or `stream_event_model` never resolves to an alias),
   *   and it stays `response` whatever its target's use. A writer reads its target's use instead:
   *   the TypeScript writer gives `type A = X` a Param form when `X` has one (OD-64). UNCONFIRMED
   *   (D38): whether Stainless does.
   * - A request names a model's `param_model` in its place, as the writer swaps it
   *   (`TypePositionService.resolveModelName`): at every reference a request position names, an
   *   inline object nested in a params field included, never inside a declared model's own fields,
   *   which the writer declares once as their spec authors them. So a `param_model` model that a
   *   request model's field names is request-used itself. UNCONFIRMED (D38): whether Stainless
   *   counts the swapped model's request use.
   * - A body the SDK model flattens into params fields names no model of its own, so the model
   *   whose fields it copies is not request-used; only the models those fields name are. Seen once
   *   at Cloudflare (CF-M2c 4: `AccountUpdateParams`, no `AccountParam`); UNCONFIRMED as a rule.
   * - A schema the SDK model types in place (a websocket handshake query, an inline body) is not a
   *   use of the declared model that shares it; only the models its fields name are.
   * - Every method counts, whatever targets it is excluded from, because the SDK model is
   *   target-neutral. UNCONFIRMED: whether Stainless leaves out a method a target skips.
   * - Pagination sets only each method's page, so the tree before paging gives the same uses.
   * - `isReachedByMethod` is either use, plus a model a request names before its `param_model` swap,
   *   so a model whose twin is sent stays reached, and a method's body model, flattened or not (H
   *   writes `StandbyInstanceRequestParam` for one, H:instance.go:1281@8dd4897), and the event of a
   *   `text/event-stream` response no `streaming` block configures (H streams `BuildEvent`,
   *   H:build.go:83, 165@8dd4897), neither of which changes `wireUse`. An alias is reached when
   *   its target is (UNCONFIRMED: no pin shows an unreached alias, D113). A model already
   *   recorded as reached stays reached (`recordSpecReach`, or a target's second pass).
   * - `isReachedByForcedModel` is the same closure from each `force_generation` model, so a forced model's
   *   references are written with it (D113, fix round 2).
   *
   * @param tree - every built method: the client's and each resource's, at any depth.
   * @param models - every model definition, the `$shared` ones included.
   * @param wholeBodyModelNames - the models a target sends whole where the SDK model flattens the
   *   body into params fields (`IMethodModel.bodyModelName`), each then request-used too; none for
   *   the SDK model itself. The Go writer names them (task 639).
   * @returns the definitions, in the same order, each with its `wireUse`, `isReachedByMethod` and
   *   `isReachedByForcedModel`.
   */
  recordWireUse(
    tree: IResourceTree,
    models: readonly IModelDefinition[],
    wholeBodyModelNames: readonly string[] = [],
  ): IModelDefinition[] {
    const definitions = new Map(models.map((model) => [model.name, model]));
    const resources = this.flattenResources(tree.resources);
    const requestModelNames = this.listRequestTypes(tree, resources).flatMap((type) =>
      listNamedModels(type),
    );
    const requestNames = this.collectReachedModelNames(
      [
        ...requestModelNames.map((name) => definitions.get(name)?.paramsModelName ?? name),
        ...wholeBodyModelNames,
      ],
      definitions,
    );
    const responseNames = this.collectReachedModelNames(
      this.listResponseTypes(tree, resources).flatMap((type) => listNamedModels(type)),
      definitions,
    );
    const reachedNames = this.collectReachedModelNames(
      [
        ...requestNames,
        ...responseNames,
        ...requestModelNames,
        ...this.listOtherReachingNames(tree, resources, models),
      ],
      definitions,
    );
    const forcedNames = this.collectReachedModelNames(
      models.filter(({ isForced }) => isForced).map(({ name, aliasOf }) => aliasOf ?? name),
      definitions,
    );
    return models.map((model) => ({
      ...model,
      wireUse: this.decideWireUse(requestNames.has(model.name), responseNames.has(model.name)),
      isReachedByMethod: reachedNames.has(model.aliasOf ?? model.name),
      isReachedByForcedModel: model.isForced || forcedNames.has(model.aliasOf ?? model.name),
    }));
  }

  /**
   * Records each model's uses once every method is built: the models the bound operations name in
   * the spec (`recordSpecReach`), then each model's wire use and reach (`recordWireUse`), and drops a
   * model whose only use is a spread request body (`dropSpreadOnlyModels`).
   *
   * @param tree - every built method.
   * @param declaredModels - the declared model definitions.
   * @param sharedModels - the `$shared` model definitions, after the declared ones.
   * @param context - the schema context the operations are bound in.
   * @returns the models kept, in the same order, each with its `wireUse`, `isReachedByMethod` and
   *   `isReachedByForcedModel`.
   */
  recordModelUses(
    tree: IResourceTree,
    declaredModels: readonly IModelDefinition[],
    sharedModels: readonly IModelDefinition[],
    context: ISchemaContext,
  ): IModelDefinition[] {
    const specReach = this.recordSpecReach(tree, declaredModels, context);
    return this.dropSpreadOnlyModels(
      this.recordWireUse(tree, [...specReach.definitions, ...sharedModels]),
      specReach.spreadModelNames,
    );
  }

  /**
   * Records which models the bound operations name in the spec (`listOperationModelNames`): each
   * method's path-item parameters, error responses, a response envelope `unwrap_response_fields`
   * removes, and a schema a model's `deduplicate` lists as its copy included,
   * which the SDK model's types do not carry: a model reached only that way is method-reached, so Go
   * keeps writing it as before D113 (fix round 2 ruling: D113 removes only what the pin shows).
   *
   * @param tree - every built method.
   * @param models - the declared model definitions.
   * @param context - the schema context: the spec the operations are bound in, and the model-name
   *   lookups by reference and by copied schema's pointer.
   * A spread request body (a nullable reference whose fields are the params, F19) reaches the
   * models its fields name, not its own: that model is listed apart for `dropSpreadOnlyModels`.
   *
   * @returns the definitions, in the same order, each `isReachedByMethod` when an operation names it
   *   (`recordWireUse` keeps that and adds what the types reach), and the models spread bodies name.
   */
  private recordSpecReach(
    tree: IResourceTree,
    models: readonly IModelDefinition[],
    context: ISchemaContext,
  ): IModelSpecReach {
    const methods = [
      ...tree.clientMethods,
      ...this.flattenResources(tree.resources).flatMap(({ methods: own }) => own),
    ];
    const reach = listOperationModelNames(
      context,
      methods.map(({ specPointer }) => specPointer),
    );
    const definitions = models.map((model) => ({
      ...model,
      isReachedByMethod:
        model.isReachedByMethod ||
        reach.names.has(model.name) ||
        (model.specPointer !== null && reach.references.has(`#${model.specPointer}`)),
    }));
    return { definitions, spreadModelNames: reach.spreadNames };
  }

  /**
   * Drops each model whose only use is a spread request body: one a spread body names
   * (`IModelSpecReach.spreadModelNames`) that no method and no forced model reaches, and that no
   * kept model's fields, parts or alias name. No target writes it, as honcho-python-core writes no
   * `session_get` module for `SessionGet`, the nullable body of its two session list methods
   * (stainless.yml:25, no `types/workspaces/session_get*.py`@9be4f05; M18 task 1324 fix round 1).
   * UNCONFIRMED for TypeScript and Go: no pin shows the case.
   *
   * @param models - every model, wire use and reach recorded (`recordWireUse`).
   * @param spreadModelNames - the models spread bodies name.
   * @returns the models kept, in the same order.
   */
  private dropSpreadOnlyModels(
    models: readonly IModelDefinition[],
    spreadModelNames: ReadonlySet<string>,
  ): IModelDefinition[] {
    const isSpreadOnly = (model: IModelDefinition): boolean =>
      spreadModelNames.has(model.name) && !model.isReachedByMethod && !model.isReachedByForcedModel;
    const keptNames = this.collectReachedModelNames(
      models
        .filter((model) => !isSpreadOnly(model))
        .flatMap(({ name, aliasOf }) => (aliasOf === null ? [name] : [name, aliasOf])),
      new Map(models.map((model) => [model.name, model])),
    );
    return models.filter(({ name }) => keptNames.has(name));
  }

  /**
   * Lists the names that reach a model without changing its wire use: each method's body model, the
   * event of each unconfigured event stream, and each model already recorded as reached
   * (`recordSpecReach`, or an earlier `recordWireUse`).
   */
  private listOtherReachingNames(
    tree: IResourceTree,
    resources: readonly IResourceModel[],
    models: readonly IModelDefinition[],
  ): string[] {
    return [
      ...this.listBodyModelNames(tree, resources),
      ...this.listUnconfiguredStreamTypes(tree, resources).flatMap((type) => listNamedModels(type)),
      ...models.filter(({ isReachedByMethod }) => isReachedByMethod).map(({ name }) => name),
    ];
  }

  /** Lists a resource and its sub-resources at any depth, parent first. */
  private flattenResources(resources: readonly IResourceModel[]): IResourceModel[] {
    return resources.flatMap((resource) => [
      resource,
      ...this.flattenResources(resource.subresources),
    ]);
  }

  /** Lists the types a caller sends: params fields, bodies, params compositions, client events. */
  private listRequestTypes(
    tree: IResourceTree,
    resources: readonly IResourceModel[],
  ): TypeReference[] {
    const methods = [...tree.clientMethods, ...resources.flatMap(({ methods }) => methods)];
    return [
      ...methods.flatMap(({ parameters, paramsComposedModels }) => [
        ...parameters.map(({ type }) => type),
        ...paramsComposedModels,
      ]),
      ...resources.flatMap(({ webSocketMethod }) =>
        webSocketMethod === null ? [] : [webSocketMethod.clientEvent, webSocketMethod.query],
      ),
    ].filter((type) => type !== null);
  }

  /** Lists the declared models each method's body is, flattened into params fields or not. */
  private listBodyModelNames(tree: IResourceTree, resources: readonly IResourceModel[]): string[] {
    return [...tree.clientMethods, ...resources.flatMap(({ methods }) => methods)].flatMap(
      ({ bodyModelName }) => (bodyModelName === null ? [] : [bodyModelName]),
    );
  }

  /** Lists the event types of the `text/event-stream` responses no `streaming` block configures. */
  private listUnconfiguredStreamTypes(
    tree: IResourceTree,
    resources: readonly IResourceModel[],
  ): TypeReference[] {
    return [...tree.clientMethods, ...resources.flatMap(({ methods }) => methods)].flatMap(
      ({ unconfiguredEventStream }) =>
        unconfiguredEventStream === null ? [] : [unconfiguredEventStream.eventType],
    );
  }

  /** Lists the types the API returns: responses, stream, server and webhook events. */
  private listResponseTypes(
    tree: IResourceTree,
    resources: readonly IResourceModel[],
  ): TypeReference[] {
    const methods = [...tree.clientMethods, ...resources.flatMap(({ methods }) => methods)];
    return [
      ...methods.flatMap(({ responseType, streaming }) => [
        responseType,
        streaming?.eventType ?? null,
      ]),
      ...resources.flatMap(({ webSocketMethod, webhookUnwrapMethods }) => [
        webSocketMethod?.serverEvent ?? null,
        ...webhookUnwrapMethods.map(({ event }) => event),
      ]),
    ].filter((type) => type !== null);
  }

  /**
   * Collects the models some models reach, themselves included: through each one's fields, its
   * composed models, its unmerged parts and its non-object type. A model met twice, or on a cycle,
   * is walked once.
   */
  private collectReachedModelNames(
    names: readonly string[],
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): Set<string> {
    const reached = new Set<string>();
    const pending = [...names];
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      const definition = definitions.get(name);
      if (definition === undefined || reached.has(name)) {
        continue;
      }
      reached.add(name);
      const ownTypes = definition.nonObjectType === null ? [] : [definition.nonObjectType];
      pending.push(
        ...[...ownTypes, ...listPartTypes(definition)].flatMap((type) => listNamedModels(type)),
      );
    }
    return reached;
  }

  /** Decides a model's wire use from whether a request and a response reach it. */
  private decideWireUse(isRequestUsed: boolean, isResponseUsed: boolean): ModelWireUse {
    if (isRequestUsed && isResponseUsed) {
      return ModelWireUse.both;
    }
    return isRequestUsed ? ModelWireUse.request : ModelWireUse.response;
  }
}
