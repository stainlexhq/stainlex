import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { argumentFaultLines, toDriverStreamLines } from '../constants/go-streaming.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { findRawBody, isRawResponse } from '../constants/go-raw-content.constant.js';
import {
  listV1ParamsFields,
  listParamsFields,
  listPathArguments,
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDriverFileParts } from '../interfaces/i-go-driver-file-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** The head of an invocation's function literal, whose body follows on the next lines. */
const invocationHead = 'func(ctx context.Context, opts []option.RequestOption) callOutcome {';

/** How a model's raw JSON is read on each surface: from the model on v2, its metadata on v1. */
const rawJsonAccessors: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: '.JSON.RawJSON()',
  [GoSurface.v2]: '.RawJSON()',
};

/**
 * Writes the driver's `prepareCall` cases (M5 task 461): one per written method, by its neutral
 * `<resource>.<method>` name, which reads the call's arguments into typed values and returns the
 * invocation `main.go` runs in the call's mode. Go cannot call a method by name, so there is no
 * reflection: every case is written from the SDK model, as the writer writes the method.
 *
 * @remarks
 * - The arguments are the method's: each path argument, of its Go type, then a raw body, read by
 *   `readerArg` from a string or a harness file (task 457), then its params struct, the
 *   body fields on v1 and every params field on v2 (`GoServiceRenderer`), each set by its Go field
 *   name. An argument the method does not take is a fault, as is a required one left out.
 * - On v2 a field is decoded straight into its declared type: `param.Opt` reads JSON itself, and an
 *   absent key leaves it omitted. On v1 a field is set through the SDK's `F`, or `Null` for a JSON
 *   null; a field holding a model is set through `Raw`, since a v1 params struct cannot be decoded
 *   from JSON. Neither needs the field's type named, so no `param` package is imported.
 * - A model is reported by the JSON the API sent for it, read through `RawJSON()`; a list of models
 *   by each one's; any other result as Go encodes it; no result as `null`.
 */
export class GoDriverCallService {
  /**
   * @param parts - the writer's naming, result-type and surface services.
   */
  constructor(private readonly parts: IGoDriverFileParts) {}

  /**
   * Writes every written method's case, in the writer's order.
   *
   * @param context - the SDK model and the naming of its surface.
   * @returns the case lines.
   */
  buildCallCases(context: IGoTypeContext): string[] {
    return listWrittenResources(context.model.resources).flatMap((resource) =>
      listWrittenMethods(resource.methods).flatMap((method) =>
        this.buildCallCase(resource, method, context),
      ),
    );
  }

  /** One method's case: check and read its arguments, then return its invocation. */
  private buildCallCase(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): string[] {
    const { namingContext } = context;
    const pathArguments = listPathArguments(method);
    const rawBody = findRawBody(method, namingContext.surface);
    const positionalArguments = rawBody === null ? pathArguments : [...pathArguments, rawBody];
    const fields = this.listFields(method, context);
    const streamSwitch = method.streaming?.paramDiscriminator ?? null;
    const wireNames = [
      ...[...positionalArguments, ...fields].map(({ wireName }) => wireName),
      ...(streamSwitch === null ? [] : [streamSwitch]),
    ].map((wireName) => `, ${toGoStringLiteral(wireName)}`);
    const callArguments = [
      'ctx',
      ...positionalArguments.map((_parameter, index) => `arg${index}`),
      ...(fields.length > 0 ? ['body'] : []),
      'opts...',
    ];
    const servicePath = resource.resourcePath
      .map((name) => this.parts.goNamingService.toExportedName(name, namingContext))
      .join('.');
    return [
      `\tcase ${toGoStringLiteral(`${resource.resourcePath.join('.')}.${method.name}`)}:`,
      `\t\tif err := checkArgs(call.Args${wireNames.join('')}); err != nil {`,
      ...argumentFaultLines,
      ...positionalArguments.flatMap((parameter, index) => [
        parameter === rawBody
          ? `\t\targ${index}, err := readerArg(call.Args, ${toGoStringLiteral(parameter.wireName)})`
          : `\t\targ${index}, err := requireArg[${this.parts.goTypeService.requirePathArgumentType(parameter.type, namingContext.surface, `path parameter ${parameter.wireName}`)}](call.Args, ${toGoStringLiteral(parameter.wireName)})`,
        '\t\tif err != nil {',
        ...argumentFaultLines,
      ]),
      ...this.buildBodyLines(resource, method, fields, context),
      ...this.buildReturnLines(method, `client.${servicePath}`, callArguments.join(', '), context),
    ];
  }

