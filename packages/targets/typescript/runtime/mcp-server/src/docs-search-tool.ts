import { readdir, readFile } from 'node:fs/promises';
import { basename, join, sep } from 'node:path';

import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';

import { type Doc, DocsSearchIndex } from './docs-search-index';

/** Where this server's own documentation is: `docs-index.json`, and a README per language in `readmes/`. */
const bundledDocsDirectory = join(__dirname, '..', 'src');

/** The most results one search returns. */
const resultLimit = 10;

/** The most characters of results one search returns, so that an answer fits in a model's context. */
const characterLimit = 100_000;

/** An API method, as `docs-index.json` holds it. */
interface MethodEntry {
  endpoint: string;
  httpMethod: string;
  summary: string;
  description: string;
  /** The call in TypeScript, such as `client.accounts.create`. */
  qualified: string;
  /** The call and an example in each language. */
  perLanguage?: Record<string, { method?: string; example?: string }>;
}

/** The documentation search, ready to be offered as a tool. */
export interface DocsSearchTool {
  definition: Tool;
  call: (input: Record<string, unknown>) => CallToolResult;
}

/**
 * Loads the documentation and creates the tool that searches it.
 *
 * @param docsDirectory - a folder whose Markdown files are searched too.
 */
export async function createDocsSearchTool(docsDirectory?: string): Promise<DocsSearchTool> {
  const indexText = await readFile(join(bundledDocsDirectory, 'docs-index.json'), 'utf8');
  const methods = JSON.parse(indexText) as MethodEntry[];
  const readmes = await readMarkdownFiles(bundledDocsDirectory);
  const pages = docsDirectory === undefined ? [] : await readMarkdownFiles(docsDirectory);

  const readmeDocs = readmes.flatMap(({ path, content }) => {
    const language = basename(path, '.md');
    return splitSections(content).map((section) => toSectionDoc('README', section, language));
  });
  const pageDocs = pages.flatMap(({ path, content }) =>
    splitSections(content).map((section) => toSectionDoc(path, section)),
  );
  const index = new DocsSearchIndex([...methods.map(toMethodDoc), ...readmeDocs, ...pageDocs]);
  const languages = [
    ...new Set([
      ...methods.flatMap(({ perLanguage }) => Object.keys(perLanguage ?? {})),
      ...readmes.map(({ path }) => basename(path, '.md')),
    ]),
  ];

  return {
    definition: {
      name: 'search_docs',
      description: 'Searches the API documentation for the methods and guides that fit a task.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to look for, in plain words.' },
          language: {
            type: 'string',
            description: `The language to show signatures and examples in: ${languages.join(', ')}.`,
          },
        },
        required: ['query', 'language'],
      },
      annotations: { readOnlyHint: true },
    },
    call: ({ query, language }): CallToolResult => {
      if (typeof query !== 'string' || query.trim() === '') {
        return toErrorResult('The query is missing. Say what to look for.');
      }
      if (typeof language !== 'string' || !languages.includes(language)) {
        const given =
          typeof language === 'string' ? `Unknown language "${language}".` : 'The language is missing.';
        return toErrorResult(`${given} Use one of: ${languages.join(', ')}.`);
      }
      return { content: [{ type: 'text', text: renderResults(index.search(query, language), language) }] };
    },
  };
}

function toErrorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Writes the results as Markdown, and says so when some of them are left out. */
function renderResults(results: readonly Doc[], language: string): string {
  if (results.length === 0) {
    return 'Nothing in the documentation matches. Try fewer or more general words.';
  }
  const shown = results.slice(0, resultLimit).map((doc) => doc.render(language));
  const text = shown.join('\n\n');
  if (text.length > characterLimit) {
    // Cutting between the two halves of a character outside the basic plane would leave a broken one.
    const cut = text.slice(0, characterLimit).replace(/[\uD800-\uDBFF]$/u, '');
    return `${cut}\n\n[Cut at ${characterLimit} characters. Search for a method's name or for more specific words to see less.]`;
  }
  return results.length > resultLimit ?
      `${text}\n\n[The best ${resultLimit} of ${results.length} matches. Use more specific words to narrow the search.]`
    : text;
}

function toMethodDoc(method: MethodEntry): Doc {
  const { endpoint, httpMethod, summary, description, qualified, perLanguage = {} } = method;
  const calls = Object.values(perLanguage).flatMap((entry) => entry.method ?? []);
  return {
    name: [...new Set([qualified, ...calls])].join(' '),
    path: endpoint,
    text: `${summary}\n${description}`,
    render: (language): string => {
      const { method: call, example } = perLanguage[language] ?? {};
      const parts = [
        `## ${call ?? qualified}`,
        `\`${httpMethod.toUpperCase()} ${endpoint}\``,
        summary,
        description === summary ? '' : description,
        example === undefined ?
          `There is no ${language} example for this method.`
        : toCodeBlock(example, language === 'http' ? 'sh' : language),
      ];
      return parts.filter((part) => part !== '').join('\n\n');
    },
  };
}

/** Fences code with more backticks than the code itself has in a row. */
function toCodeBlock(code: string, language: string): string {
  const longestRun = Math.max(2, ...(code.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longestRun + 1);
  return `${fence}${language}\n${code.trimEnd()}\n${fence}`;
}

/** A heading of a Markdown page, with what follows it up to the next one. */
interface Section {
  heading: string;
  content: string;
}

function toSectionDoc(page: string, { heading, content }: Section, language?: string): Doc {
  return {
    name: heading,
    path: page,
    text: content,
    ...(language === undefined ? {} : { language }),
    render: () =>
      [`## ${page}${heading === '' ? '' : `: ${heading}`}`, content]
        .filter((part) => part !== '')
        .join('\n\n'),
  };
}

/** Splits a Markdown page at its headings, so that a search returns the part that matches. */
function splitSections(markdown: string): Section[] {
  const sections: Array<{ heading: string; lines: string[] }> = [{ heading: '', lines: [] }];
  let openFence: string | undefined;
  for (const line of markdown.split(/\r?\n/u)) {
    const fence = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (openFence === undefined) {
      openFence = fence;
    } else if (fence?.startsWith(openFence) === true) {
      openFence = undefined;
    }
    // A line that starts with # inside a code block is a comment, not a heading.
    const heading = openFence === undefined ? /^ {0,3}#{1,6}\s+(.*?)\s*#*$/u.exec(line)?.[1] : undefined;
    if (heading === undefined) {
      sections.at(-1)?.lines.push(line);
    } else {
      sections.push({ heading, lines: [] });
    }
  }
  return sections
    .map(({ heading, lines }) => ({ heading, content: lines.join('\n').trim() }))
    .filter(({ heading, content }) => heading !== '' || content !== '');
}

/** Reads the Markdown files of a folder and of the folders in it, in the order of their paths. */
async function readMarkdownFiles(directory: string): Promise<Array<{ path: string; content: string }>> {
  const paths = (await readdir(directory, { recursive: true }))
    .filter((path) => /\.(md|markdown)$/iu.test(path) && !path.split(sep).includes('node_modules'))
    .map((path) => path.split(sep).join('/'))
    .sort();
  return Promise.all(
    paths.map(async (path) => ({ path, content: await readFile(join(directory, path), 'utf8') })),
  );
}
