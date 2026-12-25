import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type HttpSnippetService,
  type ICodeSnippetSet,
  type ISdkJsonDeclaration,
  type ISdkJsonSnippetSet,
  sdkJsonCurlSnippetKey,
  sdkJsonCustomSnippetPrefix,
  toSdkJsonSnippetKey,
} from '@stainlex/writer-kit';

import type { ISdkJsonResourceTree } from '../interfaces/i-sdk-json-resource-tree.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';

/**
 * Builds SDKJSON's `snippets` and `decls`, each keyed by the paths of the resource tree's methods
 * and models (F36, F45, D172, D173; appendix 2 §B).
 *
 * @remarks
 * - **Snippets.** `snippets['<language>.default'][path]` from each source's `CodeSnippetService`, in
 *   source order, then `snippets['http.curl'][path]` from `HttpSnippetService` (E-17). A method a
 *   language writes no default for (not written by the target, or a required value it cannot
 *   derive) has no entry in that language; the target's own `Test/ValueOmitted` says why.
 * - **Declarations.** `decls[language]` from the profile's optional `declarationWriter`, one per
 *   method and model; `{}` when it has none (E-18). M8 ships none (M20 task 1570).
 */
export class SdkJsonSnippetService {
  /**
   * @param httpSnippetService - writes the target-neutral curl snippet.
   */
  constructor(private readonly httpSnippetService: HttpSnippetService) {}

  /**
   * Builds the snippets.
   *
   * @param model - the SDK model.
   * @param tree - the resource tree, whose methods are keyed.
   * @param sources - the configured targets' snippet sources, in config order.
   * @returns the snippets keyed by snippet key, then by path, in tree order.
   */
  buildSnippets(
    model: ISdkModel,
    tree: ISdkJsonResourceTree,
    sources: readonly ISdkJsonSnippetSource[],
  ): Record<string, Record<string, ISdkJsonSnippetSet>> {
    const snippets: Record<string, Record<string, ISdkJsonSnippetSet>> = {};
    for (const { language, codeSnippetService } of sources) {
      const byPath: Record<string, ISdkJsonSnippetSet> = {};
      for (const { located, stainlessPath } of tree.methods) {
        const set = this.toSnippetSet(codeSnippetService.renderMethodSnippets(model, located));
        if (set !== null) {
          byPath[stainlessPath] = set;
        }
      }
      snippets[toSdkJsonSnippetKey(language)] = byPath;
    }
    const curl: Record<string, ISdkJsonSnippetSet> = {};
    for (const { located, stainlessPath } of tree.methods) {
      const content = this.httpSnippetService.renderCurl(model, located);
      if (content !== null) {
        curl[stainlessPath] = { default: { content } };
      }
    }
    snippets[sdkJsonCurlSnippetKey] = curl;
    return snippets;
  }

  /**
   * Builds the declarations.
   *
   * @param model - the SDK model.
   * @param tree - the resource tree, whose methods and models are keyed.
   * @param sources - the configured targets' snippet sources, in config order.
   * @returns the declarations keyed by language, then by path: methods, then models, in tree order.
   */
  buildDeclarations(
    model: ISdkModel,
    tree: ISdkJsonResourceTree,
    sources: readonly ISdkJsonSnippetSource[],
  ): Record<string, Record<string, ISdkJsonDeclaration>> {
    const decls: Record<string, Record<string, ISdkJsonDeclaration>> = {};
    for (const { language, languageProfile } of sources) {
      const writer = languageProfile.declarationWriter;
      const byPath: Record<string, ISdkJsonDeclaration> = {};
      if (writer !== undefined) {
        for (const { located, stainlessPath } of tree.methods) {
          byPath[stainlessPath] = writer.writeMethodDeclaration(model, located, stainlessPath);
        }
        for (const { definition, stainlessPath } of tree.models) {
          byPath[stainlessPath] = writer.writeModelDeclaration(model, definition, stainlessPath);
        }
      }
      decls[language] = byPath;
    }
    return decls;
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
