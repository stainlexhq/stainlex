import type { JsonValue } from '@stainlex/config';
import {
  type IMethodModel,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  isParamsField,
  isPositionalArgument,
  isSpreadBody,
  listComposedBodyFieldNames,
  listSpreadBodyFieldNames,
  ParameterLocation,
} from '@stainlex/sdk-model';

import type { IMethodCall } from '../interfaces/i-method-call.js';
import type { IMethodCallTarget } from '../interfaces/i-method-call-target.js';
import type {
  MethodCallSuppliedValues,
  MethodCallValueReader,
  MethodCallValues,
} from '../interfaces/i-method-call-values.js';
import type { IRenderedArgument } from '../interfaces/i-rendered-argument.js';
import type { ILanguageProfile } from '../ports/language-profile.port.js';

/**
 * Renders a method call against the generated SDK, the way the SDK's own method signature takes
 * it: positional parameters first, then one params object. The README's examples and the snippets
 * are both written through it, so the two never differ (F34, F36).
 *
 * @remarks
 * For a README example the SDK model has already resolved the example to its method and kept only
 * the params that fit it, reporting the rest (F34, G47-I3), so the call compiles against the SDK
 * (F34 acceptance 1). Value types, including nested ones, are rendered as written and not checked
 * against parameter types.
 */
export class MethodCallRenderService {
  /**
   * @param languageProfile - the target's profile: cases resource, method and property names the
   *   way the writer does, and writes every string value escaped as the writer's own literals are.
   */
  constructor(private readonly languageProfile: ILanguageProfile) {}

  /**
   * Builds the call to one method from values keyed by wire name, as a README example gives them.
   *
   * @param model - the SDK model, which holds the method called.
   * @param target - the method, by its resource path and name: a README example resolved to its
   *   method, or the method a snippet is written for.
   * @param values - the values the call sends, as JSON keyed by wire name: a README example's
   *   `params`.
   * @param suppliedValues - values the caller writes itself, as source text keyed by wire name,
   *   which win over `values`: a dual-mode stream's `stream: true`, or the `file_uploads` file.
   *   None by default.
   * @returns the callee, its arguments and the method, for example `client.accounts.create` and
   *   `["{ name: 'Jane' }"]`. The client is named `model.readme.clientVariableName`.
   * @throws Error when the target names no method of the model, or gives a positional parameter
   *   no value, which the SDK model never lets through: a broken invariant, not a user error.
   */
  build(
    model: ISdkModel,
    target: IMethodCallTarget,
    values: MethodCallValues,
    suppliedValues: MethodCallSuppliedValues = {},
  ): IMethodCall {
    const composedNames = listComposedBodyFieldNames(
      this.requireMethod(model, target),
      model.models,
    );
    return this.buildFromReader(
      model,
      target,
      ({ wireName }) => this.renderValue(values, wireName, suppliedValues),
      composedNames,
    );
  }

  /**
   * Builds the call to one method from a value reader, which can tell apart two parameters of one
   * wire name.
   *
   * @param model - the SDK model, which holds the method called.
   * @param target - the method, by its resource path and name.
   * @param readValue - gives each parameter its value.
   * @param composedNames - the fields of the models the body composes the call sets, by wire name,
   *   which no parameter lists; none by default.
   * @returns the call, as `build` returns it.
   * @throws Error as `build` does.
   */
  buildFromReader(
    model: ISdkModel,
    target: IMethodCallTarget,
    readValue: MethodCallValueReader,
    composedNames: readonly string[] = [],
  ): IMethodCall {
    const method = this.requireMethod(model, target);
    const parameters = this.languageProfile.listCallParameters(method);
    const positionalArguments = parameters.filter(isPositionalArgument).map((parameter) => {
      const value = readValue(parameter);
      if (value === null) {
        throw new Error(
          `The call to ${this.describeTarget(target)} gives no ${parameter.wireName}`,
        );
      }
      return value;
    });
    const fields = this.buildFields(method, parameters, readValue, composedNames);
    const callee = [
      model.readme.clientVariableName,
      ...[...target.resourcePath, method.name].map((name) =>
        this.languageProfile.toMemberName(name, model.casing),
      ),
    ].join('.');
    return {
      callee,
      args: fields === null ? positionalArguments : [...positionalArguments, fields],
      isParamsEmpty: fields !== null && fields === this.languageProfile.renderParamsObject([]),
      method,
    };
  }

