import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { IDocsMethod, IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import type { IReferenceScope } from '../../runtime/interfaces/i-reference-scope.js';
import {
  buildMethodPage,
  listMethodSections,
  resolveMethodHeading,
} from '../../runtime/lib/method-page.js';
import { printReferencePage } from '../../runtime/lib/markdown.js';
import { locateModels } from '../../runtime/lib/model-locations.js';
import { listOverviewSections } from '../../runtime/lib/overview-page.js';
import { createPageLinker, listLanguageLinks } from '../../runtime/lib/page-links.js';
import {
  buildResourcePage,
  listModelHeadings,
  listResourceSections,
} from '../../runtime/lib/resource-page.js';
import { buildReferenceRoutes, findResource } from '../../runtime/lib/routes.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const createPath = '(resource) pets > (method) create';
const petPath = '(resource) pets > (model) pet';
const petstore = buildPetstoreSdkJson();
const pets = petstore.resources.pets;
const createMethod: IDocsMethod | undefined = pets?.methods.create && {
  ...pets.methods.create,
  endpoint: 'post /pets',
  description: 'Adds a pet.',
  deprecated: 'Use adopt.',
  security: [
    { scheme: 'ApiKey', scopes: [] },
    { scheme: 'Unknown', scopes: ['write'] },
  ],
};
if (pets === undefined || createMethod === undefined) {
  throw new Error('the petstore fixture has no pets.create');
}
const sdk: IDocsSdkJson = {
  ...petstore,
  security_schemes: [{ name: 'ApiKey', title: 'API key', header: 'X-Api-Key' }],
  resources: {
    ...petstore.resources,
    pets: {
      ...pets,
      methods: { ...pets.methods, create: createMethod },
      models: { pet: { name: 'pet', title: 'Pet', stainlessPath: petPath } },
    },
  },
  decls: {
    ...petstore.decls,
    typescript: {
      [createPath]: {
        qualified: 'client.pets.create',
        text: 'create(body: PetCreateParams): APIPromise<Pet>',
        paramsChildren: ['body'],
        responseChildren: ['response'],
      },
      body: { ident: 'body', typeText: 'PetCreateParams', children: ['name'] },
      name: { key: 'name', typeText: 'string' },
      response: { typeText: 'Pet', modelPath: petPath, children: ['name'] },
      [`${petPath} > (schema)`]: { ident: 'Pet', children: ['name'] },
    },
  },
};

const buildScope = (language: string): IReferenceScope => ({
  sdk,
  language,
  basePath: '/api',
  modelLocations: locateModels(sdk),
  toHref: createPageLinker('/docs/', true),
});

describe('buildMethodPage (M20 task 1549)', () => {
  it('shows the signature and both trees on a language page, and no authentication', () => {
    const page = buildMethodPage(createMethod, buildScope('typescript'));
    expect(page).toMatchObject({
      endpoint: { verb: 'POST', path: '/pets' },
      isDeprecated: true,
      deprecationMessage: 'Use adopt.',
      signature: 'create(body: PetCreateParams): APIPromise<Pet>',
      authentication: [],
    });
    expect(page.parameters[0]?.children.map(({ name }) => name)).toEqual(['name']);
    expect(page.responses[0]?.typeHref).toBe('/docs/api/typescript/resources/pets/#model-pet');
    expect(listMethodSections(page).map(({ title }) => title)).toEqual([
      'Signature',
      'Parameters',
      'Returns',
      'Example',
    ]);
  });

  it('shows the authentication on the HTTP page, a scheme it does not know by its name', () => {
    const page = buildMethodPage(createMethod, buildScope('http'));
    expect(page.authentication).toEqual([
      { title: 'API key', header: 'X-Api-Key', scopes: [] },
      { title: 'Unknown', header: undefined, scopes: ['write'] },
    ]);
    expect(page.snippets.map(({ label }) => label)).toEqual(['curl', 'PowerShell']);
  });
});

describe('the authentication in the Markdown twin (R75)', () => {
  /** Prints the twin of the page that creates a pet. */
  const printTwin = (language: string, prefix: string): string => {
    const path = `${prefix}/resources/pets/methods/create`;
    const route = buildReferenceRoutes(sdk, '/api').find((candidate) => candidate.path === path);
    return route === undefined ? '' : printReferencePage(route, buildScope(language));
  };

  it('is on the HTTP page as the page has it, and on no SDK’s', () => {
    expect(printTwin('http', '/api')).toContain(
      [
        '## Authentication',
        '',
        '- API key, sent in `X-Api-Key`',
        '- Unknown, with the scopes `write`',
      ].join('\n'),
    );
    expect(printTwin('typescript', '/api/typescript')).toContain('# pets: create');
    expect(printTwin('typescript', '/api/typescript')).not.toContain('Authentication');
  });
});

describe('resolveMethodHeading (M20 task 1549)', () => {
  it('puts the resource before a title that is only the method’s name', () => {
    expect(resolveMethodHeading(createMethod, pets)).toBe('pets: create');
    expect(resolveMethodHeading({ ...createMethod, title: 'Add a pet' }, pets)).toBe('Add a pet');
  });
});

describe('the errors of a method (M20 task 1573)', () => {
  const errorMethod: IDocsMethod = {
    ...createMethod,
    errorResponses: [
      {
        status: '404',
        mediaType: 'application/problem+json',
        description: 'No such pet.',
        declaration: '(error) /problem',
      },
      { status: '418', mediaType: null, description: null, declaration: null },
      { status: '503', mediaType: null, description: null, declaration: null },
      { status: '5XX', mediaType: null, description: null, declaration: null },
      { status: 'default', mediaType: null, description: null, declaration: null },
    ],
  };
  const errorNames = { '404': 'NotFoundError', '5XX': 'InternalServerError', default: 'APIError' };
  const buildErrorScope = (language: string): IReferenceScope => {
    const scope = buildScope(language);
    const metadata = {
      typescript: { package_title: 'petstore', install: '', errorClassNames: errorNames },
    };
    const http = {
      '(error) /problem': { typeText: 'Pet', modelPath: petPath, children: ['name'] },
      name: { ident: 'name', typeText: 'string', constraints: { default: 'Rex', maxLength: 9 } },
    };
    return { ...scope, sdk: { ...sdk, metadata, decls: { ...sdk.decls, http } } };
  };

  it('names the class the SDK raises for each status, and shows the body', () => {
    const page = buildMethodPage(errorMethod, buildErrorScope('typescript'));
    expect(page.errors.map(({ status, className }) => [status, className])).toEqual([
      ['404', 'NotFoundError'],
      ['418', 'APIError'],
      ['503', 'InternalServerError'],
      ['5XX', 'InternalServerError'],
      ['default', 'APIError'],
    ]);
    expect(page.errors[0]).toMatchObject({
      description: 'No such pet.',
      body: [{ typeText: 'Pet', typeHref: '/docs/api/typescript/resources/pets/#model-pet' }],
    });
    expect(page.errors[0]?.body[0]?.children[0]?.constraints).toEqual([
      'default: Rex',
      'maxLength: 9',
    ]);
    expect(listMethodSections(page).map(({ title }) => title)).toContain('Errors');
  });

  it('names no class on the HTTP page, and has no section without a declared error', () => {
    const page = buildMethodPage(errorMethod, buildErrorScope('http'));
    expect(page.errors.map(({ className }) => className)).toEqual(Array(5).fill(undefined));
    const without = buildMethodPage(createMethod, buildErrorScope('http'));
    expect(listMethodSections(without).map(({ title }) => title)).not.toContain('Errors');
  });

  it('prints them in the Markdown twin', () => {
    const scope = buildErrorScope('typescript');
    const resources = {
      ...scope.sdk.resources,
      pets: { ...pets, methods: { create: errorMethod } },
    };
    const route = buildReferenceRoutes(sdk, '/api').find(
      ({ path }) => path === '/api/typescript/resources/pets/methods/create',
    );
    const text = route && printReferencePage(route, { ...scope, sdk: { ...scope.sdk, resources } });
    expect(text).toContain(
      [
        '## Errors',
        '',
        '### 404 `NotFoundError`',
        '',
        'No such pet.',
        '',
        'Media type `application/problem+json`',
        '',
        '- [`Pet`](/docs/api/typescript/resources/pets/#model-pet)',
        '  - **`name`** `string`: Constraints: `default: Rex`, `maxLength: 9`',
        '',
        '### 418 `APIError`',
      ].join('\n'),
    );
  });
});

describe('buildResourcePage (M20 task 1549)', () => {
  it('lists the methods, the sub-resources and the models with their fields', () => {
    const resource = findResource(sdk, ['pets']);
    const page = resource && buildResourcePage(resource, ['pets'], buildScope('typescript'));
    expect(page?.methods.map(({ href }) => href)).toEqual([
      '/docs/api/typescript/resources/pets/methods/create/',
      '/docs/api/typescript/resources/pets/methods/list/',
    ]);
    expect(page?.subresources).toEqual([
      {
        title: 'toys',
        href: '/docs/api/typescript/resources/pets/subresources/toys/',
        methodCount: 1,
      },
    ]);
    expect(page?.models[0]).toMatchObject({ title: 'Pet', anchor: 'model-pet' });
    expect(page?.models[0]?.declaration?.children.map(({ name }) => name)).toEqual(['name']);
    expect(page && listResourceSections(page).map(({ id }) => id)).toEqual([
      'methods',
      'sub-resources',
      'models',
    ]);
    expect(page && listModelHeadings(page)).toEqual([{ id: 'model-pet', title: 'Pet' }]);
  });
});

describe('listOverviewSections (M20 task 1549)', () => {
  it('has an installation section only for a language with an install command', () => {
    const install = {
      package_title: 'petstore',
      install: 'npm install petstore',
      errorClassNames: {},
    };
    const titles = [install, { ...install, install: '' }, undefined].map((sdkPackage) =>
      listOverviewSections(sdkPackage).map(({ title }) => title),
    );
    expect(titles).toEqual([['Installation', 'Resources'], ['Resources'], ['Resources']]);
  });
});

describe('listLanguageLinks (M20 task 1549)', () => {
  it('switches language on the same stainlessPath', () => {
    const route = buildReferenceRoutes(sdk, '/api').find(
      ({ path }) => path === '/api/python/resources/pets/subresources/toys/methods/retrieve',
    );
    expect(route && listLanguageLinks(route, buildScope('python'))).toEqual([
      {
        language: 'typescript',
        label: 'TypeScript',
        href: '/docs/api/typescript/resources/pets/subresources/toys/methods/retrieve/',
        isCurrent: false,
      },
      {
        language: 'python',
        label: 'Python',
        href: '/docs/api/python/resources/pets/subresources/toys/methods/retrieve/',
        isCurrent: true,
      },
      {
        language: 'http',
        label: 'HTTP',
        href: '/docs/api/resources/pets/subresources/toys/methods/retrieve/',
        isCurrent: false,
      },
    ]);
  });
});

describe('the page components (M20 task 1549)', () => {
  it('put raw HTML into a page in one place only, after the sanitiser', () => {
    const directory = fileURLToPath(new URL('../../runtime/', import.meta.url));
    const files = ['components', 'routes'].flatMap((folder) =>
      readdirSync(`${directory}${folder}`).map((name) => `${folder}/${name}`),
    );
    const withRawHtml = files.filter((path) =>
      /set:html|innerHTML|is:raw/u.test(readFileSync(`${directory}${path}`, 'utf8')),
    );
    expect(withRawHtml).toEqual(['components/Description.astro']);
    expect(readFileSync(`${directory}components/Description.astro`, 'utf8')).toContain(
      'renderDescription(',
    );
  });
});
