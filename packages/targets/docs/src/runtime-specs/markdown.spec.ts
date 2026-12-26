import { describe, expect, it } from 'vitest';

import type { IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import { printReferencePage } from '../../runtime/lib/markdown.js';
import {
  buildPetstoreSdkJson,
  buildTwinScope,
} from '../test-support/docs-sdk-json.spec-support.js';

const sdk = buildPetstoreSdkJson();
const routes = buildReferenceRoutes(sdk, '/api');

function print(path: string): string {
  const route = routes.find((candidate) => candidate.path === path);
  if (route === undefined) {
    throw new Error(`no route ${path}`);
  }
  return printReferencePage(route, buildTwinScope(sdk, route.language));
}

const createPath = '(resource) pets > (method) create';
const petPath = '(resource) pets > (model) pet';

/** The petstore with declarations in Python and HTTP, a model, and an example response. */
function buildDeclaredSdkJson(): IDocsSdkJson {
  const { pets, ...others } = sdk.resources;
  if (pets === undefined) {
    throw new Error('the petstore fixture has no pets');
  }
  const declarations: IDocsSdkJson['decls'][string] = {
    [createPath]: { paramsChildren: ['body'], responseChildren: ['response'] },
    body: { ident: 'body', typeText: 'object', optional: false, children: ['name', 'kind'] },
    name: {
      ident: 'name',
      typeText: 'string',
      optional: false,
      docstring: 'The *name*.\n# Not a heading',
      constraints: { minLength: 1 },
    },
    kind: {
      ident: 'kind',
      typeText: 'string',
      optional: true,
      nullable: true,
      deprecated: 'Use tag.',
      childrenParentSchema: 'enum',
      children: ['cat'],
    },
    cat: { typeText: '"cat"' },
    response: { typeText: 'Pet', modelPath: petPath, children: ['name'] },
    [`${petPath} > (schema)`]: { ident: 'Pet', children: ['name'] },
  };
  const model = { name: 'pet', title: 'Pet', stainlessPath: petPath };
  return {
    ...sdk,
    resources: { ...others, pets: { ...pets, models: { pet: model } } },
    decls: { ...sdk.decls, python: declarations, http: declarations },
    snippetResponses: {
      http: {
        [createPath]: {
          default: [],
          'custom:Known': [{ status: 201, contentType: 'application/json', content: '{}' }],
        },
      },
    },
  };
}

describe('the trees and examples of a Markdown twin (M20 task 1572)', () => {
  const declared = buildDeclaredSdkJson();
  const printDeclared = (path: string): string => {
    const route = routes.find((candidate) => candidate.path === path);
    return route === undefined
      ? ''
      : printReferencePage(route, buildTwinScope(declared, route.language));
  };

  it.each([
    ['', 'http'],
    ['/python', 'python'],
  ])('prints what the page under /api%s shows', (prefix) => {
    const text = printDeclared(`/api${prefix}/resources/pets/methods/create`);
    expect(text).toContain(
      [
        '## Parameters',
        '',
        '- **`body`** `object` (required)',
        '  - **`name`** `string` (required): The \\*name\\*. # Not a heading · Constraints: `minLength: 1`',
        '  - **`kind`** `string` (optional, nullable, deprecated): Deprecated: Use tag. · Values: `"cat"`',
        '',
        '## Returns',
        '',
        `- [\`Pet\`](/docs/api${prefix}/resources/pets/index.md#model-pet)`,
        '  - **`name`** `string`: The \\*name\\*. # Not a heading · Constraints: `minLength: 1`',
        '',
      ].join('\n'),
    );
    expect(text).toContain(
      [
        '## Example response',
        '',
        '### Known',
        '',
        'Status `201`, `application/json`',
        '',
        '```json',
        '{}',
        '```',
      ].join('\n'),
    );
  });

  it('prints the models of a resource with their fields', () => {
    expect(printDeclared('/api/resources/pets')).toContain(
      ['## Models', '', '### Pet', '', '- **`Pet`**', '  - **`name`** `string`'].join('\n'),
    );
  });
});

/** The petstore with `create` deprecated as the spec says it: `true`, or a message. */
function deprecateCreate(deprecated: true | string): IDocsSdkJson {
  const { pets, ...others } = sdk.resources;
  const create = pets?.methods.create;
  if (pets === undefined || create === undefined) {
    throw new Error('the petstore fixture has no pets.create');
  }
  const methods = { ...pets.methods, create: { ...create, deprecated } };
  return { ...sdk, resources: { pets: { ...pets, methods }, ...others } };
}

describe('the Markdown twin of a deprecated method', () => {
  const printDeprecated = (deprecated: true | string, path: string): string => {
    const route = routes.find((candidate) => candidate.path === path);
    return route === undefined
      ? ''
      : printReferencePage(route, buildTwinScope(deprecateCreate(deprecated), route.language));
  };

  it.each([
    [true, '**Deprecated.**'],
    ['Use *adopt*.\n# Not a heading', '**Deprecated.** Use \\*adopt\\*. # Not a heading'],
  ] as const)('says so after the endpoint: %j', (deprecated, line) => {
    expect(printDeprecated(deprecated, '/api/python/resources/pets/methods/create')).toContain(
      `\`GET /pets\`\n\n${line}\n\ncreate summary\n`,
    );
  });

  it('is marked in the list of its resource, and no other method is', () => {
    const text = printDeprecated(true, '/api/resources/pets');

    expect(text).toContain('/methods/create/index.md) (deprecated): create summary\n');
    expect(text.match(/deprecated/gu)).toHaveLength(1);
  });
});

describe('the Markdown twin of an SDK overview', () => {
  const metadata = {
    python: { package_title: 'petstore', install: 'pip install petstore', errorClassNames: {} },
    typescript: { package_title: 'petstore', install: '', errorClassNames: {} },
  };
  const printOverview = (path: string): string => {
    const route = routes.find((candidate) => candidate.path === path);
    return route === undefined
      ? ''
      : printReferencePage(route, buildTwinScope({ ...sdk, metadata }, route.language));
  };

  it('has the install command of its page', () => {
    expect(printOverview('/api/python')).toContain(
      '(Python)\n\n## Installation\n\n```bash\npip install petstore\n```\n\n## Resources\n',
    );
  });

  it.each(['/api', '/api/typescript'])('has no such section without one: %s', (path) => {
    expect(printOverview(path)).toContain(')\n\n## Resources\n');
  });
});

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
