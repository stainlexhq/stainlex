/**
 * One row of a parameter or response tree, as a page shows it: a declaration with its children resolved. Every text
 * comes from the user's spec or the generated SDK, and a component escapes it.
 */
export interface IDeclarationNode {
  /** Its name; `undefined` for a bare type, such as a response. */
  readonly name: string | undefined;
  /** Its type as the language writes it. */
  readonly typeText: string | undefined;
  /** The link to the model it is typed by, when that model has a section on a page. */
  readonly typeHref: string | undefined;
  /** The media type it is sent as; `undefined` for anything but a body. */
  readonly mediaType: string | undefined;
  /** The other media types it may be sent as; empty when there is none. */
  readonly otherMediaTypes: readonly string[];
  /** How a parameter's list or object is written, such as `style: form, explode: false`; `undefined` when as usual. */
  readonly parameterStyle: string | undefined;
  /** Its status; `undefined` for anything but a response. */
  readonly status: string | undefined;
  /** Whether it may be left out. */
  readonly isOptional: boolean;
  /** Whether only the server sets it, so a caller does not send it. */
  readonly isReadOnly: boolean;
  /** Whether only a caller sends it, so no response has it. */
  readonly isWriteOnly: boolean;
  /** Whether it may be null. */
  readonly isNullable: boolean;
  /** Whether it is deprecated. */
  readonly isDeprecated: boolean;
  /** Why it is deprecated, when the spec says. */
  readonly deprecationMessage: string | undefined;
  /** Its description, Markdown from the spec. */
  readonly description: string | undefined;
  /** What the spec limits it to, for example `minimum: 1`. */
  readonly constraints: readonly string[];
  /** An enum's values, as the language writes them; empty for anything else. */
  readonly enumValues: readonly string[];
  /** Whether `children` are the variants of a union; they are fields otherwise. */
  readonly isUnion: boolean;
  /** The schema it is typed by, when the page has shown that schema's fields already; `undefined` otherwise. */
  readonly shownSchema: string | undefined;
  /** Its fields or variants; empty when it links to a model instead. */
  readonly children: readonly IDeclarationNode[];
}
