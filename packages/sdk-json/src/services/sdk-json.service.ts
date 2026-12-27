import type { ISdkModel } from '@stainlex/sdk-model';
import { type ISdkJson, sdkJsonHttpLanguage } from '@stainlex/writer-kit';

import type { ISdkJsonParts } from '../interfaces/i-sdk-json-parts.js';
import type { SdkJsonHttpSnippetRenderer } from '../interfaces/sdk-json-http-snippet-renderer.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';

/**
 * Builds a Stainless-compatible SDKJSON from the SDK model: one description of the SDK for the docs
 * site, the MCP server's docs search and the snippets (F31, F36, F45, D172).
 *
 * @remarks
 * Run by core once per build, only when a selected writer's `isSdkJsonNeeded(model)` is true (task
 * 720), because only core holds every configured target's snippet renderer. Field names are
 * Stainless's, written fresh from docs-platform's public consumers (appendix 2 §B), never from the
 * unlicensed Stainless SDKJSON package. The same model gives the same bytes (P3): every map is built in
 * model and source order, and nothing reads a clock.
 */
export class SdkJsonService {
  /**
   * @param parts - one service per part of the document.
   */
  constructor(private readonly parts: ISdkJsonParts) {}

  /**
   * Builds the document.
   *
   * @param model - the SDK model.
   * @param sources - the configured targets' snippet sources, in config order.
   * @param readmes - each language's README text, as its target writes it.
   * @param httpSnippetRenderer - writes the curl and PowerShell snippets; the module's own when absent.
   * @returns the SDKJSON.
   */
  build(
    model: ISdkModel,
    sources: readonly ISdkJsonSnippetSource[],
    readmes: Readonly<Record<string, string>>,
    httpSnippetRenderer?: SdkJsonHttpSnippetRenderer,
  ): ISdkJson {
    const { sdkJsonResourceService, sdkJsonSnippetService, sdkJsonMetadataService } = this.parts;
    const tree = sdkJsonResourceService.buildTree(model);
    return {
      name: sdkJsonMetadataService.resolveName(model),
      kind: 'spec',
      security_schemes: sdkJsonMetadataService.buildSecuritySchemes(model),
      resources: tree.resources,
      diagnostics: {},
      metadata: sdkJsonMetadataService.buildMetadata(model, sources),
      readme: readmes,
      decls: sdkJsonSnippetService.buildDeclarations(model, tree, sources),
      snippets: sdkJsonSnippetService.buildSnippets(model, tree, sources, httpSnippetRenderer),
      snippetResponses: {
        [sdkJsonHttpLanguage]: sdkJsonSnippetService.buildSnippetResponses(tree),
      },
      docs: { languages: [...sources.map(({ language }) => language), sdkJsonHttpLanguage] },
    };
  }

  /**
   * Writes the document as text.
   *
   * @param sdkJson - the SDKJSON.
   * @returns two-space JSON in build order, LF line ends, a trailing LF.
   */
  serialize(sdkJson: ISdkJson): string {
    return `${JSON.stringify(sdkJson, null, 2)}\n`;
  }
}
