import {
  HttpMethod,
  type IMethodModel,
  type ISdkModel,
  ResponseKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  findRawBody,
  goAutoPagingSuffix,
  goStreamingMethodSuffix,
  type GoNamingService,
  type IGoNamingContext,
  listPathArguments,
  listPathFields,
  resolveGoClientName,
  toGoStringLiteral,
  toSurfaceParamsArgumentName,
} from '@stainlex/target-go/naming';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { maxItemsFlagName, outputFlagNames } from '../constants/cli-flag-name.constant.js';
import {
  arrayQueryFormats,
  bodyKindConstants,
  libraryImports,
  nestedQueryFormats,
  sdkImportName,
  standardImports,
  toHandlerName,
  toModuleImports,
} from '../constants/cli-resource-source.constant.js';
import { rawJsonAccessors } from '../constants/cli-surface-slots.constant.js';
import { cliTarget } from '../constants/cli-target.constant.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandSource } from '../interfaces/i-cli-command-source.js';
import type { ICliGoDeclaration } from '../interfaces/i-cli-go-declaration.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/** The lines that return an error already in `err`. */
const returnErrorLines: readonly string[] = ['\tif err != nil {', '\t\treturn err', '\t}'];

/**
 * Writes the function that runs each command (F30, M10 task 806; design §3.2, appendix A.10, A.14 and A.15).
 *
 * @remarks
 * - A handler takes its argument, reads its flags into request options, calls the Go SDK method and shows the
 *   result. The options carry the query, the headers and the body, so the SDK's params stay empty but for a
 *   path parameter v2 keeps there, which the SDK checks before it sends anything.
 * - Only `rawJsonAccessors` differs between the two Go surfaces.
 * - A handler needs these names of package `cmd`'s fixed runtime: `getDefaultRequestOptions`,
 *   `flagOptions` and the body kinds (task 798); `ShowJSON`, `ShowJSONIterator`, `ShowJSONStream` and
 *   `writeBinaryResponse` (task 799). `takeArguments` and `newDisplayOptions` are in `cmd.go`.
 */
export class CliHandlerRenderer {
  /**
   * @param goNamingService - names the SDK's methods and params types as the Go target does.
   */
  constructor(private readonly goNamingService: GoNamingService) {}

  /**
   * Writes one command's handler.
   *
   * @param source - the command.
   * @param context - what the CLI is written from.
   * @returns the function.
   */
  renderHandler(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    const { leaf, typedCommand } = source;
    const name = toHandlerName(leaf.goVariable);
    const { apiquery, sdk } = toModuleImports(context.identity);
    const result = this.renderResult(source, context);
    return {
      lines: [
        `// ${name} runs ${context.identity.binaryName} ${typedCommand}.`,
        `func ${name}(ctx context.Context, cmd *cli.Command) error {`,
        ...this.renderOptionLines(source, context),
        ...result.lines,
        '}',
      ],
      imports: [
        standardImports.context,
        libraryImports.cli,
        apiquery,
        sdk,
        ...(findRawBody(leaf.method) === null ? [] : [standardImports.http]),
        ...result.imports,
      ],
    };
  }

  /** Takes the argument, reads the flags and builds the client. */
  private renderOptionLines(
    { flags, leaf }: ICliCommandSource,
    { model }: ICliWriteContext,
  ): string[] {
    const { arrayFormat, nestedFormat } = model.querySettings;
    const pathFlagNames = flags
      .filter(({ location }) => location === CliFlagLocation.path)
      .map(({ name }) => toGoStringLiteral(name));
    const formats = `apiquery.${nestedQueryFormats[nestedFormat]}, apiquery.${arrayQueryFormats[arrayFormat]}`;
    return [
      `\tif err := takeArguments(${['cmd', ...pathFlagNames].join(', ')}); err != nil {`,
      '\t\treturn err',
      '\t}',
      `\toptions, err := flagOptions(cmd, ${formats}, ${bodyKindConstants[leaf.bodyKind]}, false)`,
      ...returnErrorLines,
      `\tclient := ${sdkImportName}.New${resolveGoClientName(model.goTarget)}(getDefaultRequestOptions(cmd)...)`,
    ];
  }

