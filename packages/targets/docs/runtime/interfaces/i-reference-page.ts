import type { IDeclarationNode } from './i-declaration-node.js';
import type { IReferenceResponse, IReferenceSnippet } from './i-reference-snippet.js';

/** One section of a page, as its heading and the table of contents name it. */
export interface IPageSection {
  /** The heading's id, one of the runtime's own. */
  readonly id: string;
  /** The heading's text. */
  readonly title: string;
}

/** An endpoint: the HTTP method in upper case and the path. */
export interface IEndpoint {
  /** For example `POST`. */
  readonly verb: string;
  /** For example `/accounts/{account_id}`. */
  readonly path: string;
}

/** One way a method is authenticated. */
export interface IAuthenticationEntry {
  /** The scheme's title. */
  readonly title: string;
  /** The header, query parameter or cookie the key is sent in, when the scheme has one. */
  readonly header: string | undefined;
  /** The scopes asked for. */
  readonly scopes: readonly string[];
}

/** One error response of a method. */
export interface IErrorEntry {
  /** The status as the spec has it: `404`, `4XX` or `default`. */
  readonly status: string;
  /** The class the language's SDK raises for it; `undefined` on the HTTP page, and for an SDK that names none. */
  readonly className: string | undefined;
  /** The media type of its body; `undefined` when it has none. */
  readonly mediaType: string | undefined;
  /** Its description, Markdown from the spec. */
  readonly description: string | undefined;
  /** Its body, with the names on the wire in every language: an SDK does not type it. */
  readonly body: readonly IDeclarationNode[];
}

/** What a method's page shows. A part with nothing to show is empty or `undefined`, and has no section. */
export interface IMethodPage {
  /** The method and path. */
  readonly endpoint: IEndpoint;
  /** The description, Markdown from the spec. */
  readonly description: string | undefined;
  /** Whether the method is deprecated. */
  readonly isDeprecated: boolean;
  /** Why it is deprecated, when the spec says. */
  readonly deprecationMessage: string | undefined;
  /** The call as the language writes it, such as `client.accounts.create`. */
  readonly qualified: string | undefined;
  /** The signature in the SDK's source. */
  readonly signature: string | undefined;
  /** The arguments. */
  readonly parameters: readonly IDeclarationNode[];
  /** What the method responds with. */
  readonly responses: readonly IDeclarationNode[];
  /** The error responses it declares. */
  readonly errors: readonly IErrorEntry[];
  /** How the endpoint is authenticated; on the HTTP page only, as an SDK's client does it for its caller. */
  readonly authentication: readonly IAuthenticationEntry[];
  /** The code examples. */
  readonly snippets: readonly IReferenceSnippet[];
  /** The example responses. */
  readonly exampleResponses: readonly IReferenceResponse[];
}

/** One method in a resource page's list. */
export interface IMethodEntry {
  /** The method's title. */
  readonly title: string;
  /** The link to its page. */
  readonly href: string;
  /** The method and path. */
  readonly endpoint: IEndpoint;
  /** The summary, unless the title already is the summary. */
  readonly summary: string | undefined;
  /** Whether it is deprecated. */
  readonly isDeprecated: boolean;
  /** Whether the page's language has it. */
  readonly isAvailable: boolean;
}

/** One model's section on a resource page. */
export interface IModelEntry {
  /** The model's title. */
  readonly title: string;
  /** The section's id. */
  readonly anchor: string;
  /** Its fields, variants or values in the page's language; `undefined` where the language does not declare it. */
  readonly declaration: IDeclarationNode | undefined;
}

/** One resource in a list. */
export interface IResourceEntry {
  /** The resource's title. */
  readonly title: string;
  /** The link to its page. */
  readonly href: string;
  /** How many methods it has itself, without its sub-resources' ones. */
  readonly methodCount: number;
}

/** What a resource's page shows. */
export interface IResourcePage {
  /** Its methods. */
  readonly methods: readonly IMethodEntry[];
  /** The models it declares. */
  readonly models: readonly IModelEntry[];
  /** Its sub-resources that have a page. */
  readonly subresources: readonly IResourceEntry[];
}

/** One language in the switcher. */
export interface ILanguageLink {
  /** The language's key. */
  readonly language: string;
  /** The language's name. */
  readonly label: string;
  /** The same page in that language. */
  readonly href: string;
  /** Whether it is the page being shown. */
  readonly isCurrent: boolean;
}
