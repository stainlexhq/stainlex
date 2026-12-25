import { clientResourceName, type ISdkModel } from '@stainlex/sdk-model';

import {
  sdkJsonCurlSnippetKey,
  sdkJsonCustomSnippetPrefix,
  sdkJsonHttpLanguage,
  toSdkJsonSnippetKey,
} from '../constants/sdk-json-snippet-keys.constant.js';
import type { IDocsSearchLanguageEntry } from '../interfaces/i-docs-search-language-entry.js';
import type { IDocsSearchMethodEntry } from '../interfaces/i-docs-search-method-entry.js';
import type { IDocsSearchModelNode } from '../interfaces/i-docs-search-model-node.js';
import type { IDocsSearchReadmeEntry } from '../interfaces/i-docs-search-readme-entry.js';
import type { IDocsSearchWalk } from '../interfaces/i-docs-search-walk.js';
import type { ISdkJson } from '../interfaces/i-sdk-json.js';
import type { ISdkJsonMethod } from '../interfaces/i-sdk-json-method.js';
import type { ISdkJsonResource } from '../interfaces/i-sdk-json-resource.js';
import { ReadmeSectionService } from './readme-section.service.js';

/** The model side of a resource the SDK model has no methods for: `$shared`. */
const emptyNode: IDocsSearchModelNode = { methods: [], subresources: [] };

/** The variable a call is written on when no declaration names it (UNCONFIRMED beyond E-9's TypeScript). */
const clientVariable = 'client';

/**
 * Projects SDKJSON onto the records the generated MCP server's docs search embeds (F31, D172, E-9).
 *
 * @remarks
 * - **Use.** The MCP module reads `context.sdkJson` and calls this; M9 750 writes
 *   `src/docs-index.json` from {@link DocsSearchService.serializeEntries}.
 * - **Shape.** mux-ts's embedded record (`packages/mcp-server/src/local-docs-search.ts:13-25,52-86@39adf9c`),
 *   adopted as observed (U-1): `endpoint` is the path alone; a missing summary or description is `''`.
 * - **Exposure.** A method with `mcp: false` stays in SDKJSON but leaves the search (U-3), and so does a README
 *   section whose example calls it.
 * - **Calls.** `qualified` and each language's `method` come from that language's declaration's
 *   `qualified`, as docs-search reads it (docs-platform `packages/docs-search/src/indexer.ts:89@5ae2b1f`).
 *   With no declaration, `qualified` falls back to `client.` and the config names (UNCONFIRMED for a
 *   language whose names differ), and the language's `method` is left out.
 * - **Examples.** Each language's default snippet, then its named ones (R51); `http` takes the curl snippet
 *   (E-9 `perLanguage.http`).
 * - **Order.** Resources, methods and sub-resources in SDKJSON order; languages in `docs.languages`
 *   order (P3).
 */
export class DocsSearchService {
  private readonly readmeSectionService = new ReadmeSectionService();

  /**
   * Builds one entry per method exposed to MCP.
   *
   * @param sdkJson - the SDKJSON.
   * @param model - the SDK model, which says whether a method is exposed.
   * @param primaryLanguage - the language `qualified` is written in, such as `typescript`.
   * @returns the entries, in SDKJSON order.
   */
  toMethodEntries(
    sdkJson: ISdkJson,
    model: ISdkModel,
    primaryLanguage: string,
  ): IDocsSearchMethodEntry[] {
    const walk: IDocsSearchWalk = { sdkJson, primaryLanguage, entries: [], hiddenMethods: [] };
    this.walkResources(model, walk);
    return walk.entries;
  }

  /**
   * Builds one entry per language's README, in SDKJSON order, without the sections that call a method hidden from
   * MCP.
   *
   * @param sdkJson - the SDKJSON.
   * @param model - the SDK model, which says whether a method is exposed.
   * @returns the entries.
   * @remarks A hidden call is known by its declaration, by its config names, and by the method's own snippets, which
   *   write it as the language does (`client.Accounts.New` in Go). A command-line example has no such call.
   */
  toReadmeEntries(sdkJson: ISdkJson, model: ISdkModel): IDocsSearchReadmeEntry[] {
    const walk: IDocsSearchWalk = { sdkJson, primaryLanguage: '', entries: [], hiddenMethods: [] };
    this.walkResources(model, walk);
    return Object.entries(sdkJson.readme).map(([language, content]) => {
      const calls = new Set(
        walk.hiddenMethods.flatMap(({ stainlessPath, fallbackQualified }) => {
          const snippets = Object.values(
            sdkJson.snippets[toSdkJsonSnippetKey(language)]?.[stainlessPath] ?? {},
          );
          const texts = [
            fallbackQualified,
            this.findQualified(sdkJson, language, stainlessPath) ?? '',
            ...snippets.map((snippet) => snippet.content),
          ];
          return texts.flatMap((text) => this.readmeSectionService.listClientCalls(text));
        }),
      );
      return { language, content: this.readmeSectionService.dropSectionsCalling(content, calls) };
    });
  }

