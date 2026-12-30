import {
  type IMethodModel,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import { mergeRedeclaredFields } from './go-composed-body.constant.js';
import {
  findWholeBody,
  findWholeBodyModelName,
  listParamsFields,
  listV1ParamsFields,
} from './go-written-scope.constant.js';

/**
 * Renames a query parameter and a body field that would take one name in a method's params struct:
 * `query_<name>` and `body_<name>`, so `QueryAPIKey` and `BodyAPIKey`, each sent under its own wire
 * name (R-C).
 *
 * @remarks
 * - The rule is the TypeScript target's (`ParamsFieldNamingService`), whose names Cloudflare's Go SDK
 *   writes too: `OrganizationRevokeUsersParams` holds `QueryDevices` (`query:"devices"`) and
 *   `BodyDevices` (`json:"devices"`) (`cloudflare-go`, `zero_trust/organization.go:1898-1900`, `main`,
 *   read 2026-12-25). Names are compared as Go writes them, so `api_key` and `api-key` clash.
 * - A body sent whole is never renamed: it is the body itself, not a field of it. Any other clash, of a
 *   path or header field, of two fields of one place or of more than two, is left as it is, and
 *   `NameCollisionService` refuses it.
 *
 * @param method - a method of the SDK model.
 * @param goNamingService - names a field as Go writes it.
 * @param namingContext - the SDK model's casing and the Go surface.
 * @returns the method, the same object when no name clashes; renaming twice changes nothing.
 */
const renameClashingParamsFields = (
  method: IMethodModel,
  goNamingService: GoNamingService,
  namingContext: IGoNamingContext,
): IMethodModel => {
  const isV1 = namingContext.surface === GoSurface.v1;
  if (!isV1 && findWholeBodyModelName(method) !== null) {
    return method;
  }
  const fields = isV1 ? listV1ParamsFields(method) : listParamsFields(method);
  const toGoName = ({ name }: IParameterModel): string =>
    goNamingService.toExportedName(name, namingContext);
  const wholeBody = findWholeBody(method);
  const clashingFields = fields.filter((field) => {
    const sameName = fields.filter((candidate) => toGoName(candidate) === toGoName(field));
    const hasOneIn = (location: ParameterLocation): boolean =>
      sameName.filter((candidate) => candidate.location === location && candidate !== wholeBody)
        .length === 1;
    return (
      sameName.length === 2 && hasOneIn(ParameterLocation.query) && hasOneIn(ParameterLocation.body)
    );
  });
  return clashingFields.length === 0
    ? method
    : {
        ...method,
        parameters: method.parameters.map((parameter) =>
          clashingFields.includes(parameter)
            ? { ...parameter, name: `${parameter.location}_${parameter.name}` }
            : parameter,
        ),
      };
};

/**
 * Names the params models a method's request names (`toMethodWithParamsModels`), but for the fields of a body
 * v2 holds whole: they are the fields of the declared model, which name what its spec names.
 */
const nameParamsModels = (
  method: IMethodModel,
  { model, namingContext }: IGoTypeContext,
  goNamingService: GoNamingService,
): IMethodModel => {
  const named = goNamingService.toMethodWithParamsModels(method, model.models);
  const isHeldWhole =
    namingContext.surface === GoSurface.v2 && findWholeBodyModelName(method) !== null;
  return isHeldWhole && named !== method
    ? {
        ...named,
        parameters: named.parameters.map((parameter, index) =>
          parameter.location === ParameterLocation.body
            ? (method.parameters[index] ?? parameter)
            : parameter,
        ),
      }
    : named;
};

/**
 * Gives each field of a method's params struct its type, one place and one name: a model with a
 * `param_model` is that params model in a request, as in TypeScript (`toMethodWithParamsModels`; how a
 * pinned Go SDK writes one is UNCONFIRMED), a composed body's redeclared fields are merged (`mergeRedeclaredFields`), then a query parameter and a body field of one Go name are
 * renamed (`renameClashingParamsFields`).
 *
 * @param method - a method of the SDK model.
 * @param context - the SDK model, which declares the composed models, and its naming.
 * @param goNamingService - names a field as Go writes it.
 * @returns the method Go writes its params struct from.
 */
const settleParamsFields = (
  method: IMethodModel,
  context: IGoTypeContext,
  goNamingService: GoNamingService,
): IMethodModel =>
  renameClashingParamsFields(
    mergeRedeclaredFields(nameParamsModels(method, context, goNamingService), context.model.models),
    goNamingService,
    context.namingContext,
  );

/**
 * Applies `settleParamsFields` to every resource method of an SDK model, once: what writes a method takes it from
 * the settled model, which finds the resource that holds it (`resolveMethodResponseTypeName`). A params model then
 * links none of its own.
 *
 * @param context - the SDK model and its naming.
 * @param goNamingService - names a field as Go writes it.
 * @returns the model Go writes its params structs from.
 */
export const settleModelParamsFields = (
  context: IGoTypeContext,
  goNamingService: GoNamingService,
): ISdkModel => {
  const settleResource = (resource: IResourceModel): IResourceModel => ({
    ...resource,
    methods: resource.methods.map((method) => settleParamsFields(method, context, goNamingService)),
    subresources: resource.subresources.map(settleResource),
  });
  const { models } = context.model;
  const paramsModelNames = new Set(models.map(({ paramsModelName }) => paramsModelName));
  return {
    ...context.model,
    models: models.map((definition) =>
      paramsModelNames.has(definition.name) ? { ...definition, paramsModelName: null } : definition,
    ),
    resources: context.model.resources.map(settleResource),
  };
};
