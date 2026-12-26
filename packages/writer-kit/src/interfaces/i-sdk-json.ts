import type { ISdkJsonDeclaration } from './i-sdk-json-declaration.js';
import type { ISdkJsonDiagnostic } from './i-sdk-json-diagnostic.js';
import type { ISdkJsonDocs } from './i-sdk-json-docs.js';
import type { ISdkJsonLanguageMetadata } from './i-sdk-json-language-metadata.js';
import type { ISdkJsonResource } from './i-sdk-json-resource.js';
import type { ISdkJsonSecurityScheme } from './i-sdk-json-security-scheme.js';
import type { ISdkJsonSnippetResponseSet } from './i-sdk-json-snippet-response-set.js';
import type { ISdkJsonSnippetSet } from './i-sdk-json-snippet-set.js';

/**
 * One SDK described for docs, MCP docs search and snippets: a Stainless-compatible SDKJSON (F31,
 * F36, F45, D172).
 *
 * @remarks
 * Field names are Stainless's external contract, written fresh from the public consumers in
 * docs-platform (MIT, pin `docs-platform-5ae2b1f9`; appendix 2 §B), never from the unlicensed
 * Stainless SDKJSON package. Built by `@stainlex/sdk-json` in core; delivered to a writer as
 * `ITargetWriterContext.sdkJson`. Every map keeps model order (P3).
 */
export interface ISdkJson {
  /** The project's name: the organization's, else the client class's. */
  name: string;
  /** Always `spec`. */
  kind: 'spec';
  /** The client's security schemes, in model order (E-18). */
  security_schemes: readonly ISdkJsonSecurityScheme[];
  /** The resources, `$client` first when it has methods, then in model order, then `$shared` (E-18). */
  resources: Readonly<Record<string, ISdkJsonResource>>;
  /** Per language; always `{}` (U-6). */
  diagnostics: Readonly<Record<string, readonly ISdkJsonDiagnostic[]>>;
  /** Per language: the SDK package. */
  metadata: Readonly<Record<string, ISdkJsonLanguageMetadata>>;
  /** Per language: the README the target writes. */
  readme: Readonly<Record<string, string>>;
  /** Per language and for `http`, per path; `{}` for a language whose profile has no declaration writer. */
  decls: Readonly<Record<string, Readonly<Record<string, ISdkJsonDeclaration>>>>;
  /** Per snippet key (`<language>.default`, `http.curl`, `http.powershell`), per `stainlessPath` (E-17). */
  snippets: Readonly<Record<string, Readonly<Record<string, ISdkJsonSnippetSet>>>>;
  /** `http` only, per `stainlessPath` (E-19). */
  snippetResponses: Readonly<Record<string, Readonly<Record<string, ISdkJsonSnippetResponseSet>>>>;
  /** The docs settings: the languages docs-ui routes. */
  docs: ISdkJsonDocs;
}
