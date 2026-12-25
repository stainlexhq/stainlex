/**
 * The part of `sdk.json` the docs runtime reads, written for the runtime alone: it is copied into a user's
 * site, where `@stainlex/writer-kit` does not exist (M20 design appendix C). A spec checks that writer-kit's
 * `ISdkJson` is assignable to it, so the two cannot drift.
 */
export interface IDocsSdkJson {
  /** The project's name. */
  readonly name: string;
  /** The resources, in model order. */
  readonly resources: Readonly<Record<string, IDocsResource>>;
  /** Per snippet key (`typescript.default`, `http.curl`), per `stainlessPath`. */
  readonly snippets: Readonly<Record<string, Readonly<Record<string, IDocsSnippetSet>>>>;
  /** Per language, per `stainlessPath`. */
  readonly decls: Readonly<Record<string, Readonly<Record<string, IDocsDeclaration>>>>;
  /** The docs settings. */
  readonly docs: IDocsSettings;
}

/** The docs settings of `sdk.json`. */
export interface IDocsSettings {
  /** The languages the site routes, `http` last. */
  readonly languages: readonly string[];
}

/** One resource, its methods, models and sub-resources. */
export interface IDocsResource {
  /** The config's resource name. */
  readonly name: string;
  /** The name in title words. */
  readonly title: string;
  /** `(resource) <dotted path>`. */
  readonly stainlessPath: string;
  /** Its documented methods, keyed by name. */
  readonly methods: Readonly<Record<string, IDocsMethod>>;
  /** Its models, keyed by name. */
  readonly models: Readonly<Record<string, IDocsModel>>;
  /** Its sub-resources, keyed by name. */
  readonly subresources: Readonly<Record<string, IDocsResource>>;
}

/** One documented HTTP method. */
export interface IDocsMethod {
  /** The config's method name. */
  readonly name: string;
  /** Its heading: the summary, else the name. */
  readonly title: string;
  /** `(resource) <path> > (method) <name>`. */
  readonly stainlessPath: string;
  /** The HTTP method, lower case. */
  readonly httpMethod: string;
  /** `<httpMethod> <path>`, for example `post /accounts`. */
  readonly endpoint: string;
  /** The operation's summary, or `null`. */
  readonly summary: string | null;
  /** The operation's description, or `null`. */
  readonly description: string | null;
}

/** One model a resource declares. */
export interface IDocsModel {
  /** The config's model key. */
  readonly name: string;
  /** Its heading: the type name. */
  readonly title: string;
  /** `(resource) <path> > (model) <name>`. */
  readonly stainlessPath: string;
}

/** The snippets of one method in one snippet key: `default`, then any `custom:<name>`. */
export type IDocsSnippetSet = Readonly<Record<string, IDocsSnippet>>;

/** One snippet: a whole program. */
export interface IDocsSnippet {
  /** The program text. */
  readonly content: string;
}

/** One per-language declaration. */
export interface IDocsDeclaration {
  /** The call as the language writes it, for example `client.accounts.create`; absent for a model. */
  readonly qualified?: string;
}
