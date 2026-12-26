import type { IDocsMethod, IDocsResource } from '../interfaces/i-docs-sdk-json.js';
import type {
  IAuthenticationEntry,
  IErrorEntry,
  IMethodPage,
} from '../interfaces/i-reference-page.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';
import type { IReferenceScope } from '../interfaces/i-reference-scope.js';
import type { IReferenceResponse } from '../interfaces/i-reference-snippet.js';
import { isMethodAvailable } from './availability.js';
import { resolveLanguageLabel } from './languages.js';
import {
  closeOpenFence,
  deprecatedMark,
  isJsonMediaType,
  stripControlCharacters,
  toCodeSpan,
  toFencedBlock,
  toInlineText,
  toLinkTarget,
} from './markdown-text.js';
import { printDeclarationTree } from './markdown-tree.js';
import { buildMethodPage, methodSections, resolveMethodHeading } from './method-page.js';
import { listOverviewSections, overviewSections } from './overview-page.js';
import { buildResourcePage, listResourceEntries, resourceSections } from './resource-page.js';
import { findResource } from './routes.js';

/**
 * Prints a Markdown heading.
 *
 * @param level - 1 to 6.
 * @param text - the heading text, from the spec.
 * @param suffix - text of our own after it, written as it is.
 * @returns the line.
 */
function heading(level: number, text: string, suffix = ''): string {
  return `${'#'.repeat(level)} ${toInlineText(text)}${suffix}`;
}

/**
 * Prints a Markdown link.
 *
 * @param text - the link text.
 * @param href - the target.
 * @returns the link.
 */
function link(text: string, href: string): string {
  return `[${toInlineText(text)}](${toLinkTarget(href)})`;
}

/**
 * Prints a section: its heading and its blocks.
 *
 * @param title - the heading.
 * @param blocks - what is under it.
 * @returns the blocks; none for a section with nothing in it.
 */
function section(title: string, blocks: readonly string[]): string[] {
  return blocks.length === 0 ? [] : [heading(2, title), ...blocks];
}

/**
 * Prints text of the spec that is Markdown itself, so that it ends where it should.
 *
 * @param markdown - the text.
 * @returns the block.
 */
function toMarkdownBlock(markdown: string): string {
  return closeOpenFence(stripControlCharacters(markdown));
}

/**
 * Prints a method's description, else its summary.
 *
 * @param method - the method.
 * @returns the text; none when it has neither.
 */
function printDescription({ description, summary }: IDocsMethod): string[] {
  if (description !== null) {
    return [toMarkdownBlock(description)];
  }
  return summary === null ? [] : [toInlineText(summary)];
}

/**
 * Prints that a method is deprecated, as its page words it.
 *
 * @param page - the page's content.
 * @returns the line, with the spec's message when it has one; none for a method that is not.
 */
function printDeprecation({ isDeprecated, deprecationMessage }: IMethodPage): string[] {
  if (!isDeprecated) {
    return [];
  }
  const message = deprecationMessage === undefined ? '' : ` ${toInlineText(deprecationMessage)}`;
  return [`**Deprecated.**${message}`];
}

/**
 * Prints one way a method is authenticated, as its page words it.
 *
 * @param entry - the scheme.
 * @returns the list item.
 */
function printAuthentication({ title, header, scopes }: IAuthenticationEntry): string {
  const sentIn = header === undefined ? '' : `, sent in ${toCodeSpan(header)}`;
  const withScopes =
    scopes.length === 0
      ? ''
      : `, with the scopes ${scopes.map((scope) => toCodeSpan(scope)).join(' ')}`;
  return `- ${toInlineText(title)}${sentIn}${withScopes}`;
}

/**
 * Prints an error response: its status with the class an SDK raises, its description and its body.
 *
 * @param error - the error.
 * @returns the blocks.
 */
function printError({ status, className, mediaType, description, body }: IErrorEntry): string[] {
  return [
    heading(3, status, className === undefined ? '' : ` ${toCodeSpan(className)}`),
    ...(description === undefined ? [] : [toMarkdownBlock(description)]),
    ...(mediaType === undefined ? [] : [`Media type ${toCodeSpan(mediaType)}`]),
    ...(body.length === 0 ? [] : [printDeclarationTree(body, false)]),
  ];
}

/**
 * Prints an example response: its status, its media type and its body.
 *
 * @param response - the response.
 * @returns the blocks.
 */
function printExampleResponse({
  label,
  status,
  contentType,
  content,
}: IReferenceResponse): string[] {
  return [
    ...(label === undefined ? [] : [heading(3, label)]),
    `Status ${toCodeSpan(String(status))}, ${toCodeSpan(contentType)}`,
    toFencedBlock(isJsonMediaType(contentType) ? 'json' : '', content),
  ];
}

/**
 * Prints the sections of a method's page, in the page's order.
 *
 * @param page - the page's content.
 * @param language - the page's language.
 * @returns the blocks.
 */