  /**
   * Finds the method a call invokes, through its resource path.
   *
   * @throws Error when the path or the method is not in the model.
   */
  private requireMethod(model: ISdkModel, target: IMethodCallTarget): IMethodModel {
    let resources: readonly IResourceModel[] = model.resources;
    let methods: readonly IMethodModel[] = model.client.methods;
    for (const name of target.resourcePath) {
      const resource = resources.find((candidate) => candidate.name === name);
      resources = resource?.subresources ?? [];
      methods = resource?.methods ?? [];
    }
    const method = methods.find(({ name }) => name === target.methodName);
    if (method === undefined) {
      throw new Error(`${this.describeTarget(target)} is not a method of the SDK model`);
    }
    return method;
  }

  /**
   * Names a call's method by its dotted path, for an invariant's message.
   *
   * @param target - the method.
   * @returns the path, such as `accounts.create`.
   */
  private describeTarget(target: IMethodCallTarget): string {
    return [...target.resourcePath, target.methodName].join('.');
  }

  /**
   * Builds the params object literal from the target's non-positional parameters
   * (`ILanguageProfile.listCallParameters`): each value as `readValue` gives it, keyed by the name
   * the target gives it. A body that spreads into its variants (`IMethodModel.isBodySpread`) gives
   * its variants' fields instead of the body field (`listSpreadBodyFieldNames`), as the spread
   * params type takes them; the composed models' fields follow, one the params object already has a
   * field of that name for left out.
   *
   * @returns the object literal; `{}` when the method has a params object and the values set no
   *   field, so a per-request options argument still lands in the right position; or `null` when the
   *   method has no params object.
   */
  private buildFields(
    method: IMethodModel,
    parameters: readonly IParameterModel[],
    readValue: MethodCallValueReader,
    composedNames: readonly string[],
  ): string | null {
    const spreadBody = method.parameters.find((parameter) => isSpreadBody(method, parameter));
    const isSpread = ({ wireName, location }: IParameterModel): boolean =>
      wireName === spreadBody?.wireName && location === spreadBody.location;
    const named = parameters
      .filter((parameter) => isParamsField(parameter) && !isSpread(parameter))
      .map(({ wireName, location, name }) => ({ wireName, location, name }));
    const unlistedComposedNames = composedNames.filter((name) =>
      named.every(({ wireName }) => wireName !== name),
    );
    const unlisted = [...listSpreadBodyFieldNames(method), ...unlistedComposedNames].map(
      (name) => ({
        wireName: name,
        location: ParameterLocation.body,
        name,
      }),
    );
    const fields = [...named, ...unlisted].flatMap(
      ({ name, ...parameter }): IRenderedArgument[] => {
        const value = readValue(parameter);
        return value === null ? [] : [{ name, valueSource: value, comment: null }];
      },
    );
    const hasParamsObject =
      method.paramsComposedModels.length > 0 || parameters.some(isParamsField);
    return fields.length > 0 || hasParamsObject
      ? this.languageProfile.renderParamsObject(fields)
      : null;
  }

  /**
   * Renders one parameter's value: the caller's own when it supplies one, else the one in `values`.
   *
   * @returns the source text, or `null` when neither gives the parameter a value.
   */
  private renderValue(
    values: MethodCallValues,
    wireName: string,
    suppliedValues: MethodCallSuppliedValues,
  ): string | null {
    const supplied = suppliedValues[wireName];
    const value = values[wireName];
    if (supplied !== undefined) {
      return supplied;
    }
    return value === undefined ? null : this.toLiteral(value);
  }

  /**
   * Writes a JSON value as source in the target's language: scalars as the profile writes them,
   * `null`, arrays and objects through the profile too, to any depth.
   *
   * @param value - the value, such as one from a README example's `params`.
   */
  toLiteral(value: JsonValue): string {
    if (value === null) {
      return this.languageProfile.nullLiteral;
    }
    if (Array.isArray(value)) {
      return this.languageProfile.renderArrayLiteral(
        value.map((item: JsonValue) => this.toLiteral(item)),
      );
    }
    if (typeof value === 'object') {
      return this.languageProfile.renderObjectLiteral(
        Object.entries(value).map(([name, item]) => ({
          name,
          valueSource: this.toLiteral(item),
          comment: null,
        })),
      );
    }
    return this.languageProfile.toScalarLiteral(value);
  }
}
