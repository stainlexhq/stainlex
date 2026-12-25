import type { IDocsMethod, IDocsResource, IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';
import { isMethodAvailable } from './availability.js';
import { resolveLanguageLabel } from './languages.js';
import {
  closeOpenFence,
  stripControlCharacters,
  toCodeSpan,
  toFencedBlock,
  toInlineText,
  toLinkTarget,
} from './markdown-text.js';
import { resolveMethodHeading } from './method-page.js';
import { buildRoutePath, findResource, hasReferencePage, httpLanguage } from './routes.js';
import { listSnippets } from './snippets.js';

/** Turns a page's path from the site root (no `BASE_URL`) into the link a twin holds. */
export type HrefResolver = (path: string) => string;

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
 * Prints a method page: its title, endpoint, description, the language's call, and the snippets.
 *
 * @param sdk - the SDK document.
 * @param route - the method route.
 * @param resource - the method's resource.
 * @param method - the method.
 * @returns the page's blocks.
 */
function printMethod(
  sdk: IDocsSdkJson,
  route: IReferenceRoute,
  resource: IDocsResource,
  method: IDocsMethod,
): string[] {
  const [httpMethod = '', ...pathParts] = method.endpoint.split(' ');
  const text =
    method.description === null
      ? method.summary === null
        ? null
        : toInlineText(method.summary)
      : closeOpenFence(stripControlCharacters(method.description));
  const qualified = sdk.decls[route.language]?.[method.stainlessPath]?.qualified;
  const snippets = listSnippets(sdk, route.language, method.stainlessPath);
  const languageLabel = resolveLanguageLabel(route.language);
  const isAvailable = isMethodAvailable(sdk, route.language, method.stainlessPath);
  return [
    heading(1, resolveMethodHeading(method, resource), ` (${languageLabel})`),
    toCodeSpan(`${httpMethod.toUpperCase()} ${pathParts.join(' ')}`),
    ...(isAvailable ? [] : [`This method is not available in the ${languageLabel} SDK.`]),
    ...(text === null ? [] : [text]),
    ...(qualified === undefined || route.language === httpLanguage
      ? []
      : [heading(2, 'Signature'), toFencedBlock(route.language, qualified)]),
    ...(snippets.length === 0
      ? []
      : [
          heading(2, 'Example'),
          ...snippets.flatMap((snippet) => [
            ...(snippets.length > 1 ? [heading(3, snippet.label)] : []),
            toFencedBlock(snippet.fence, snippet.content),
          ]),
        ]),
  ];
}

/**
 * Prints a resource page: its methods, models and sub-resources as link lists.
 *
 * @param route - the resource route.
 * @param resource - the resource.
 * @param basePath - where the reference lives.
 * @param toHref - builds a twin's link.
 * @returns the page's blocks.
 */
function printResource(
  route: IReferenceRoute,
  resource: IDocsResource,
  basePath: string,
  toHref: HrefResolver,
): string[] {
  const methods = Object.values(resource.methods).map((method) => {
    const href = toHref(buildRoutePath(basePath, route.language, route.resourceNames, method.name));
    return `- ${link(method.title, href)}${method.summary === null ? '' : `: ${toInlineText(method.summary)}`}`;
  });
  const subresources = Object.values(resource.subresources)
    .filter(hasReferencePage)
    .map(
      (sub) =>
        `- ${link(sub.title, toHref(buildRoutePath(basePath, route.language, [...route.resourceNames, sub.name])))}`,
    );
  const models = Object.values(resource.models).map((model) => `- ${toInlineText(model.title)}`);
  const section = (title: string, items: string[]): string[] =>
    items.length === 0 ? [] : [heading(2, title), items.join('\n')];
  return [
    heading(1, resource.title, ` (${resolveLanguageLabel(route.language)})`),
    ...section('Methods', methods),
    ...section('Models', models),
    ...section('Sub-resources', subresources),
  ];
}

/**
 * Prints a reference page as Markdown: the content of its HTML page, for a reader that is a program.
 *
 * @param sdk - the SDK document.
 * @param route - the page.
 * @param basePath - where the reference lives.
 * @param toHref - builds the link to another page's twin from its path.
 * @returns the Markdown, LF line ends, one trailing newline.
 */
export function printReferencePage(
  sdk: IDocsSdkJson,
  route: IReferenceRoute,
  basePath: string,
  toHref: HrefResolver,
): string {
  let resource: IDocsResource | undefined;
  let blocks: string[] = [];
  if (route.kind === 'overview') {
    const items = Object.values(sdk.resources)
      .filter(hasReferencePage)
      .map(
        (top) =>
          `- ${link(top.title, toHref(buildRoutePath(basePath, route.language, [top.name])))}`,
      );
    blocks = [
      heading(1, `${sdk.name} API reference`, ` (${resolveLanguageLabel(route.language)})`),
      heading(2, 'Resources'),
      items.join('\n'),
    ];
  } else {
    resource = findResource(sdk, route.resourceNames);
  }
  const method = route.methodName === undefined ? undefined : resource?.methods[route.methodName];
  if (resource !== undefined && method !== undefined) {
    blocks = printMethod(sdk, route, resource, method);
  } else if (resource !== undefined && route.kind === 'resource') {
    blocks = printResource(route, resource, basePath, toHref);
  }
  return `${blocks.join('\n\n')}\n`;
}
