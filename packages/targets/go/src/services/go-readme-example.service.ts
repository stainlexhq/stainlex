import { hasPaginatedMethod, type IMethodModel } from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ISnippetParts, type ITargetWarning } from '@stainlex/writer-kit';

import { goAutoPagingSuffix } from '../constants/go-pagination.constant.js';
import {
  goExampleItemName,
  goExampleResultName,
  goReadmeBlockSlots,
  goReadmeExampleSections,
  goSnippetExampleName,
  todoContext,
} from '../constants/go-readme-example.constant.js';
import { isStreamOnly } from '../constants/go-streaming.constant.js';
import { listWrittenResources } from '../constants/go-written-scope.constant.js';
import { GoReadmeBlock, type GoReadmeOptionBlock } from '../enums/go-readme-block.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoExampleTestTarget } from '../interfaces/i-go-example-test-target.js';
import type { IGoReadmeCallSource } from '../interfaces/i-go-readme-call-source.js';
import type { IGoReadmeExampleParts } from '../interfaces/i-go-readme-example-parts.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** The catalogued Note for a README code block left out (stainlex-only, F34). */
const readmeBlockOmittedCode = 'Unsupported/ReadmeBlockOmitted';

/** What an example does with an error it does not handle (L README.md:60-62@0.116.0). */
const panicLines: readonly string[] = ['\tif err != nil {', '\t\tpanic(err.Error())', '\t}'];

/**
 * Writes the README's code blocks that call an SDK method (F34, F23), each from the
 * `readme.example_requests` slot it reads, so no call is invented: a block whose slot is not set,
 * names a method the README cannot call, or gives a path argument or required value the writer
 * cannot write is left out (`Unsupported/ReadmeBlockOmitted`).
 *
 * @remarks
 * The shapes are the pinned READMEs': L (lithic-go 0.116.0) and K (knock-go 1.5.0) on v1, H
 * (hypeman-go 0.21.0) on v2, each block cited at `GoReadmeBlock`. They are the same on both surfaces
 * but for the calls, which `GoTestCallService` writes as the surface takes them, as it does for the
 * generated tests. What no pin states is UNCONFIRMED: which slot each section reads, the variable an
 * example assigns to (`assign_to`, else `response` as the usage test, and `result` in the raw
 * response block, where `response` is the `*http.Response`), the item of the pagination loops
 * (`assign_to`, else `item`), and the environment line of the client (L README.md:57-58), which is
 * left out.
 */
export class GoReadmeExampleService {
  /**
   * @param parts - the call, naming, layout and page services.
   */
  constructor(private readonly parts: IGoReadmeExampleParts) {}

  /**
   * Writes one block.
   *
   * @param block - the block.
   * @param context - the SDK.
   * @returns the block's lines, without the code fence, or `null` when it cannot be written.
   */
  renderBlock(block: GoReadmeBlock, context: IGoSdkContext): string[] | null {
    const source = this.findCallSource(block, context);
    if (source === null) {
      return null;
    }
    const writers: Readonly<Record<GoReadmeBlock, () => string[] | null>> = {
      [GoReadmeBlock.usage]: () => this.renderUsage(source, context),
      [GoReadmeBlock.requestOptions]: () =>
        this.renderOptionBlock(GoReadmeBlock.requestOptions, source, context),
      [GoReadmeBlock.autoPaging]: () => this.renderAutoPaging(source, context),
      [GoReadmeBlock.pageByPage]: () => this.renderPageByPage(source, context),
      [GoReadmeBlock.errors]: () => this.renderErrors(source, context),
      [GoReadmeBlock.timeouts]: () =>
        this.renderOptionBlock(GoReadmeBlock.timeouts, source, context),
      [GoReadmeBlock.retries]: () => this.renderOptionBlock(GoReadmeBlock.retries, source, context),
      [GoReadmeBlock.rawResponse]: () =>
        this.renderOptionBlock(GoReadmeBlock.rawResponse, source, context),
    };
    return writers[block]();
  }

