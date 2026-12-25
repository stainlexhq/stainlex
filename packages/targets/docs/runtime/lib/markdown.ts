import type { IDocsMethod, IDocsResource, IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';
import { resolveLanguageLabel } from './languages.js';
import {
  closeOpenFence,
  stripControlCharacters,
  toCodeSpan,
  toFencedBlock,
  toInlineText,
  toLinkTarget,
} from './markdown-text.js';
import { buildRoutePath, hasReferencePage, httpLanguage } from './routes.js';

/** Turns a page's path from the site root (no `BASE_URL`) into the link a twin holds. */
export type HrefResolver = (path: string) => string;

/** One snippet to print: the heading it has when there are several, the fence language and the program. */
interface IPrintedSnippet {
  readonly label: string;
  readonly fence: string;
  readonly content: string;
}

/** The snippet keys the HTTP page shows, in order. */
const httpSnippetKeys = ['http.curl', 'http.powershell'];

/** The fence language of a snippet key: curl and PowerShell are shell, the rest name their language. */
const httpFences: Readonly<Record<string, string>> = { curl: 'bash', powershell: 'powershell' };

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
 * Collects the snippets of a method in one language, the default one first, then the custom ones.
 *
 * @param sdk - the SDK document.
 * @param language - the page's language.
 * @param method - the method.
 * @returns the snippets that exist.
 */
function collectSnippets(
  sdk: IDocsSdkJson,
  language: string,
  method: IDocsMethod,
): IPrintedSnippet[] {
  const keys = language === httpLanguage ? httpSnippetKeys : [`${language}.default`];
  return keys.flatMap((key) => {
    const set = sdk.snippets[key]?.[method.stainlessPath] ?? {};
    const variant = key.split('.')[1] ?? '';
    return Object.entries(set).map(([name, snippet]) => ({
      label: name === 'default' ? variant : `${variant} ${name}`.trim(),
      fence: language === httpLanguage ? (httpFences[variant] ?? variant) : language,
      content: snippet.content,
    }));
  });
}

/**
 * Prints a method page: its title, endpoint, description, the language's call, and the snippets.
 *
 * @param sdk - the SDK document.
 * @param route - the method route.
 * @param method - the method.
 * @returns the page's blocks.
 */
function printMethod(sdk: IDocsSdkJson, route: IReferenceRoute, method: IDocsMethod): string[] {
  const [httpMethod = '', ...pathParts] = method.endpoint.split(' ');
  const text =
    method.description === null
      ? method.summary === null
        ? null
        : toInlineText(method.summary)
      : closeOpenFence(stripControlCharacters(method.description));
  const qualified = sdk.decls[route.language]?.[method.stainlessPath]?.qualified;
  const snippets = collectSnippets(sdk, route.language, method);
  return [
    heading(1, method.title, ` (${resolveLanguageLabel(route.language)})`),
    toCodeSpan(`${httpMethod.toUpperCase()} ${pathParts.join(' ')}`),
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
    resource = route.resourceNames.reduce<IDocsResource | undefined>(
      (parent, name, index) => (index === 0 ? sdk.resources[name] : parent?.subresources[name]),
      undefined,
    );
  }
  const method = route.methodName === undefined ? undefined : resource?.methods[route.methodName];
  if (resource !== undefined && method !== undefined) {
    blocks = printMethod(sdk, route, method);
  } else if (resource !== undefined && route.kind === 'resource') {
    blocks = printResource(route, resource, basePath, toHref);
  }
  return `${blocks.join('\n\n')}\n`;
}