  /**
   * The case's return: a streaming method's `consumeStream`, after its awaited twin when a param
   * switches it, a paginated method's prepared call, or the plain `await`.
   */
  private buildReturnLines(
    method: IMethodModel,
    service: string,
    callArguments: string,
    context: IGoTypeContext,
  ): string[] {
    const call = `${service}.${this.parts.goNamingService.toMethodName(method.name, context.namingContext)}(${callArguments})`;
    if (method.streaming !== null) {
      const streamingName = this.parts.goStreamingMethodService.toMethodName(
        method,
        context.namingContext,
      );
      const streamSwitch = method.streaming.paramDiscriminator;
      return toDriverStreamLines(
        streamSwitch,
        this.parts.goStreamingMethodService.toEventTypeName(method, context),
        `${service}.${streamingName}(${callArguments})`,
        streamSwitch === null ? [] : this.buildUnpagedLines(method, call, context),
      );
    }
    if (method.pagination === null) {
      return this.buildUnpagedLines(method, call, context);
    }
    const autoPagingName = this.parts.paginationSchemeService.toAutoPagingMethodName(
      method,
      context,
    );
    return this.buildPagedLines(
      method,
      call,
      `${service}.${autoPagingName}(${callArguments})`,
      context,
    );
  }

  /**
   * An unpaged method's prepared call: its invocation, reporting its result by its kind; for a raw
   * response (task 457), `rawResponseCall` (`content.go`), which reads the body as text when awaited
   * and writes it to disk in `downloadToFile` mode.
   */
  private buildUnpagedLines(method: IMethodModel, call: string, context: IGoTypeContext): string[] {
    if (isRawResponse(method, context.namingContext.surface)) {
      return [
        '\t\treturn rawResponseCall(func(ctx context.Context, opts []option.RequestOption) (rawResponse, error) {',
        `\t\t\treturn ${call}`,
        '\t\t}), nil',
      ];
    }
    return [
      `\t\treturn &preparedCall{await: ${invocationHead}`,
      ...this.buildResultLines(method, call, context),
      '\t\t}}, nil',
    ];
  }

  /**
   * A paginated method's prepared call: `await` reports the first page by the JSON the API sent
   * for it; `pages` reports each page's items, following `GetNextPage` until it returns no page;
   * `iterateAll` reports every item of the method's `<Method>AutoPaging` pager, read with `Next` and
   * `Current`, then `Err`. Each raw JSON is read as the surface reads it (`rawJsonAccessors`).
   */
  private buildPagedLines(
    method: IMethodModel,
    call: string,
    autoPagingCall: string,
    context: IGoTypeContext,
  ): string[] {
    const itemsField = this.requireItemsFieldName(method, context);
    const rawJson = rawJsonAccessors[context.namingContext.surface];
    return [
      '\t\treturn &preparedCall{',
      `\t\t\tawait: ${invocationHead}`,
      ...[...this.buildErrorLines(call), `\t\t\treturn rawResult(res${rawJson})`].map(
        (line) => `\t${line}`,
      ),
      '\t\t\t},',
      `\t\t\tpages: ${invocationHead}`,
      `\t\t\t\tpage, err := ${call}`,
      '\t\t\t\tpages := [][]string{}',
      '\t\t\t\tfor err == nil && page != nil {',
      `\t\t\t\t\titems := make([]string, 0, len(page.${itemsField}))`,
      `\t\t\t\t\tfor _, item := range page.${itemsField} {`,
      `\t\t\t\t\t\titems = append(items, item${rawJson})`,
      '\t\t\t\t\t}',
      '\t\t\t\t\tpages = append(pages, items)',
      '\t\t\t\t\tpage, err = page.GetNextPage()',
      '\t\t\t\t}',
      '\t\t\t\tif err != nil {',
      '\t\t\t\t\treturn errorOutcome(err)',
      '\t\t\t\t}',
      '\t\t\t\treturn rawPagesResult(pages)',
      '\t\t\t},',
      `\t\t\titerateAll: ${invocationHead}`,
      `\t\t\t\tpager := ${autoPagingCall}`,
      '\t\t\t\titems := []string{}',
      '\t\t\t\tfor pager.Next() {',
      `\t\t\t\t\titems = append(items, pager.Current()${rawJson})`,
      '\t\t\t\t}',
      '\t\t\t\tif err := pager.Err(); err != nil {',
      '\t\t\t\t\treturn errorOutcome(err)',
      '\t\t\t\t}',
      '\t\t\t\treturn rawListResult(items)',
      '\t\t\t},',
      '\t\t}, nil',
    ];
  }

