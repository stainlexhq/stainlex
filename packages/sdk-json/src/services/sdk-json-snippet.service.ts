import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';
import {
  type ICodeSnippetSet,
  type ILocatedResourceMethod,
  type ISdkJsonDeclaration,
  type ISdkJsonDeclarationWriter,
  type ISdkJsonSnippetResponse,
  type ISdkJsonSnippetResponseSet,
  type ISdkJsonSnippetSet,
  sdkJsonCurlSnippetKey,
  sdkJsonCustomSnippetPrefix,
  sdkJsonHttpLanguage,
  sdkJsonPowerShellSnippetKey,
  listSdkJsonExampleNames,
  toSdkJsonSnippetKey,
} from '@stainlex/writer-kit';

import { createTargetMethodFinder } from '../constants/target-method.constant.js';
import type { ISdkJsonResourceTree } from '../interfaces/i-sdk-json-resource-tree.js';
import type { SdkJsonHttpSnippetRenderer } from '../interfaces/sdk-json-http-snippet-renderer.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';

/** A success status: `2XX` or a three-digit code from 200 to 299. */
const successStatusPattern = /^2(?:\d\d|XX)$/i;

/** The status a response is shown with when the method lists no numbered success status. */
const defaultSuccessStatus = 200;

/** The media type a response is shown with when the method declares none. */
const defaultResponseMediaType = 'application/json';

/**
 * Builds SDKJSON's `snippets` and `decls`, each keyed by the paths of the resource tree's methods
 * and models (F36, F45, D172, D173; appendix 2 §B).
 *
 * @remarks
 * - **Snippets.** `snippets['<language>.default'][path]` from each source's `CodeSnippetService`, in
 *   source order, then `snippets['http.curl'][path]` and
 *   `snippets['http.powershell'][path]` from `HttpSnippetService` (E-17). A method a
 *   language writes no default for (not written by the target, or a required value it cannot
 *   derive) has no entry in that language, read from the model the target writes (R80); the target's own `Test/ValueOmitted` says why.
 * - **Responses.** `snippetResponses.http[path]` for a method with an `x-stainless-examples`
 *   response: `default` is empty, as the SDK model carries no spec response example, and each such
 *   example adds `custom:<name>`, named as its snippets are (E-19, D174, U-5).
 * - **Declarations.** `decls[language]` from the profile's optional `declarationWriter`, for the
 *   model the target writes; `{}` when it has none or cannot write the model (E-18, M20 task 1570).
 *   `decls.http`, last, from the SDK model (`HttpDeclarationWriter`, M20 task 1572).
 */
export class SdkJsonSnippetService {
  /**
   * @param httpSnippetService - writes the target-neutral curl and PowerShell snippets.
   * @param httpDeclarationWriter - writes the declarations of the HTTP API.
   */
  constructor(
    private readonly httpSnippetService: SdkJsonHttpSnippetRenderer,
    private readonly httpDeclarationWriter: ISdkJsonDeclarationWriter,
  ) {}

  /**
   * Builds the snippets.
   *
   * @param model - the SDK model.
   * @param tree - the resource tree, whose methods are keyed.
   * @param sources - the configured targets' snippet sources, in config order.
   * @param httpSnippetRenderer - writes the curl and PowerShell snippets; this service's own by default.
   * @returns the snippets keyed by snippet key, then by path, in tree order.
   */
  buildSnippets(
    model: ISdkModel,
    tree: ISdkJsonResourceTree,
    sources: readonly ISdkJsonSnippetSource[],
    httpSnippetRenderer: SdkJsonHttpSnippetRenderer = this.httpSnippetService,
  ): Record<string, Record<string, ISdkJsonSnippetSet>> {
    const snippets: Record<string, Record<string, ISdkJsonSnippetSet>> = {};
    for (const { language, codeSnippetService, targetModel = model } of sources) {
      const toTargetMethod = createTargetMethodFinder(targetModel);
      const byPath: Record<string, ISdkJsonSnippetSet> = {};
      for (const { located, stainlessPath } of tree.methods) {
        const targetMethod = toTargetMethod(located);
        const set =
          targetMethod === null
            ? null
            : this.toSnippetSet(codeSnippetService.renderMethodSnippets(targetModel, targetMethod));
        if (set !== null) {
          byPath[stainlessPath] = set;
        }
      }
      snippets[toSdkJsonSnippetKey(language)] = byPath;
    }
    snippets[sdkJsonCurlSnippetKey] = this.toHttpSnippets(tree, (located) =>
      httpSnippetRenderer.renderCurl(model, located),
    );
    snippets[sdkJsonPowerShellSnippetKey] = this.toHttpSnippets(tree, (located) =>
      httpSnippetRenderer.renderPowerShell(model, located),
    );
    return snippets;
  }