  /** Calls the method and shows its result, by the command's kind. */
  private renderResult(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    const { handlerKind, method } = source.leaf;
    switch (handlerKind) {
      case CliHandlerKind.plain:
        return method.responseKind === ResponseKind.none
          ? { lines: [`\treturn ${this.toCall(source, context)}`], imports: [] }
          : this.renderResponse(source, context, this.toDisplay(method, context.model));
      case CliHandlerKind.paginated:
        return this.renderPages(source, context);
      case CliHandlerKind.binaryResponse:
        return this.renderFile(source, context);
      case CliHandlerKind.streaming:
        return this.renderEvents(source, context);
    }
  }

  /**
   * Shows the response as the API sent it, unknown fields included, rather than as the SDK's type holds it.
   *
   * @param source - the command.
   * @param context - what the CLI is written from.
   * @param display - the Go expression of how to print it.
   */
  private renderResponse(
    source: ICliCommandSource,
    context: ICliWriteContext,
    display: string,
  ): ICliGoDeclaration {
    return {
      lines: [
        '\tvar body []byte',
        '\toptions = append(options, option.WithResponseBodyInto(&body))',
        `\tif _, err := ${this.toCall(source, context)}; err != nil {`,
        '\t\treturn err',
        '\t}',
        `\treturn ShowJSON(gjson.ParseBytes(body), ${display})`,
      ],
      imports: [toModuleImports(context.identity).option, libraryImports.gjson],
    };
  }

  /** Shows every item of every page, or under `--format raw` the first page as the API sent it. */
  private renderPages(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    const rawJson = rawJsonAccessors[context.namingContext.surface];
    const { lines, imports } = this.renderResponse(source, context, 'display');
    return {
      lines: [
        `\tdisplay := ${this.toDisplay(source.leaf.method, context.model)}`,
        '\tif display.Format == "raw" {',
        ...lines.map((line) => `\t${line}`),
        '\t}',
        `\tpager := ${this.toCall(source, context, goAutoPagingSuffix)}`,
        ...this.renderSequence('items', 'pager', [
          `\t\t\tif !yield(gjson.Parse(pager.Current()${rawJson}), nil) {`,
        ]),
        `\treturn ShowJSONIterator(items, cmd.Int64("${maxItemsFlagName}"), display)`,
      ],
      imports,
    };
  }

  /**
   * How the command prints: its global flags, over the method's `cli.format` and `cli.filter`. A `GET` that
   * answers with JSON takes `default_json_get_format` before the target's `default_format`, which is the
   * flag's own value (design §3.5; the form is UNCONFIRMED, U-2).
   */
  private toDisplay({ cli, httpMethod, responseKind }: IMethodModel, model: ISdkModel): string {
    const isJsonGet = httpMethod === HttpMethod.get && responseKind === ResponseKind.json;
    const jsonGetFormat = isJsonGet ? model.cliTarget?.defaultJsonGetFormat : undefined;
    const format = cli.format ?? jsonGetFormat ?? '';
    return `newDisplayOptions(cmd, ${toGoStringLiteral(format)}, ${toGoStringLiteral(cli.filter ?? '')})`;
  }

  /**
   * Shows each event as it arrives, through `<Method>Streaming`. No pinned CLI has a streaming method, so
   * the form is UNCONFIRMED (U-3); a method a body field makes stream always does (ruling R46).
   */
  private renderEvents(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    const { method } = source.leaf;
    const { eventType } = method.streaming ?? method.unconfiguredEventStream ?? {};
    const isTextEvent = eventType?.kind === TypeReferenceKind.primitive;
    const rawJson = rawJsonAccessors[context.namingContext.surface];
    const yieldLines = isTextEvent
      ? [
          '\t\t\tevent, err := json.Marshal(stream.Current())',
          '\t\t\tif !yield(gjson.ParseBytes(event), err) {',
        ]
      : [`\t\t\tif !yield(gjson.Parse(stream.Current()${rawJson}), nil) {`];
    return {
      lines: [
        `\tstream := ${this.toCall(source, context, goStreamingMethodSuffix)}`,
        '\tdefer stream.Close()',
        ...this.renderSequence('events', 'stream', yieldLines),
        `\treturn ShowJSONStream(events, ${this.toDisplay(method, context.model)})`,
      ],
      imports: [libraryImports.gjson, ...(isTextEvent ? [standardImports.json] : [])],
    };
  }

