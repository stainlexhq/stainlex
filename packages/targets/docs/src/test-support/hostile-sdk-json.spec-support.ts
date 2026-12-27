import type {
  IDocsDeclaration,
  IDocsResource,
  IDocsSdkJson,
} from '../../runtime/interfaces/i-docs-sdk-json.js';

/** The name of the resource {@link addHostileResource} adds. */
export const hostileResourceName = 'hostile';

/** The words every hostile text ends with, to find it on a page. */
export const hostileMarker = 'shown as text';

/**
 * A text that tries each way out of a page: a script, an event handler, a closing quote, closing tags, a template
 * expression, an unclosed tag, and a `javascript:` link in Markdown and in HTML.
 */
export const hostileText =
  '"\'><script>window.pwned = 1</script><img src=x onerror="window.pwned = 1"></code></p></div></main>' +
  '<svg onload="window.pwned = 1"></svg>{window.pwned = 1}<a href="javascript:window.pwned = 1">link</a>' +
  ` [link](javascript:window.pwned=1) <b>${hostileMarker}`;

const methodPath = `(resource) ${hostileResourceName} > (method) run`;
const modelPath = `(resource) ${hostileResourceName} > (model) thing`;

/** A field whose every text is hostile. */
const hostileField: IDocsDeclaration = {
  key: hostileText,
  typeText: hostileText,
  mediaType: hostileText,
  otherMediaTypes: [hostileText],
  status: hostileText,
  deprecated: hostileText,
  docstring: hostileText,
  constraints: { [hostileText]: hostileText },
};

const hostileDeclarations: Readonly<Record<string, IDocsDeclaration>> = {
  [methodPath]: {
    qualified: hostileText,
    text: hostileText,
    paramsChildren: ['hostile field', 'hostile enum', 'hostile union'],
    responseChildren: ['hostile response'],
  },
  'hostile field': hostileField,
  'hostile enum': {
    ...hostileField,
    childrenParentSchema: 'enum',
    children: ['hostile value', 'hostile constant'],
  },
  'hostile value': { typeText: hostileText },
  'hostile constant': { ident: hostileText, value: hostileText },
  'hostile union': { ...hostileField, childrenParentSchema: 'union', children: ['hostile field'] },
  'hostile response': { typeText: hostileText, modelPath, children: ['hostile field'] },
  [`${modelPath} > (schema)`]: {
    ident: hostileText,
    docstring: hostileText,
    children: ['hostile field'],
  },
};

const hostileResource: IDocsResource = {
  name: hostileResourceName,
  title: hostileText,
  stainlessPath: `(resource) ${hostileResourceName}`,
  methods: {
    run: {
      name: 'run',
      title: hostileText,
      stainlessPath: methodPath,
      httpMethod: 'post',
      endpoint: `post /${hostileText}`,
      summary: `${hostileText} summary`,
      description: hostileText,
      deprecated: hostileText,
      security: [{ scheme: hostileText, scopes: [hostileText] }],
      errorResponses: [
        {
          status: hostileText,
          mediaType: hostileText,
          description: hostileText,
          declaration: 'hostile response',
        },
      ],
    },
  },
  models: { thing: { name: 'thing', title: hostileText, stainlessPath: modelPath } },
  subresources: {},
};

/**
 * Adds a resource to an SDK document whose every name, description, type, enum value and example is hostile, and the
 * same in the SDK packages' install commands.
 *
 * @param sdk - the document.
 * @returns a new document.
 */
export function addHostileResource(sdk: IDocsSdkJson): IDocsSdkJson {
  const snippets = {
    default: { content: hostileText },
    [`custom:${hostileText}`]: { content: hostileText },
  };
  const response = { status: 200, content: hostileText, contentType: hostileText };
  return {
    ...sdk,
    security_schemes: [
      ...sdk.security_schemes,
      { name: hostileText, title: hostileText, header: hostileText },
    ],
    metadata: Object.fromEntries(
      Object.entries(sdk.metadata).map(([language, metadata]) => [
        language,
        language === 'go'
          ? { ...metadata, install: hostileText, errorClassNames: { default: hostileText } }
          : metadata,
      ]),
    ),
    resources: { ...sdk.resources, [hostileResourceName]: hostileResource },
    decls: Object.fromEntries(
      Object.entries(sdk.decls).map(([language, declarations]) => [
        language,
        { ...declarations, ...hostileDeclarations },
      ]),
    ),
    snippets: Object.fromEntries(
      Object.entries(sdk.snippets).map(([key, byPath]) => [
        key,
        { ...byPath, [methodPath]: snippets },
      ]),
    ),
    snippetResponses: {
      ...sdk.snippetResponses,
      http: {
        ...sdk.snippetResponses.http,
        [methodPath]: { default: [response], [`custom:${hostileText}`]: [response] },
      },
    },
  };
}
