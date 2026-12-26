import { describe, expect, it } from 'vitest';

import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import { printReferencePage } from '../../runtime/lib/markdown.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const sdk = buildPetstoreSdkJson();
const routes = buildReferenceRoutes(sdk, '/api');
const toHref = (path: string): string => `/docs${path}/index.md`;

function print(path: string): string {
  const route = routes.find((candidate) => candidate.path === path);
  if (route === undefined) {
    throw new Error(`no route ${path}`);
  }
  return printReferencePage(sdk, route, '/api', toHref);
}

describe('printReferencePage', () => {
  it('prints a method page as Markdown with its snippets', () => {
    expect(print('/api/python/resources/pets/methods/create')).toBe(
      [
        '# pets: create (Python)',
        '',
        '`GET /pets`',
        '',
        'create summary',
        '',
        '## Signature',
        '',
        '```python',
        'client.call',
        '```',
        '',
        '## Example',
        '',
        '```python',
        '// python.default: (resource) pets > (method) create',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('prints curl and PowerShell snippets on the http page', () => {
    const text = print('/api/resources/pets/methods/list');
    expect(text).toContain('```bash\n// http.curl: (resource) pets > (method) list\n```');
    expect(text).not.toContain('## Signature');
  });

  it('lists a resource page with links to its methods and sub-resources', () => {
    expect(print('/api/typescript/resources/pets')).toBe(
      [
        '# pets (TypeScript)',
        '',
        '## Methods',
        '',
        '- [create](/docs/api/typescript/resources/pets/methods/create/index.md): create summary',
        '- [list](/docs/api/typescript/resources/pets/methods/list/index.md): list summary',
        '',
        '## Sub-resources',
        '',
        '- [toys](/docs/api/typescript/resources/pets/subresources/toys/index.md)',
        '',
      ].join('\n'),
    );
  });

  it('lists every resource on the overview', () => {
    const text = print('/api');
    expect(text.startsWith('# Petstore API reference (HTTP)\n')).toBe(true);
    expect(text).toContain('- [pets](/docs/api/resources/pets/index.md)');
    expect(text).toContain('- [store](/docs/api/resources/store/index.md)');
  });
});