  /**
   * Writes the Go sequence that reads an SDK pager or stream: each value, then the error that ended it.
   *
   * @param name - the variable that holds the sequence.
   * @param reader - the variable of the pager or stream.
   * @param yieldLines - the lines that yield the current value, ending in the `if` that stops.
   */
  private renderSequence(name: string, reader: string, yieldLines: readonly string[]): string[] {
    return [
      `\t${name} := func(yield func(gjson.Result, error) bool) {`,
      `\t\tfor ${reader}.Next() {`,
      ...yieldLines,
      '\t\t\t\treturn',
      '\t\t\t}',
      '\t\t}',
      `\t\tif err := ${reader}.Err(); err != nil {`,
      '\t\t\tyield(gjson.Result{}, err)',
      '\t\t}',
      '\t}',
    ];
  }

  /** Writes a file response where `--output` says. */
  private renderFile(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    return {
      lines: [
        `\tresponse, err := ${this.toCall(source, context)}`,
        ...returnErrorLines,
        '\tdefer response.Body.Close()',
        `\treturn writeBinaryResponse(response, os.Stdout, cmd.String("${outputFlagNames.long}"))`,
      ],
      imports: [standardImports.os],
    };
  }

  /**
   * Writes the call of the SDK method: `client.Accounts.Get(ctx, <path arguments>, <params>, options...)`.
   *
   * @param source - the command.
   * @param context - what the CLI is written from.
   * @param methodSuffix - what the method's name ends in: `AutoPaging`, `Streaming`, or nothing.
   * @returns the expression.
   */
  private toCall(
    source: ICliCommandSource,
    { namingContext }: ICliWriteContext,
    methodSuffix = '',
  ): string {
    const { method, serviceChain } = source.leaf;
    const methodName = `${this.goNamingService.toMethodName(method.name, namingContext)}${methodSuffix}`;
    const hasParams = toSurfaceParamsArgumentName(method, namingContext.surface) !== null;
    const callArguments = [
      'ctx',
      ...listPathArguments(method).map(({ wireName }) => this.toPathValue(source, wireName)),
      // `flagOptions` sends the file, which replaces this body.
      ...(findRawBody(method) === null ? [] : ['http.NoBody']),
      ...(hasParams ? [this.toParams(source, namingContext)] : []),
      'options...',
    ];
    return `${['client', ...serviceChain, methodName].join('.')}(${callArguments.join(', ')})`;
  }

  /** The method's params: empty, but for the path parameters v2 takes there. */
  private toParams(source: ICliCommandSource, namingContext: IGoNamingContext): string {
    const { leaf, resourcePath } = source;
    const { method } = leaf;
    const typeName = this.goNamingService.toParamsTypeName(
      resourcePath,
      method.name,
      namingContext,
    );
    const fields = listPathFields(method).map(
      ({ name, wireName }) =>
        `${this.goNamingService.toExportedName(name, namingContext)}: ${this.toPathValue(source, wireName)}`,
    );
    return `${sdkImportName}.${typeName}{${fields.join(', ')}}`;
  }

  /** The value of a path parameter's flag, which `flagOptions` has checked is set. */
  private toPathValue({ flags, typedCommand }: ICliCommandSource, wireName: string): string {
    const flag = flags.find(
      (candidate) => candidate.location === CliFlagLocation.path && candidate.wireName === wireName,
    );
    if (flag === undefined) {
      throw new UnwritableSdkModelException(
        cliTarget,
        `the command ${typedCommand}`,
        `the path parameter ${wireName} has no flag`,
      );
    }
    return `cmd.Value(${toGoStringLiteral(flag.name)}).(${flag.goType})`;
  }
}
