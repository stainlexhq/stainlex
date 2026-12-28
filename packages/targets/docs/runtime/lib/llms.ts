import type { IGuideEntry, ILlmsInput } from '../interfaces/i-llms.js';
import type { IDocsResource } from '../interfaces/i-docs-sdk-json.js';
import { createUrlResolver } from './links.js';
import { resolveLanguageLabel } from './languages.js';
import { deprecatedMark, toInlineText } from './markdown-text.js';
import { buildRoutePath, hasReferencePage, httpLanguage } from './routes.js';

/** The page count from which the reference lists resources only, and guides drop their descriptions. */
export const llmsDetailThreshold = 2000;

/**
 * Counts the resource and method pages under a resource.
 *
 * @param resource - the resource.
 * @returns the number of pages, itself included.
 */
function countPages(resource: IDocsResource): number {
  return (
    1 +
    Object.keys(resource.methods).length +
    Object.values(resource.subresources)
      .filter(hasReferencePage)
      .reduce((sum, sub) => sum + countPages(sub), 0)
  );
}

/**
 * Lists a resource, with its methods and sub-resources when the file is detailed.
 *
 * @param resource - the resource.
 * @param ancestors - the resource names above it.
 * @param depth - how deep it is listed, for the indent.
 * @param context - the link builder and the detail setting.
 * @returns the lines.
 */
function listResource(
  resource: IDocsResource,
  ancestors: readonly string[],
  depth: number,
  context: {
    readonly basePath: string;
    readonly detailed: boolean;
    readonly toUrl: (path: string) => string;
  },
): string[] {
  const names = [...ancestors, resource.name];
  const indent = '  '.repeat(depth);
  const twin = (path: string): string => context.toUrl(`${path}/index.md`);
  const methods = context.detailed
    ? Object.values(resource.methods).map((method) => {
        const url = twin(buildRoutePath(context.basePath, httpLanguage, names, method.name));
        return `${indent}  - [${toInlineText(method.title)}](${url})${method.deprecated === false ? '' : deprecatedMark}${method.summary === null ? '' : `: ${toInlineText(method.summary)}`}`;
      })
    : [];
  const subresources = Object.values(resource.subresources)
    .filter(hasReferencePage)
    .flatMap((sub) => listResource(sub, names, depth + 1, context));
  return [
    `${indent}- [${toInlineText(resource.title)}](${twin(buildRoutePath(context.basePath, httpLanguage, names))})`,
    ...methods,
    ...subresources,
  ];
}

/**
 * Lists the guides, descriptions only when the file is detailed.
 *
 * @param guides - the guides.
 * @param detailed - whether to add descriptions.
 * @param toUrl - builds a link from a path.
 * @returns the lines.
 */
function listGuides(
  guides: readonly IGuideEntry[],
  detailed: boolean,
  toUrl: (path: string) => string,
): string[] {
  return guides.map(
    (guide) =>
      `- [${toInlineText(guide.title)}](${toUrl(`${guide.slug}.md`)})${detailed && guide.description !== undefined ? `: ${toInlineText(guide.description)}` : ''}`,
  );
}

/**
 * Builds an `llms.txt`: the site title, the guides, and the API reference, each page linking its Markdown twin.
 * It lists the language-neutral HTTP pages, and links the overview of each SDK language. From 2000 pages (resources,
 * methods and guides) it lists resources only.
 *
 * @param input - the site, the SDK document and the link settings.
 * @returns the file text, LF line ends.
 */
export function buildLlmsTxt(input: ILlmsInput): string {
  const { sdk, basePath, guides, baseUrl, site } = input;
  const toUrl = createUrlResolver(baseUrl, site);
  const resources = Object.values(sdk.resources).filter(hasReferencePage);
  const pageCount =
    resources.reduce((sum, resource) => sum + countPages(resource), 0) + guides.length;
  const detailed = pageCount < llmsDetailThreshold;
  const languages = sdk.docs.languages
    .filter((language) => language !== httpLanguage)
    .map(
      (language) =>
        `- [${resolveLanguageLabel(language)}](${toUrl(`${buildRoutePath(basePath, language, [])}/index.md`)})`,
    );
  const sections = [
    `# ${toInlineText(input.siteTitle)}`,
    ...(site === undefined ? [`Base URL: ${baseUrl}`] : []),
    ...(input.includeGuides ? ['## Guides', listGuides(guides, detailed, toUrl).join('\n')] : []),
    '## API reference',
    ...(languages.length === 0
      ? []
      : [
          [
            'These pages show the HTTP API. The same reference exists for each SDK language; start from its overview:',
            languages.join('\n'),
            '### HTTP pages',
          ].join('\n\n'),
        ]),
    [
      `- [Overview](${toUrl(`${buildRoutePath(basePath, httpLanguage, [])}/index.md`)})`,
      ...resources.flatMap((resource) =>
        listResource(resource, [], 0, { basePath, detailed, toUrl }),
      ),
    ].join('\n'),
  ];
  return `${sections.join('\n\n')}\n`;
}