function printMethodSections(page: IMethodPage, language: string): string[] {
  const { signature, authentication, parameters, responses, errors, snippets, exampleResponses } =
    page;
  const tree = (nodes: IMethodPage['parameters'], isInput: boolean): string[] =>
    nodes.length === 0 ? [] : [printDeclarationTree(nodes, isInput)];
  return [
    ...section(
      methodSections.signature.title,
      signature === undefined ? [] : [toFencedBlock(language, signature)],
    ),
    ...section(
      methodSections.authentication.title,
      authentication.length === 0 ? [] : [authentication.map(printAuthentication).join('\n')],
    ),
    ...section(methodSections.parameters.title, tree(parameters, true)),
    ...section(methodSections.responses.title, tree(responses, false)),
    ...section(methodSections.errors.title, errors.flatMap(printError)),
    ...section(
      methodSections.snippets.title,
      snippets.flatMap(({ label, fence, content }) => [
        ...(snippets.length > 1 ? [heading(3, label)] : []),
        toFencedBlock(fence, content),
      ]),
    ),
    ...section(
      methodSections.exampleResponses.title,
      exampleResponses.flatMap(printExampleResponse),
    ),
  ];
}

/**
 * Prints a method page: its title, endpoint and description, and, where the language has the method, the sections of
 * its HTML page.
 *
 * @param resource - the method's resource.
 * @param method - the method.
 * @param scope - what the page is rendered with.
 * @returns the page's blocks.
 */
function printMethod(
  resource: IDocsResource,
  method: IDocsMethod,
  scope: IReferenceScope,
): string[] {
  const { sdk, language } = scope;
  const page = buildMethodPage(method, scope);
  const languageLabel = resolveLanguageLabel(language);
  const isAvailable = isMethodAvailable(sdk, language, method.stainlessPath);
  return [
    heading(1, resolveMethodHeading(method, resource), ` (${languageLabel})`),
    toCodeSpan(`${page.endpoint.verb} ${page.endpoint.path}`),
    ...printDeprecation(page),
    ...(isAvailable ? [] : [`This method is not available in the ${languageLabel} SDK.`]),
    ...printDescription(method),
    ...(isAvailable ? printMethodSections(page, language) : []),
  ];
}

/**
 * Prints the links to resources, one line each.
 *
 * @param resources - the resources, by name.
 * @param ancestors - the resource names above them.
 * @param scope - what the page is rendered with.
 * @returns the list; none when no resource has a page.
 */
function printResourceLinks(
  resources: IDocsResource['subresources'],
  ancestors: readonly string[],
  scope: IReferenceScope,
): string[] {
  const entries = listResourceEntries(resources, ancestors, scope);
  return entries.length === 0
    ? []
    : [entries.map(({ title, href }) => `- ${link(title, href)}`).join('\n')];
}

/**
 * Prints a resource page: links to its methods and sub-resources, and its models with their fields.
 *
 * @param resource - the resource.
 * @param resourceNames - its name and those above it, from the top.
 * @param scope - what the page is rendered with.
 * @returns the page's blocks.
 */
function printResource(
  resource: IDocsResource,
  resourceNames: readonly string[],
  scope: IReferenceScope,
): string[] {
  const page = buildResourcePage(resource, resourceNames, scope);
  const methods = page.methods.map(
    ({ title, href, summary, isDeprecated }) =>
      `- ${link(title, href)}${isDeprecated ? deprecatedMark : ''}${summary === undefined ? '' : `: ${toInlineText(summary)}`}`,
  );
  return [
    heading(1, resource.title, ` (${resolveLanguageLabel(scope.language)})`),
    ...section(resourceSections.methods.title, methods.length === 0 ? [] : [methods.join('\n')]),
    ...section(
      resourceSections.subresources.title,
      printResourceLinks(resource.subresources, resourceNames, scope),
    ),
    ...section(
      resourceSections.models.title,
      page.models.flatMap(({ title, declaration }) => [
        heading(3, title),
        ...(declaration === undefined ? [] : [printDeclarationTree([declaration], false)]),
      ]),
    ),
  ];
}

/**
 * Prints the overview of a language: how its SDK is installed, and links to the resources.
 *
 * @param scope - what the page is rendered with.
 * @returns the page's blocks.
 */
function printOverview(scope: IReferenceScope): string[] {
  const { sdk, language } = scope;
  const sdkPackage = sdk.metadata[language];
  const hasInstallation = listOverviewSections(sdkPackage).includes(overviewSections.installation);
  return [
    heading(1, `${sdk.name} API reference`, ` (${resolveLanguageLabel(language)})`),
    ...section(
      overviewSections.installation.title,
      hasInstallation ? [toFencedBlock('bash', sdkPackage?.install ?? '')] : [],
    ),
    ...section(overviewSections.resources.title, printResourceLinks(sdk.resources, [], scope)),
  ];
}

/**
 * Prints a reference page as Markdown: the content of its HTML page, for a reader that is a program.
 *
 * @param route - the page.
 * @param scope - what the page is rendered with; its links are those of the twins.
 * @returns the Markdown, LF line ends, one trailing newline.
 */
export function printReferencePage(route: IReferenceRoute, scope: IReferenceScope): string {
  const { resourceNames, methodName } = route;
  const resource = findResource(scope.sdk, resourceNames);
  const method = methodName === undefined ? undefined : resource?.methods[methodName];
  let blocks: string[] = [];
  if (resource !== undefined && method !== undefined) {
    blocks = printMethod(resource, method, scope);
  } else if (resource !== undefined && route.kind === 'resource') {
    blocks = printResource(resource, resourceNames, scope);
  } else if (route.kind === 'overview') {
    blocks = printOverview(scope);
  }
  return `${blocks.join('\n\n')}\n`;
}
