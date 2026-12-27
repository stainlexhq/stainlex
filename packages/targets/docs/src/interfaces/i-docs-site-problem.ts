/** One line `verify.mjs` prints (M20 task 1553). */
export type DocsSiteProblem =
  | IDocsSiteMissing
  | IDocsIntegrationMissing
  | IDocsRouteMissing
  | IDocsSampleInvalid
  | IDocsToolMissing;

/** The built site is not where it was looked for, or what is there is from an earlier build. */
export interface IDocsSiteMissing {
  readonly kind: 'siteMissing';
  /** The folder looked in. */
  readonly directory: string;
}

/** The built site has no page of the API reference at all. */
export interface IDocsIntegrationMissing {
  readonly kind: 'integrationMissing';
  /** The folder looked in. */
  readonly directory: string;
}

/** A page of the API reference, or its Markdown twin, is not in the built site. */
export interface IDocsRouteMissing {
  readonly kind: 'routeMissing';
  /** The missing file, as a POSIX path from the built site's folder. */
  readonly file: string;
  /** The page, such as `pets.list (typescript)`. */
  readonly page: string;
}

/** An HTTP sample does not parse. */
export interface IDocsSampleInvalid {
  readonly kind: 'sampleInvalid';
  /** The snippet key and name, such as `http.curl default`. */
  readonly snippet: string;
  /** The method the sample calls. */
  readonly stainlessPath: string;
  /** The parser's first message. */
  readonly message: string;
}

/** A parser is not on the machine or does not work, so its samples were not looked at. */
export interface IDocsToolMissing {
  readonly kind: 'toolMissing';
  /** Its name. */
  readonly tool: 'bash' | 'pwsh';
}