  /**
   * Lists the README sections left without a code example.
   *
   * @param context - the SDK.
   * @returns one `Unsupported/ReadmeBlockOmitted` Note naming the sections, or none when every
   *   block is written. Pagination is named only for an SDK with a paginated method, as its section
   *   is the pinned text alone for one without.
   */
  listFindings(context: IGoSdkContext): ITargetWarning[] {
    const { client, resources } = context.model;
    const hasPaging = hasPaginatedMethod(client.methods, resources);
    const headings = goReadmeExampleSections
      .filter(({ heading }) => hasPaging || heading !== 'Pagination')
      .filter(({ anchors }) =>
        anchors.some(({ block }) => this.renderBlock(block, context) === null),
      )
      .map(({ heading }) => heading);
    return headings.length === 0
      ? []
      : [
          {
            code: readmeBlockOmittedCode,
            severity: DiagnosticSeverity.note,
            specPointer: null,
            configKeyPath: 'readme.example_requests',
            description: `README sections ${headings.join(', ')}: the code example is left out, because the readme.example_requests slot it reads is not set, names a method the README cannot call, or gives a value the writer cannot write`,
          },
        ];
  }

  /**
   * Finds the example a block calls and writes its call.
   *
   * @returns the call, or `null` when no slot the block reads is set, the slot's method cannot be
   *   called, a path argument or required value cannot be written, or a pagination block's method is
   *   not paginated.
   */
  private findCallSource(block: GoReadmeBlock, context: IGoSdkContext): IGoReadmeCallSource | null {
    const { goExampleTestService, goTestCallService } = this.parts;
    const slot = goReadmeBlockSlots[block].find((candidate) =>
      context.model.readmeExamples.some(({ name }) => name === candidate),
    );
    const target = slot === undefined ? null : goExampleTestService.findTarget(slot, context);
    if (target === null) {
      return null;
    }
    const call = goTestCallService.buildCall(
      target.resource,
      target.method,
      context,
      goExampleTestService.toExampleSource(target.example),
    );
    const isPagingBlock = block === GoReadmeBlock.autoPaging || block === GoReadmeBlock.pageByPage;
    const isWritable = call.unfilledArguments.length === 0 && call.blocking.length === 0;
    return isWritable && (!isPagingBlock || target.method.pagination !== null)
      ? { target, call }
      : null;
  }

  /** The program under Usage (L README.md:47-72@0.116.0, H README.md:46-67@8dd4897). */
  private renderUsage(source: IGoReadmeCallSource, context: IGoSdkContext): string[] {
    const { call, target } = source;
    const resultName = this.toResultName(target, context);
    const logged = this.parts.goExampleTestService.toResultExpression(
      resultName,
      target.example.responseProperty,
      context,
    );
    return this.renderProgram(source, context, call.hasResult, [
      ...this.parts.goTestCallService.renderCallLines(
        call,
        call.hasResult ? `${resultName}, err := ` : 'err := ',
        todoContext,
        '\t',
      ),
      ...panicLines,
      ...(call.hasResult ? [`\tfmt.Printf("%+v\\n", ${logged})`] : []),
    ]);
  }

  /**
   * A whole program around a call: the package, the imports, then `main` constructing the client
   * before the given lines (L README.md:47-72@0.116.0).
   *
   * @param source - the call, whose imports the program takes.
   * @param context - the SDK.
   * @param isPrinting - whether the lines print, so `fmt` is imported.
   * @param bodyLines - the lines after the client's construction, indented as `main`'s.
   */
  private renderProgram(
    source: IGoReadmeCallSource,
    context: IGoSdkContext,
    isPrinting: boolean,
    bodyLines: readonly string[],
  ): string[] {
    const imports = [
      ...new Set(['context', ...(isPrinting ? ['fmt'] : []), ...source.call.imports]),
    ];
    return [
      'package main',
      '',
      'import (',
      ...imports.sort().map((name) => `\t"${name}"`),
      '',
      `\t"${context.modulePath}"`,
      `\t"${context.modulePath}/option"`,
      ')',
      '',
      'func main() {',
      ...this.renderClientConstruction(context),
      ...bodyLines,
      '}',
      '',
    ];
  }

