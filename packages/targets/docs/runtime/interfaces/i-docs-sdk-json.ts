/**
 * The part of `sdk.json` the docs runtime reads, written for the runtime alone: it is copied into a user's
 * site, where `@stainlex/writer-kit` does not exist (M20 design appendix C). A spec checks that writer-kit's
 * `ISdkJson` is assignable to it, so the two cannot drift.
 */
export interface IDocsSdkJson {
  /** The project's name. */
  readonly name: string;
  /** The security schemes the methods name in `security`. */
  readonly security_schemes: readonly IDocsSecurityScheme[];
  /** The resources, in model order. */
  readonly resources: Readonly<Record<string, IDocsResource>>;
  /** Per snippet key (`typescript.default`, `http.curl`), per `stainlessPath`. */
  readonly snippets: Readonly<Record<string, Readonly<Record<string, IDocsSnippetSet>>>>;
  /** Per language, the SDK package. */
  readonly metadata: Readonly<Record<string, IDocsLanguageMetadata>>;
  /** Under `http`, per `stainlessPath`, per snippet name: the responses shown with the snippets. */
  readonly snippetResponses: Readonly<
    Record<string, Readonly<Record<string, IDocsSnippetResponseSet>>>
  >;
  /** Per language, per declaration path: a method's `stainlessPath`, a model's with ` > (schema)`, or a path below. */
  readonly decls: Readonly<Record<string, Readonly<Record<string, IDocsDeclaration>>>>;
  /** The docs settings. */
  readonly docs: IDocsSettings;
}

/** The docs settings of `sdk.json`. */
export interface IDocsSettings {
  /** The languages the site routes, `http` last. */
  readonly languages: readonly string[];
}

/** One security scheme. */
export interface IDocsSecurityScheme {
  /** The scheme's name. */
  readonly name: string;
  /** The name in title words. */
  readonly title: string;
  /** The header, query parameter or cookie an API key is sent in, or `null`. */
  readonly header: string | null;
}

/** One SDK package. */
export interface IDocsLanguageMetadata {
  /** The package name. */
  readonly package_title: string;
  /** The command that installs it; empty when there is none. */
  readonly install: string;
  /** The class the SDK raises for an error response: by status code, `5XX` and `default`. */
  readonly errorClassNames: Readonly<Record<string, string>>;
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
  /** The operation's description, Markdown from the spec, or `null`. */
  readonly description: string | null;
  /** The deprecation message, `true` for one without a message, else `false`. */
  readonly deprecated: string | boolean;
  /** The security schemes it asks for. */
  readonly security: readonly IDocsSecurityRequirement[];
  /** The error responses it declares, in spec order. */
  readonly errorResponses: readonly IDocsErrorResponse[];
}

/** One error response a method declares. */
export interface IDocsErrorResponse {
  /** The status as the spec has it: `404`, `4XX` or `default`. */
  readonly status: string;
  /** The media type of its body, or `null` when it has none. */
  readonly mediaType: string | null;
  /** Its description, Markdown from the spec, or `null`. */
  readonly description: string | null;
  /** The path of its body's declaration in `decls.http`, or `null` when it has no JSON body. */
  readonly declaration: string | null;
}

/** One scheme a method's security asks for. */
export interface IDocsSecurityRequirement {
  /** The scheme's name. */
  readonly scheme: string;
  /** The scopes asked for; empty when there are none. */
  readonly scopes: readonly string[];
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

/** The responses of one method, by the name of the snippet they answer. */
export type IDocsSnippetResponseSet = Readonly<Record<string, readonly IDocsSnippetResponse[]>>;

/** One example response. */
export interface IDocsSnippetResponse {
  /** The HTTP status. */
  readonly status: number;
  /** The body as text. */
  readonly content: string;
  /** The body's media type. */
  readonly contentType: string;
}

/**
 * One declaration in one language: a method, or a type, field, argument, response or enum value. Every member is
 * optional here because one map holds them all.
 */
export interface IDocsDeclaration {
  /** The call as the language writes it, for example `client.accounts.create`; methods only. */
  readonly qualified?: string;
  /** The declaration as the SDK's source has it, on one line. */
  readonly text?: string;
  /** The paths of a method's arguments. */
  readonly paramsChildren?: readonly string[];
  /** The paths of what a method responds with. */
  readonly responseChildren?: readonly string[];
  /** Its name; absent for a bare type. */
  readonly ident?: string;
  /** A TypeScript property's name, in place of `ident`. */
  readonly key?: string;
  /** Its type as the source writes it; absent for a type whose fields are its children. */
  readonly typeText?: string;
  /** An enum constant's value. */
  readonly value?: string | number | boolean;
  /** Whether a caller may leave it out. */
  readonly optional?: boolean;
  /** Whether it may be null. */
  readonly nullable?: boolean;
  /** The deprecation message, or `true` for one without a message. */
  readonly deprecated?: string | boolean;
  /** Its description, Markdown from the spec. */
  readonly docstring?: string;
  /** What the spec limits it to, for example `minimum`, and its `default`. */
  readonly constraints?: Readonly<Record<string, string | number | boolean>>;
  /** Its default as JSON, when that is a string. */
  readonly defaultJson?: string;
  /** The paths of its fields, variants or values. */
  readonly children?: readonly string[];
  /** `enum` when the children are values, `union` when they are variants; absent for fields. */
  readonly childrenParentSchema?: string;
  /** The path of the model it is typed by. */
  readonly modelPath?: string;
  /** The path of the schema it is typed by, when that is no model. */
  readonly schemaPath?: string;
  /** The media type a request body, a response or a parameter's value is sent as. */
  readonly mediaType?: string;
  /** The other media types a request body or a response may be sent as. */
  readonly otherMediaTypes?: readonly string[];
  /** Whether only the server sets it. */
  readonly readOnly?: boolean;
  /** Whether only a caller sends it. */
  readonly writeOnly?: boolean;
  /** How a parameter's list or object is written into the request, when not in OpenAPI's default way. */
  readonly parameterStyle?: string;
  /** The status of a response. */
  readonly status?: string;
}
