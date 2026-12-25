import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, parse } from 'node:path';

import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';

import { readDocsFolder } from './docs-folder';
import { type Doc, DocsSearchIndex } from './docs-search-index';

/** Where this server's own documentation is: `docs-index.json`, and a README per language in `readmes/`. */
const bundledDocsDirectory = join(__dirname, '..', 'src');

/** The most results one search returns. */
const resultLimit = 10;

/** The most characters of results one search returns, so that an answer fits in a model's context. */
const characterLimit = 100_000;

/** The languages a search can ask for. An SDK has examples in some of them. */
const inputLanguages = [
  'http',
  'typescript',
  'javascript',
  'python',
  'go',
  'java',
  'kotlin',
  'ruby',
  'php',
  'csharp',
  'terraform',
  'cli',
  'sql',
];

/** How much a search returns about each method. */
const inputDetails = ['default', 'verbose'];

/** What a code block is marked with, where that is not the language's own name. */
const codeBlockNames: Record<string, string> = { http: 'sh', cli: 'sh' };

/** An API method, as `docs-index.json` holds it. */
interface MethodEntry {
  endpoint: string;
  httpMethod: string;
  summary: string;
  description: string;
  /** The call in TypeScript, such as `client.accounts.create`. */
  qualified: string;
  /** The parameters, one declaration each. */
  params?: string[];
  /** The type of the response. */
  response?: string;
  perLanguage?: Record<string, LanguageEntry>;
}

/** What the index holds about a method in one language. */
interface LanguageEntry {
  /** The call. */
  method?: string;
  /** The example to show first. */
  example?: string;
  /** More examples, each with a name. */
  examples?: Array<{ name: string; content: string }>;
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
  const readmes = await readBundledReadmes();
  const pages = docsDirectory === undefined ? [] : await readDocsFolder(docsDirectory);

  const readmeDocs = readmes.flatMap(({ language, content }) =>
    splitSections(content).map((section) => toSectionDoc('README', section, language)),
  );
  const pageDocs = pages.flatMap(({ path, content }) =>
    splitSections(content).map((section) => toSectionDoc(path, section)),
  );
  const index = new DocsSearchIndex([...methods.map(toMethodDoc), ...readmeDocs, ...pageDocs]);
  const exampleLanguages = [...new Set(methods.flatMap(listExampleLanguages))];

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
            enum: inputLanguages,
            description: `The language of the signatures and examples. This API has examples in: ${exampleLanguages.join(', ')}.`,
          },
          detail: {
            type: 'string',
            enum: inputDetails,
            description:
              'How much to return: the short form of each method, or with "verbose" its parameters, response and every example too.',
          },
        },
        required: ['query', 'language'],
      },
      annotations: { readOnlyHint: true },
    },
    call: ({ query, language, detail = 'default' }): CallToolResult => {
      if (typeof query !== 'string' || query.trim() === '') {
        return toErrorResult('The query is missing. Say what to look for.');
      }
      if (typeof language !== 'string' || !inputLanguages.includes(language)) {
        return toErrorResult(
          `The language is missing or not known. Use one of: ${inputLanguages.join(', ')}.`,
        );
      }
      if (typeof detail !== 'string' || !inputDetails.includes(detail)) {
        return toErrorResult(`The detail is not known. Use one of: ${inputDetails.join(', ')}.`);
      }
      // The TypeScript SDK is the JavaScript one too.
      const docsLanguage = language === 'javascript' ? 'typescript' : language;
      const results = index.search(query, docsLanguage);
      const text = renderResults(results, docsLanguage, detail === 'verbose');
      return { content: [{ type: 'text', text }] };
    },
  };
}

function toErrorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Writes the results as Markdown, and says so when some of them are left out. */
function renderResults(results: readonly Doc[], language: string, isVerbose: boolean): string {
  if (results.length === 0) {
    return 'Nothing in the documentation matches. Try fewer or more general words.';
  }
  const shown = results.slice(0, resultLimit).map((doc) => doc.render(language, isVerbose));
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
    render: (language, isVerbose): string => {
      const { method: call, example, examples = [] } = perLanguage[language] ?? {};
      const parts = [
        `## ${call ?? qualified}`,
        `\`${httpMethod.toUpperCase()} ${endpoint}\``,
        summary,
        description === summary ? '' : description,
        isVerbose ? renderTypes(method) : '',
        example === undefined ? renderMissingExample(method, language) : toCodeBlock(example, language),
        ...(isVerbose ? examples : []).map(
          ({ name, content }) => `### Example: ${name}\n\n${toCodeBlock(content, language)}`,
        ),
      ];
      return parts.filter((part) => part !== '').join('\n\n');
    },
  };
}

/** Writes a method's parameters and response, as far as the index has them. */
function renderTypes({ params = [], response }: MethodEntry): string {
  const parts = [
    ...(params.length === 0 ? [] : [`### Parameters\n\n${toCodeBlock(params.join('\n'), 'typescript')}`]),
    ...(response === undefined ? [] : [`### Response\n\n${toCodeBlock(response, 'typescript')}`]),
  ];
  return parts.join('\n\n');
}

function renderMissingExample(method: MethodEntry, language: string): string {
  const languages = listExampleLanguages(method);
  return languages.length === 0 ?
      'There is no example for this method.'
    : `There is no ${language} example for this method. There are examples in: ${languages.join(', ')}.`;
}

function listExampleLanguages({ perLanguage = {} }: MethodEntry): string[] {
  return Object.keys(perLanguage).filter((language) => perLanguage[language]?.example !== undefined);
}

/** Fences code with more backticks than the code itself has in a row. */
function toCodeBlock(code: string, language: string): string {
  const longestRun = Math.max(2, ...(code.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longestRun + 1);
  return `${fence}${codeBlockNames[language] ?? language}\n${code.trimEnd()}\n${fence}`;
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

/** Reads the README written with this server for each language, in the order of their names. */
async function readBundledReadmes(): Promise<Array<{ language: string; content: string }>> {
  const directory = join(bundledDocsDirectory, 'readmes');
  if (!existsSync(directory)) {
    return [];
  }
  const names = (await readdir(directory)).sort();
  return Promise.all(
    names.map(async (name) => ({
      language: parse(name).name,
      content: await readFile(join(directory, name), 'utf8'),
    })),
  );
}