  /**
   * Writes a method's snippet (F36, E-10): the Usage program around its call, or around the
   * `.ListAutoPaging()` loop when it returns a page, from the values `CodeSnippetService` resolved.
   *
   * @param parts - the method and its values.
   * @param context - the SDK.
   * @returns the snippet without its trailing line end, or `null` when the method is the client's own
   *   or only streams, or a path argument or required value cannot be written.
   */
  renderSnippet(parts: ISnippetParts, context: IGoSdkContext): string | null {
    const { located, valueSource } = parts;
    const resource = listWrittenResources(context.model.resources).find(
      ({ resourcePath }) => resourcePath.join('.') === located.resourcePath.join('.'),
    );
    if (resource === undefined || isStreamOnly(located.method)) {
      return null;
    }
    const call = this.parts.goTestCallService.buildCall(
      resource,
      located.method,
      context,
      valueSource,
    );
    if (call.unfilledArguments.length > 0 || call.blocking.length > 0) {
      return null;
    }
    const source = { target: this.toSnippetTarget(parts, resource), call };
    const lines = parts.isPaginated
      ? this.renderProgram(
          source,
          context,
          true,
          this.renderAutoPaging(source, context).map((line) => `\t${line}`),
        )
      : this.renderUsage(source, context);
    return lines.slice(0, -1).join('\n');
  }

  /**
   * The target a snippet calls, with an example of no slot that only carries the method's
   * `docs.response_property`, which the result's print reads.
   */
  private toSnippetTarget(
    parts: ISnippetParts,
    resource: IGoWrittenResource,
  ): IGoExampleTestTarget {
    const { method, resourcePath } = parts.located;
    const property = method.docsResponseProperty;
    return {
      resource,
      method,
      example: {
        name: goSnippetExampleName,
        resourcePath,
        methodName: method.name,
        params: {},
        responseProperty: typeof property === 'string' ? property : null,
        assignTo: null,
        fileParam: null,
        filePath: null,
        exampleProperties: null,
      },
    };
  }

  /**
   * The client's construction with the credential options a test client sets, each commented with
   * the environment variable it defaults to (H README.md:56-58@8dd4897).
   */
  private renderClientConstruction(context: IGoSdkContext): string[] {
    const { goNamingService, goSourceService, goTestCallService } = this.parts;
    const rows = context.model.client.options
      .filter(({ isSetInTestClient }) => isSetInTestClient)
      .map((option) => [
        `option.${goNamingService.toOptionFunctionName(option, context.namingContext)}("My ${goNamingService.toTitleWords(option.name, context.namingContext)}"),`,
        ...(option.environmentVariable === null
          ? []
          : [`// defaults to os.LookupEnv("${option.environmentVariable}")`]),
      ]);
    const head = `\tclient := ${goTestCallService.toClientConstructor(context)}(`;
    return rows.length === 0
      ? [`${head})`]
      : [head, ...goSourceService.alignColumns(rows, '\t\t'), '\t)'];
  }

  /** The `.ListAutoPaging()` loop (K README.md:174-184@4b86a0d). */
  private renderAutoPaging(source: IGoReadmeCallSource, context: IGoSdkContext): string[] {
    const { call, target } = source;
    const item = this.toItemName(target, context);
    return [
      ...this.parts.goTestCallService.renderCallLines(
        { ...call, callee: `${call.callee}${goAutoPagingSuffix}` },
        'iter := ',
        todoContext,
        '',
      ),
      '// Automatically fetches more pages as needed.',
      'for iter.Next() {',
      `\t${item} := iter.Current()`,
      `\tfmt.Printf("%+v\\n", ${item})`,
      '}',
      'if err := iter.Err(); err != nil {',
      '\tpanic(err.Error())',
      '}',
    ];
  }