  /**
   * Keys each method's HTTP snippet by path, in tree order; a method with none has no entry, nor has one whose request
   * the SDK model cannot describe, as its snippet would leave that part out.
   */
  private toHttpSnippets(
    tree: ISdkJsonResourceTree,
    render: (located: ILocatedResourceMethod) => string | null,
  ): Record<string, ISdkJsonSnippetSet> {
    return Object.fromEntries(
      tree.methods.flatMap(({ located, stainlessPath }) => {
        const content = located.method.unmodelledShapes.length === 0 ? render(located) : null;
        return content === null ? [] : [[stainlessPath, { default: { content } }]];
      }),
    );
  }

  /**
   * Builds the HTTP snippet responses.
   *
   * @param tree - the resource tree, whose methods are keyed.
   * @returns the responses keyed by path, in tree order; a method whose examples show no response
   *   has none.
   */
  buildSnippetResponses(tree: ISdkJsonResourceTree): Record<string, ISdkJsonSnippetResponseSet> {
    const responses: Record<string, ISdkJsonSnippetResponseSet> = {};
    for (const { located, stainlessPath } of tree.methods) {
      const { method } = located;
      const names = listSdkJsonExampleNames(method.examples);
      const customResponses = Object.fromEntries(
        method.examples.flatMap(({ response }, index) =>
          response === null
            ? []
            : [
                [
                  `${sdkJsonCustomSnippetPrefix}${names[index] ?? ''}`,
                  [this.toSnippetResponse(method, JSON.stringify(response, null, 2))],
                ],
              ],
        ),
      );
      if (Object.keys(customResponses).length > 0) {
        responses[stainlessPath] = { default: [], ...customResponses };
      }
    }
    return responses;
  }

  /**
   * Builds the declarations.
   *
   * @param model - the SDK model.
   * @param tree - the resource tree, whose methods and models are keyed.
   * @param sources - the configured targets' snippet sources, in config order.
   * @returns the declarations keyed by language, `http` last, then by path, in the writer's order.
   */
  buildDeclarations(
    model: ISdkModel,
    tree: ISdkJsonResourceTree,
    sources: readonly ISdkJsonSnippetSource[],
  ): Record<string, Record<string, ISdkJsonDeclaration>> {
    const { methods, models } = tree;
    const toMap = (
      declarations: readonly ISdkJsonDeclaration[],
    ): Record<string, ISdkJsonDeclaration> =>
      Object.fromEntries(
        declarations.map((declaration) => [declaration.stainlessPath, declaration]),
      );
    const decls: Record<string, Record<string, ISdkJsonDeclaration>> = {};
    for (const { language, languageProfile, targetModel } of sources) {
      const written = languageProfile.declarationWriter?.writeDeclarations({
        model: targetModel ?? model,
        methods,
        models,
      });
      decls[language] = toMap(written ?? []);
    }
    decls[sdkJsonHttpLanguage] = toMap(
      this.httpDeclarationWriter.writeDeclarations({ model, methods, models }),
    );
    return decls;
  }

  /**
   * Shows a response body with the method's first numbered success status and its response media
   * type (UNCONFIRMED: Stainless's choice of both).
   */
  private toSnippetResponse(method: IMethodModel, content: string): ISdkJsonSnippetResponse {
    const status = method.responseStatuses.find((code) => successStatusPattern.test(code));
    const parsed = status === undefined ? Number.NaN : Number(status);
    return {
      status: Number.isInteger(parsed) ? parsed : defaultSuccessStatus,
      content,
      contentType: method.responseMediaType ?? defaultResponseMediaType,
    };
  }

  /**
   * Turns a rendered set into SDKJSON's: `default`, then one `custom:<name>` per named snippet.
   *
   * @returns the set, or `null` when there is no default to show.
   */
  private toSnippetSet(set: ICodeSnippetSet | null): ISdkJsonSnippetSet | null {
    const defaultSnippet = set?.defaultSnippet ?? null;
    if (defaultSnippet === null) {
      return null;
    }
    const customSnippets = Object.fromEntries(
      (set?.customSnippets ?? []).map(({ name, content }) => [
        `${sdkJsonCustomSnippetPrefix}${name}`,
        { content },
      ]),
    );
    return { default: { content: defaultSnippet }, ...customSnippets };
  }
}
