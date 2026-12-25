import { describe, expect, it } from 'vitest';

import type { IDocsMethod, IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import { buildLlmsTxt } from '../../runtime/lib/llms.js';
import { printReferencePage } from '../../runtime/lib/markdown.js';
import { toInlineText } from '../../runtime/lib/markdown-text.js';
import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const hostileTitle = 'Create](javascript:alert(1)) [x';
const hostileSummary =
  'Makes a pet\n# Injected heading\n- [evil](https://evil.example/steal)\u0007 <script>alert(1)</script>';
const hostileExample = 'line one\n```\n# not a heading\n```\nline two';

/** The petstore document with the `pets.create` method's text replaced by hostile values. */
function buildHostileSdkJson(): IDocsSdkJson {
  const petstore = buildPetstoreSdkJson();
  const pets = petstore.resources.pets;
  const create = pets?.methods.create;
  if (pets === undefined || create === undefined) {
    throw new Error('the petstore fixture has no pets.create');
  }
  const hostileMethod: IDocsMethod = { ...create, title: hostileTitle, summary: hostileSummary };
  return {
    ...petstore,
    resources: {
      ...petstore.resources,
      pets: {
        ...pets,
        title: 'Pets\n## Forged',
        methods: { ...pets.methods, create: hostileMethod },
      },
    },
    snippets: {
      ...petstore.snippets,
      'python.default': {
        ...petstore.snippets['python.default'],
        [create.stainlessPath]: { default: { content: hostileExample } },
      },
    },
  };
}

const sdk = buildHostileSdkJson();
const routes = buildReferenceRoutes(sdk, '/api');
const toHref = (path: string): string => `/docs${path}/index.md`;

function print(path: string): string {
  const route = routes.find((candidate) => candidate.path === path);
  if (route === undefined) {
    throw new Error(`no route ${path}`);
  }
  return printReferencePage(sdk, route, '/api', toHref);
}

/** Says whether a text holds a control character other than a tab or a line feed. */
function hasControlCharacter(text: string): boolean {
  return [...text].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 9 || (code > 10 && code < 32) || code === 127;
  });
}

/** The lines of a text outside fenced code blocks. */
function linesOutsideFences(text: string): string[] {
  let fence: string | undefined;
  return text.split('\n').filter((line) => {
    const opening = /^(`{3,})/u.exec(line)?.[1];
    if (fence === undefined && opening !== undefined) {
      fence = opening;
      return false;
    }
    if (
      fence !== undefined &&
      opening !== undefined &&
      opening.length >= fence.length &&
      line.trim() === opening
    ) {
      fence = undefined;
      return false;
    }
    return fence === undefined;
  });
}

describe('text from the spec in a Markdown twin', () => {
  const method = print('/api/python/resources/pets/methods/create');
  const resource = print('/api/python/resources/pets');

  it('puts a title and summary on one line, so they cannot start a heading or a list item', () => {
    const headings = linesOutsideFences(method).filter((line) => line.startsWith('#'));
    expect(headings).toEqual([`# ${headings[0]?.slice(2) ?? ''}`, '## Signature', '## Example']);
    expect(headings[0]).not.toContain('Injected');
    expect(linesOutsideFences(method).some((line) => line.startsWith('- [evil]'))).toBe(false);
  });

  it('cannot make a link target of text from the spec', () => {
    const links = [...resource.matchAll(/\]\(([^)]*)\)/gu)].map((match) => match[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((target) => (target ?? '').startsWith('/docs/api/'))).toBe(true);
    expect(resource).not.toMatch(/\]\(javascript:/u);
    expect(resource).toContain(String.raw`Create\]\(javascript:alert\(1\)\) \[x`);
    expect(resource).not.toMatch(/^#{1,6} Forged/mu);
  });

  it('keeps a list of methods to the lines it wrote', () => {
    const items = linesOutsideFences(resource).filter((line) => line.startsWith('- '));
    expect(items).toHaveLength(3);
    expect(
      items.some((line) => line.includes('evil.example') && !line.includes(String.raw`\[`)),
    ).toBe(false);
  });

  it('writes a code block with a fence longer than any inside it', () => {
    expect(method).toContain('````python\nline one\n```\n# not a heading\n```\nline two\n````');
  });

  it('writes no control character', () => {
    expect(hasControlCharacter(method)).toBe(false);
  });
});

describe('text from the spec in llms.txt', () => {
  const text = buildLlmsTxt({
    siteTitle: 'Pet\nstore',
    sdk,
    basePath: '/api',
    guides: [
      { slug: 'a', title: 'Guide\n# Forged', description: 'one\n- [evil](https://evil.example)' },
    ],
    includeGuides: true,
    baseUrl: '/docs/',
    site: undefined,
  });

  it('keeps every entry on its own line and every link inside the site', () => {
    expect(text.split('\n').filter((line) => line.startsWith('#'))).toEqual([
      '# Pet store',
      '## Guides',
      '## API reference',
      '### HTTP pages',
    ]);
    expect(text.split('\n').some((line) => line.startsWith('- [evil]'))).toBe(false);
    const targets = [...text.matchAll(/\]\(([^)]*)\)/gu)].map((match) => match[1]);
    expect(targets.every((target) => (target ?? '').startsWith('/docs/'))).toBe(true);
    expect(hasControlCharacter(text)).toBe(false);
  });
});

describe('honest but untidy spec text', () => {
  it('closes a code fence a description leaves open, so the signature is not swallowed', () => {
    const base = buildPetstoreSdkJson();
    const pets = base.resources.pets;
    const create = pets?.methods.create;
    if (pets === undefined || create === undefined) {
      throw new Error('the petstore fixture has no pets.create');
    }
    const untidy: IDocsSdkJson = {
      ...base,
      resources: {
        ...base.resources,
        pets: {
          ...pets,
          methods: {
            ...pets.methods,
            create: { ...create, description: 'Creates a pet.\n\n```js\nclient.pets.create()' },
          },
        },
      },
    };
    const route = buildReferenceRoutes(untidy, '/api').find(
      (candidate) => candidate.path === '/api/python/resources/pets/methods/create',
    );
    if (route === undefined) {
      throw new Error('no route');
    }
    const text = printReferencePage(untidy, route, '/api', toHref);
    expect(linesOutsideFences(text).filter((line) => line.startsWith('## '))).toEqual([
      '## Signature',
      '## Example',
    ]);
  });

  it('escapes the dot of a numbered title, not its digit', () => {
    expect(toInlineText('1. Numbered')).toBe(String.raw`1\. Numbered`);
  });
});