  /**
   * The single-page loop (K README.md:189-200@4b86a0d).
   *
   * @returns the lines, or `null` when the method's page scheme is not one the writer resolves.
   */
  private renderPageByPage(source: IGoReadmeCallSource, context: IGoSdkContext): string[] | null {
    const { call, target } = source;
    const itemsField = this.findItemsFieldName(target.method, context);
    if (itemsField === null) {
      return null;
    }
    const item = this.toItemName(target, context);
    return [
      ...this.parts.goTestCallService.renderCallLines(call, 'page, err := ', todoContext, ''),
      'for page != nil {',
      `\tfor _, ${item} := range page.${itemsField} {`,
      `\t\tfmt.Printf("%+v\\n", ${item})`,
      '\t}',
      '\tpage, err = page.GetNextPage()',
      '}',
      'if err != nil {',
      '\tpanic(err.Error())',
      '}',
    ];
  }

  /** The Go field of a paged method's items, on the surface written; `null` when its scheme is not resolved. */
  private findItemsFieldName(method: IMethodModel, context: IGoSdkContext): string | null {
    const scheme = context.model.paginationSchemes.find(
      ({ name }) => name === method.pagination?.schemeName,
    );
    if (scheme === undefined) {
      return null;
    }
    return context.namingContext.surface === GoSurface.v1
      ? (this.parts.v1PaginationSchemeService.resolveScheme(scheme, context)?.itemsFieldName ??
          null)
      : (this.parts.paginationSchemeService.resolveScheme(scheme, context).page?.itemsFieldName ??
          null);
  }

  /** The `errors.As` handler (K README.md:211-221@4b86a0d). */
  private renderErrors(source: IGoReadmeCallSource, context: IGoSdkContext): string[] {
    const { call, target } = source;
    return [
      ...this.parts.goTestCallService.renderCallLines(
        call,
        call.hasResult ? '_, err := ' : 'err := ',
        todoContext,
        '',
      ),
      'if err != nil {',
      `\tvar apierr *${context.packageName}.Error`,
      '\tif errors.As(err, &apierr) {',
      '\t\tprintln(string(apierr.DumpRequest(true)))  // Prints the serialized HTTP request',
      '\t\tprintln(string(apierr.DumpResponse(true))) // Prints the serialized HTTP response',
      '\t}',
      `\tpanic(err.Error()) // ${target.method.httpMethod.toUpperCase()} "${target.method.path}": 400 Bad Request { ... }`,
      '}',
    ];
  }

  /** A block whose call ends in request options (`GoReadmeOptionBlockService`). */
  private renderOptionBlock(
    block: GoReadmeOptionBlock,
    source: IGoReadmeCallSource,
    context: IGoSdkContext,
  ): string[] {
    const resultName =
      source.target.example.assignTo === null
        ? 'result'
        : this.toResultName(source.target, context);
    return this.parts.goReadmeOptionBlockService.renderBlock(block, source, resultName, context);
  }

  /** The variable an example assigns its result to: `assign_to`, else `response` (K, H). */
  private toResultName(target: IGoExampleTestTarget, context: IGoSdkContext): string {
    return this.parts.goNamingService.toLocalName(
      target.example.assignTo ?? goExampleResultName,
      context.namingContext,
    );
  }

  /** The variable a pagination example calls each item: `assign_to`, else `item`. */
  private toItemName(target: IGoExampleTestTarget, context: IGoSdkContext): string {
    return this.parts.goNamingService.toLocalName(
      target.example.assignTo ?? goExampleItemName,
      context.namingContext,
    );
  }
}