  /** Walks every resource, the client's own methods included. */
  private walkResources(model: ISdkModel, walk: IDocsSearchWalk): void {
    const clientNode: IDocsSearchModelNode = { methods: model.client.methods, subresources: [] };
    for (const resource of Object.values(walk.sdkJson.resources)) {
      const node =
        resource.name === clientResourceName
          ? clientNode
          : (model.resources.find(({ name }) => name === resource.name) ?? emptyNode);
      this.addResourceEntries(resource, node, [resource.name], walk);
    }
  }

  /**
   * Writes the method entries as text.
   *
   * @param entries - the method entries.
   * @returns a JSON array, two-space indented, in build order, LF line ends, a trailing LF.
   */
  serializeEntries(entries: readonly IDocsSearchMethodEntry[]): string {
    return `${JSON.stringify(entries, null, 2)}\n`;
  }

  /**
   * Adds a resource's methods, exposed or hidden, then its sub-resources', depth first.
   *
   * @param resourcePath - the resource names from the client down, `$client` for the client.
   */
  private addResourceEntries(
    resource: ISdkJsonResource,
    node: IDocsSearchModelNode,
    resourcePath: readonly string[],
    walk: IDocsSearchWalk,
  ): void {
    for (const method of Object.values(resource.methods)) {
      const modelMethod = node.methods.find(({ name }) => name === method.name);
      // `mcp: false` on the method or its resource removes it from the search (U-3).
      if (modelMethod?.mcp.isExposed === true) {
        walk.entries.push(this.toMethodEntry(method, resourcePath, walk));
      } else {
        walk.hiddenMethods.push({
          stainlessPath: method.stainlessPath,
          fallbackQualified: this.toFallbackQualified(resourcePath, method.name),
        });
      }
    }
    for (const subresource of Object.values(resource.subresources)) {
      const subnode = node.subresources.find(({ name }) => name === subresource.name) ?? emptyNode;
      this.addResourceEntries(subresource, subnode, [...resourcePath, subresource.name], walk);
    }
  }

  /** Builds one method's entry. */
  private toMethodEntry(
    method: ISdkJsonMethod,
    resourcePath: readonly string[],
    walk: IDocsSearchWalk,
  ): IDocsSearchMethodEntry {
    const entry: IDocsSearchMethodEntry = {
      name: method.name,
      endpoint: method.endpoint.slice(method.httpMethod.length).trim(),
      httpMethod: method.httpMethod,
      summary: method.summary ?? '',
      description: method.description ?? '',
      stainlessPath: method.stainlessPath,
      qualified:
        this.findQualified(walk.sdkJson, walk.primaryLanguage, method.stainlessPath) ??
        this.toFallbackQualified(resourcePath, method.name),
    };
    const perLanguage = this.buildPerLanguage(walk.sdkJson, method.stainlessPath);
    return Object.keys(perLanguage).length === 0 ? entry : { ...entry, perLanguage };
  }

  /** Builds each language's call and example, leaving out a language that has neither. */
  private buildPerLanguage(
    sdkJson: ISdkJson,
    stainlessPath: string,
  ): Record<string, IDocsSearchLanguageEntry> {
    const perLanguage: Record<string, IDocsSearchLanguageEntry> = {};
    for (const language of sdkJson.docs.languages) {
      const method = this.findQualified(sdkJson, language, stainlessPath);
      const languageEntry: IDocsSearchLanguageEntry = {
        ...(method === null ? {} : { method }),
        ...this.buildExamples(sdkJson, language, stainlessPath),
      };
      if (Object.keys(languageEntry).length > 0) {
        perLanguage[language] = languageEntry;
      }
    }
    return perLanguage;
  }

  /** Builds a language's default example and its named ones, leaving out what it does not have. */
  private buildExamples(
    sdkJson: ISdkJson,
    language: string,
    stainlessPath: string,
  ): Pick<IDocsSearchLanguageEntry, 'example' | 'examples'> {
    const snippetKey =
      language === sdkJsonHttpLanguage ? sdkJsonCurlSnippetKey : toSdkJsonSnippetKey(language);
    const snippets = sdkJson.snippets[snippetKey]?.[stainlessPath];
    if (snippets === undefined) {
      return {};
    }
    const examples = Object.entries(snippets)
      .filter(([name]) => name.startsWith(sdkJsonCustomSnippetPrefix))
      .map(([name, { content }]) => ({
        name: name.slice(sdkJsonCustomSnippetPrefix.length),
        content,
      }));
    return {
      example: snippets.default.content,
      ...(examples.length === 0 ? {} : { examples }),
    };
  }

  /** Gives the call a language's declaration names, or `null` when it has none. */
  private findQualified(sdkJson: ISdkJson, language: string, stainlessPath: string): string | null {
    return sdkJson.decls[language]?.[stainlessPath]?.qualified ?? null;
  }

  /** Writes a call from the config names: `client.accounts.cards.list`, `client.health`. */
  private toFallbackQualified(resourcePath: readonly string[], methodName: string): string {
    const names = resourcePath.filter((name) => name !== clientResourceName);
    return [clientVariable, ...names, methodName].join('.');
  }
}