  /**
   * The Go field of a paginated method's page that holds its items, from its scheme's page on the
   * surface.
   *
   * @throws UnwritableSdkModelException when the scheme is not written (a missed shape).
   */
  private requireItemsFieldName(method: IMethodModel, context: IGoTypeContext): string {
    const scheme = context.model.paginationSchemes.find(
      ({ name }) => name === method.pagination?.schemeName,
    );
    if (scheme === undefined) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its pagination');
    }
    const page =
      context.namingContext.surface === GoSurface.v1
        ? this.parts.v1PaginationSchemeService.resolveScheme(scheme, context)
        : this.parts.paginationSchemeService.resolveScheme(scheme, context).page;
    if (page === null) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its pagination');
    }
    return page.itemsFieldName;
  }

  /** The params fields the method's struct holds on its surface. */
  private listFields(method: IMethodModel, context: IGoTypeContext): IParameterModel[] {
    return context.namingContext.surface === GoSurface.v1
      ? listV1ParamsFields(method)
      : listParamsFields(method);
  }

  /** The params struct, each field set from its argument. */
  private buildBodyLines(
    resource: IGoWrittenResource,
    method: IMethodModel,
    fields: readonly IParameterModel[],
    context: IGoTypeContext,
  ): string[] {
    if (fields.length === 0) {
      return [];
    }
    const { namingContext } = context;
    const typeName = this.parts.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      namingContext,
    );
    return [
      `\t\tbody := sdk.${typeName}{}`,
      ...fields.flatMap((parameter) => [
        `\t\tif ${this.toFieldSetter(parameter, context)}; err != nil {`,
        ...argumentFaultLines,
      ]),
    ];
  }

  /** The statement that sets one field from its argument, as the surface takes it. */
  private toFieldSetter(parameter: IParameterModel, context: IGoTypeContext): string {
    const { namingContext } = context;
    const fieldName =
      namingContext.surface === GoSurface.v1
        ? this.parts.v1TypeService.toFieldName(parameter.name, context)
        : this.parts.responseTypeService.toFieldName(parameter.name, context);
    const head = `call.Args, ${toGoStringLiteral(parameter.wireName)}, ${String(parameter.isRequired)}, &body.${fieldName}`;
    if (namingContext.surface === GoSurface.v2) {
      return `_, err := decodeArg(${head})`;
    }
    return this.isDecodable(parameter.type, context.model)
      ? `err := setField(${head}, sdk.F, sdk.Null)`
      : `err := setRawField(${head}, sdk.Raw)`;
  }

  /**
   * Whether a v1 field's value type decodes from JSON: a primitive, an enum, or a list of those. A
   * model, a union or a map does not, as its params form holds `param.Field`s.
   */
  private isDecodable(type: TypeReference, model: ISdkModel): boolean {
    if (type.kind === TypeReferenceKind.array) {
      return this.isDecodable(type.items, model);
    }
    if (type.kind === TypeReferenceKind.model) {
      const definition = model.models.find(({ name }) => name === type.name);
      return definition?.nonObjectType?.kind === TypeReferenceKind.enum;
    }
    return type.kind === TypeReferenceKind.primitive || type.kind === TypeReferenceKind.enum;
  }

  /**
   * The invocation's body: the call, then its result reported by its kind.
   *
   * @throws UnwritableSdkModelException when the surface cannot write the response (a missed shape).
   */
  private buildResultLines(method: IMethodModel, call: string, context: IGoTypeContext): string[] {
    const { surface } = context.namingContext;
    const resultType =
      surface === GoSurface.v1
        ? this.parts.v1TypeService.toMethodResultType(method, context)
        : this.parts.responseTypeService.toMethodResultType(method, context);
    if (resultType === undefined) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its response');
    }
    const { responseType } = method;
    if (resultType === null || responseType === null) {
      return [`\t\t\treturn emptyResult(${call})`];
    }
    const accessor = rawJsonAccessors[surface];
    if (this.isObjectModel(responseType, context.model)) {
      return [...this.buildErrorLines(call), `\t\t\treturn rawResult(res${accessor})`];
    }
    if (
      responseType.kind === TypeReferenceKind.array &&
      this.isObjectModel(responseType.items, context.model)
    ) {
      return [
        ...this.buildErrorLines(call),
        '\t\t\titems := make([]string, 0, len(*res))',
        '\t\t\tfor _, item := range *res {',
        `\t\t\t\titems = append(items, item${accessor})`,
        '\t\t\t}',
        '\t\t\treturn rawListResult(items)',
      ];
    }
    return [`\t\t\treturn valueResult(${call})`];
  }

  /** The call, with its error reported. */
  private buildErrorLines(call: string): string[] {
    return [
      `\t\t\tres, err := ${call}`,
      '\t\t\tif err != nil {',
      '\t\t\t\treturn errorOutcome(err)',
      '\t\t\t}',
    ];
  }

  /**
   * Whether a written result type is a struct with its raw JSON: a declared object model, which both
   * surfaces write so, or an object no model declares, which v2 writes as the method's own struct
   * (`ResponseTypeService.toMethodResponse`); a map is a value.
   */
  private isObjectModel(type: TypeReference, model: ISdkModel): boolean {
    if (type.kind === TypeReferenceKind.object) {
      return type.additionalProperties === null;
    }
    return (
      type.kind === TypeReferenceKind.model &&
      model.models.find(({ name }) => name === type.name)?.nonObjectType === null
    );
  }
}
