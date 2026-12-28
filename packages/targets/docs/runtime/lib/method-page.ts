import type { IDocsMethod, IDocsResource } from '../interfaces/i-docs-sdk-json.js';
import type {
  IAuthenticationEntry,
  IEndpoint,
  IErrorEntry,
  IMethodPage,
  IPageSection,
} from '../interfaces/i-reference-page.js';
import type { IReferenceScope } from '../interfaces/i-reference-scope.js';
import { buildDeclarationNodes } from './declaration-tree.js';
import { resolveModelHref } from './page-links.js';
import { httpLanguage } from './routes.js';
import { listExampleResponses, listSnippets } from './snippets.js';

/** The sections of a method's page, in page order, by the part they show. */
export const methodSections = {
  signature: { id: 'signature', title: 'Signature' },
  authentication: { id: 'authentication', title: 'Authentication' },
  parameters: { id: 'parameters', title: 'Parameters' },
  responses: { id: 'returns', title: 'Returns' },
  errors: { id: 'errors', title: 'Errors' },
  snippets: { id: 'example', title: 'Example' },
  exampleResponses: { id: 'example-response', title: 'Example response' },
} as const satisfies Partial<Record<keyof IMethodPage, IPageSection>>;

/**
 * Splits `post /accounts` into the HTTP method and the path.
 *
 * @param endpoint - the method's endpoint.
 * @returns the parts, the HTTP method in upper case.
 */
export function splitEndpoint(endpoint: string): IEndpoint {
  const [verb = '', ...pathParts] = endpoint.split(' ');
  return { verb: verb.toUpperCase(), path: pathParts.join(' ') };
}

/**
 * Gives the heading of a method's page: its title, with the resource before it when the title is only the method's name,
 * as `create` alone does not say what is created, on the page, in a browser tab or in the search results.
 *
 * @param method - the method.
 * @param resource - its resource.
 * @returns the heading.
 */
export function resolveMethodHeading(method: IDocsMethod, resource: IDocsResource): string {
  return method.title === method.name ? `${resource.title}: ${method.title}` : method.title;
}

/**
 * Lists how a method is authenticated.
 *
 * @param method - the method.
 * @param scope - what the page is rendered with.
 * @returns one entry per scheme.
 */
function listAuthentication(method: IDocsMethod, scope: IReferenceScope): IAuthenticationEntry[] {
  return method.security.map(({ scheme: name, scopes }) => {
    const scheme = scope.sdk.security_schemes.find((candidate) => candidate.name === name);
    return { title: scheme?.title ?? name, header: scheme?.header ?? undefined, scopes };
  });
}

/**
 * Finds the class a language's SDK raises for an error status.
 *
 * @param status - the status as the spec has it: `404`, `5XX` or `default`.
 * @param classNames - the SDK's classes by status, with `5XX` for the other server errors and `default` for the rest.
 * @returns the class; `undefined` when the SDK names none.
 */
function resolveErrorClass(
  status: string,
  classNames: Readonly<Record<string, string>> = {},
): string | undefined {
  const serverError = status.startsWith('5') ? classNames['5XX'] : undefined;
  return classNames[status] ?? serverError ?? classNames.default;
}

/**
 * Lists the error responses a method declares, each with its body as the HTTP API sends it.
 *
 * @param method - the method.
 * @param scope - what the page is rendered with.
 * @returns the errors, in spec order.
 */
function listErrors(method: IDocsMethod, scope: IReferenceScope): IErrorEntry[] {
  const { sdk, language } = scope;
  const shownSchemas = new Set<string>();
  return method.errorResponses.map(({ status, mediaType, description, declaration }) => ({
    status,
    mediaType: mediaType ?? undefined,
    className: resolveErrorClass(status, sdk.metadata[language]?.errorClassNames),
    description: description ?? undefined,
    body: buildDeclarationNodes(
      declaration === null ? [] : [declaration],
      sdk.decls[httpLanguage] ?? {},
      (path) => resolveModelHref(path, scope),
      shownSchemas,
    ),
  }));
}

/**
 * Collects what a method's page shows in one language.
 *
 * @param method - the method.
 * @param scope - what the page is rendered with.
 * @returns the page's content.
 */
export function buildMethodPage(method: IDocsMethod, scope: IReferenceScope): IMethodPage {
  const { language, sdk } = scope;
  const declarations = sdk.decls[language] ?? {};
  const declaration = declarations[method.stainlessPath];
  const toNodes = (paths: readonly string[] = []): IMethodPage['parameters'] =>
    buildDeclarationNodes(paths, declarations, (path) => resolveModelHref(path, scope));
  return {
    endpoint: splitEndpoint(method.endpoint),
    description: method.description ?? undefined,
    isDeprecated: method.deprecated !== false,
    deprecationMessage: typeof method.deprecated === 'string' ? method.deprecated : undefined,
    qualified: declaration?.qualified,
    signature: declaration?.text ?? declaration?.qualified,
    parameters: toNodes(declaration?.paramsChildren),
    responses: toNodes(declaration?.responseChildren),
    errors: listErrors(method, scope),
    authentication: language === httpLanguage ? listAuthentication(method, scope) : [],
    snippets: listSnippets(sdk, language, method.stainlessPath),
    exampleResponses: listExampleResponses(sdk, method.stainlessPath),
  };
}

/**
 * Lists the sections a method's page has, for its table of contents.
 *
 * @param page - the page's content.
 * @returns the sections that have something to show, in page order.
 */
export function listMethodSections(page: IMethodPage): IPageSection[] {
  const { signature, authentication, parameters, responses, errors, snippets, exampleResponses } =
    methodSections;
  return [
    ...(page.signature === undefined ? [] : [signature]),
    ...(page.authentication.length === 0 ? [] : [authentication]),
    ...(page.parameters.length === 0 ? [] : [parameters]),
    ...(page.responses.length === 0 ? [] : [responses]),
    ...(page.errors.length === 0 ? [] : [errors]),
    ...(page.snippets.length === 0 ? [] : [snippets]),
    ...(page.exampleResponses.length === 0 ? [] : [exampleResponses]),
  ];
}
