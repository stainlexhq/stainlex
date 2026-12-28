import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  type JsonValue,
  languageNames,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { SpecPointerService } from '@stainlex/openapi';

import type { ICodeSnippetModel } from '../interfaces/i-code-snippet-model.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodExampleModel } from '../interfaces/i-method-example-model.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import type { SecuritySchemeSourceService } from './security-scheme-source.service.js';

/**
 * Reads the extensions an operation hands to the SDK model for a later feature to act on (F8, D31):
 * snippets, examples, request and success response media types, and effective security. SDKJSON
 * acts on the snippets and examples (M8 task 721, D174): a snippet replaces the generated default,
 * and each example adds a `custom:<name>` snippet and response.
 *
 * @remarks
 * - `x-stainless-snippets` maps a language to code. A key that is not a language, or a value that is
 *   not a string, is `OAS/ExtensionShapeInvalid` (Warning) and that entry is skipped; so its keys
 *   are never integer-like, and the mapping keeps the order the spec writes them (P3). Which keys
 *   Stainless accepted is UNCONFIRMED (D38): stainlex accepts the config's language names.
 * - `x-stainless-examples` is one example or a list of them, each `{title?, request?, response?}`,
 *   `request` mapping a language to code as a snippet does. An example that is not a mapping, or a
 *   misshapen part, is `OAS/ExtensionShapeInvalid` and that part is skipped.
 * - Each request body and success response media type is carried as `EndpointShapeService` lists
 *   it, with the targets its `x-stainless-only` leaves out.
 * - `x-stainless-naming` is read on schemas only, by `SchemaExtensionService` (erratum 33-R1).
 */
export class CarriedExtensionService {
  /**
   * @param specPointerService - writes the extensions' pointers.
   * @param schemaDiagnosticService - raises the findings located in the spec, once per pointer.
   * @param securitySchemeSourceService - resolves an operation's effective security.
   */
  constructor(
    private readonly specPointerService: SpecPointerService,
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
    private readonly securitySchemeSourceService: SecuritySchemeSourceService,
  ) {}

  /**
   * Reads the carried extensions of an endpoint's operation.
   *
   * @param endpoint - the endpoint a method is bound to.
   * @param context - the config, the spec and the collector.
   * @returns the method's snippets, examples, request and success response media types, declared
   *   response statuses, and effective security alternatives.
   */
  readOperationExtensions(
    endpoint: IEndpoint,
    context: IModelDeclarationContext,
  ): Pick<
    IMethodModel,
    | 'snippets'
    | 'examples'
    | 'requestMediaTypes'
    | 'responseMediaTypes'
    | 'responseStatuses'
    | 'securityAlternatives'
  > {
    const { operation } = endpoint;
    const pointerOf = (name: string): string =>
      this.specPointerService.format(['paths', endpoint.path, endpoint.httpMethod, name]);
    return {
      snippets: this.readSnippets(
        operation['x-stainless-snippets'],
        pointerOf('x-stainless-snippets'),
        context,
      ),
      examples: this.readExamples(
        operation['x-stainless-examples'],
        pointerOf('x-stainless-examples'),
        context,
      ),
      requestMediaTypes: endpoint.requestBody?.mediaTypes ?? [],
      responseMediaTypes: endpoint.successResponse?.mediaTypes ?? [],
      responseStatuses: Object.keys(operation.responses ?? {}),
      securityAlternatives: this.securitySchemeSourceService.resolveEffectiveSecurity(
        operation.security,
        ['paths', endpoint.path, endpoint.httpMethod, 'security'],
        context,
      ),
    };
  }

  /** Reads a mapping of language to code: `x-stainless-snippets`, or an example's `request`. */
  private readSnippets(
    value: JsonValue | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): ICodeSnippetModel[] {
    if (value === undefined || !isJsonObject(value)) {
      return [];
    }
    return Object.entries(value).flatMap(([target, code]) => {
      if (!languageNames.includes(target) || typeof code !== 'string') {
        this.reportShape(`${jsonPointer}/${target}`, 'code written for a known language', context);
        return [];
      }
      return [{ target, code }];
    });
  }

  /** Reads `x-stainless-examples`: one example, or a list of them. */
  private readExamples(
    value: JsonValue | undefined,
    jsonPointer: string,
    context: ISpecContext,
  ): IMethodExampleModel[] {
    if (value === undefined || value === null || typeof value !== 'object') {
      return [];
    }
    const entries: ReadonlyArray<[JsonValue, string]> = isJsonArray(value)
      ? value.map((example, index) => [example, `${jsonPointer}/${String(index)}`])
      : [[value, jsonPointer]];
    return entries.flatMap(([example, examplePointer]) => {
      if (!isJsonObject(example)) {
        this.reportShape(examplePointer, 'a mapping of title, request and response', context);
        return [];
      }
      return [this.toExample(example, examplePointer, context)];
    });
  }

  /** Reads one example mapping. */
  private toExample(
    example: IJsonObject,
    jsonPointer: string,
    context: ISpecContext,
  ): IMethodExampleModel {
    const { title, request, response } = example;
    if (title !== undefined && typeof title !== 'string') {
      this.reportShape(`${jsonPointer}/title`, 'a string', context);
    }
    if (request !== undefined && !isJsonObject(request)) {
      this.reportShape(`${jsonPointer}/request`, 'a mapping of language to code', context);
    }
    return {
      title: typeof title === 'string' ? title : null,
      requests: this.readSnippets(request, `${jsonPointer}/request`, context),
      response: response ?? null,
    };
  }

  /** Reports a misshapen part of a carried extension, which is skipped. */
  private reportShape(jsonPointer: string, expected: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'OAS/ExtensionShapeInvalid',
      severity: DiagnosticSeverity.warning,
      message: `This extension value must be ${expected}, so it is ignored.`,
      jsonPointer,
      fix: null,
    });
  }
}
