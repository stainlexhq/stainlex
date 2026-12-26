import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  ILanguageProfile,
  ISdkJson,
  ISdkJsonDeclarationRequest,
  ISdkJsonDeclarationWriter,
  ISdkJsonResource,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';
import { createSdkJsonModule } from '../sdk-json.module.js';
import { buildSdkJsonFixtureModel, createFixtureSnippetSources } from './sdk-json.spec-support.js';

/**
 * docs-ui's own parser of a `stainlessPath`, copied from docs-platform
 * `packages/docs-ui/src/routing.ts:61-62@5ae2b1f` (MIT, E-16), anchored here so a key that only
 * contains a match fails.
 */
const stainlessPathPattern =
  /^(\(resource\) (?<resource>[^\s]+))( > (\(method\) (?<method>[^\s]+)|\(model\) (?<model>[^\s]+))?)?$/;

const { sdkJsonService } = createSdkJsonModule();
const readmes = {
  typescript: '# Acme TypeScript API Library\n',
  python: '# Acme Python API library\n',
};
let model: ISdkModel;
let sources: ISdkJsonSnippetSource[];
let sdkJson: ISdkJson;

beforeAll(async () => {
  model = await buildSdkJsonFixtureModel();
  sources = createFixtureSnippetSources();
  sdkJson = sdkJsonService.build(model, sources, readmes);
});

/** Lists every node's `stainlessPath`, resources, methods and models, depth first. */
function listNodePaths(resources: Readonly<Record<string, ISdkJsonResource>>): string[] {
  return Object.values(resources).flatMap((resource) => [
    resource.stainlessPath,
    ...Object.values(resource.methods).map(({ stainlessPath }) => stainlessPath),
    ...Object.values(resource.models).map(({ stainlessPath }) => stainlessPath),
    ...listNodePaths(resource.subresources),
  ]);
}

/** Gives a profile that answers as the given one, with a declaration writer added. */
function withDeclarationWriter(
  profile: ILanguageProfile,
  declarationWriter: ISdkJsonDeclarationWriter | undefined,
): ILanguageProfile {
  return new Proxy(profile, {
    get: (target, property, receiver): unknown =>
      property === 'declarationWriter'
        ? declarationWriter
        : (Reflect.get(target, property, receiver) as unknown),
  });
}

describe('SdkJsonService (M8 task 718)', () => {
  it('keys every snippet by a stainlessPath the docs UI parses', () => {
    const snippetPaths = Object.values(sdkJson.snippets).flatMap((byPath) => Object.keys(byPath));
    const nodePaths = listNodePaths(sdkJson.resources);
    expect(snippetPaths.length).toBeGreaterThan(0);
    for (const path of [...snippetPaths, ...nodePaths]) {
      expect(path).toMatch(stainlessPathPattern);
    }
    expect(new Set(snippetPaths).size).toBeLessThanOrEqual(nodePaths.length);
    for (const path of snippetPaths) {
      expect(nodePaths).toContain(path);
    }
    expect(stainlessPathPattern.exec(snippetPaths[0] ?? '')?.groups).toMatchObject({
      resource: '$client',
      method: 'health',
    });
    expect(Object.keys(sdkJson.snippets['http.curl'] ?? {})).toContain(
      '(resource) accounts.cards > (method) list',
    );
  });

  it('lists every configured language and http in docs.languages', () => {
    expect(sdkJson.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(sdkJson.snippets)).toEqual([
      'typescript.default',
      'python.default',
      'http.curl',
      'http.powershell',
    ]);
    expect(Object.keys(sdkJson.metadata)).toEqual(['typescript', 'python']);
    const typescriptProfile = sources[0]?.languageProfile;
    expect(sdkJson.metadata.typescript).toEqual({
      repo_url: null,
      code_url: null,
      package_title: 'acme',
      version: '0.0.1',
      install: 'npm install acme',
      errorClassNames: typescriptProfile?.errorClassNames,
    });
    expect(typescriptProfile?.errorClassNames).toMatchObject({ '404': 'NotFoundError' });
    expect(sdkJson.readme).toEqual(readmes);
  });

  it('writes the same bytes on two runs', () => {
    const first = sdkJsonService.serialize(sdkJsonService.build(model, sources, readmes));
    const second = sdkJsonService.serialize(
      sdkJsonService.build(model, createFixtureSnippetSources(), readmes),
    );
    expect(second).toBe(first);
    expect(first.endsWith('}\n')).toBe(true);
    expect(first.includes('\r')).toBe(false);
  });

  it('keeps resources in model order', () => {
    expect(Object.keys(sdkJson.resources)).toEqual([
      '$client',
      'accounts',
      'internal_tools',
      '$shared',
    ]);
    expect(sdkJson.resources.$client?.subresources).toEqual({});
    const accounts = sdkJson.resources.accounts;
    expect(Object.keys(accounts?.methods ?? {})).toEqual(['retrieve', 'create']);
    expect(Object.keys(accounts?.subresources ?? {})).toEqual(['cards']);
    expect(accounts?.methods.create).toEqual({
      kind: 'http_method',
      name: 'create',
      title: 'Create an account',
      stainlessPath: '(resource) accounts > (method) create',
      configRef: 'resources.accounts.methods.create',
      oasRef: '/paths/~1accounts/post',
      httpMethod: 'post',
      endpoint: 'post /accounts',
      summary: 'Create an account',
      description: null,
      deprecated: true,
      security: [{ scheme: 'BearerAuth', scopes: [] }],
      errorResponses: [],
    });
    expect(accounts?.models).toEqual({
      account: {
        kind: 'model',
        name: 'account',
        title: 'Account',
        stainlessPath: '(resource) accounts > (model) account',
        isImplicit: false,
        oasRef: '/components/schemas/Account',
      },
    });
  });

  it('writes subresources: {} on a resource whose every method is document: false', () => {
    expect(sdkJson.resources.internal_tools).toMatchObject({
      methods: {},
      models: {},
      subresources: {},
    });
  });

  it('adds $shared for shared models', () => {
    expect(sdkJson.resources.$shared).toEqual({
      kind: 'resource',
      name: '$shared',
      title: 'Shared',
      stainlessPath: '(resource) $shared',
      configRef: 'resources.$shared',
      methods: {},
      models: {
        error_body: {
          kind: 'model',
          name: 'error_body',
          title: 'ErrorBody',
          stainlessPath: '(resource) $shared > (model) error_body',
          isImplicit: false,
          oasRef: '/components/schemas/ErrorBody',
        },
      },
      subresources: {},
    });
  });

  it('writes decls only for a profile with a declaration writer', () => {
    const requests: ISdkJsonDeclarationRequest[] = [];
    const declarationWriter: ISdkJsonDeclarationWriter = {
      writeDeclarations: (request) => {
        requests.push(request);
        return [{ kind: 'stub', stainlessPath: '(resource) accounts' }];
      },
    };
    const [typescript, python] = sources;
    if (typescript === undefined || python === undefined) {
      throw new Error('the fixture has two sources');
    }
    const targetModel = { ...model, organizationName: 'copy' };
    const declaring = {
      ...typescript,
      languageProfile: withDeclarationWriter(typescript.languageProfile, declarationWriter),
      targetModel,
    };
    const bare = {
      ...python,
      languageProfile: withDeclarationWriter(python.languageProfile, undefined),
    };
    const { decls } = sdkJsonService.build(model, [declaring, bare], readmes);
    const { http, ...sdkDecls } = decls;
    expect(Object.keys(http ?? {})).toContain('(resource) accounts > (method) create');
    expect(sdkDecls).toEqual({
      typescript: {
        '(resource) accounts': { kind: 'stub', stainlessPath: '(resource) accounts' },
      },
      python: {},
    });
    const [request] = requests;
    expect(request?.model).toBe(targetModel);
    expect(request?.methods.map(({ stainlessPath }) => stainlessPath)).toEqual([
      '(resource) $client > (method) health',
      '(resource) accounts > (method) retrieve',
      '(resource) accounts > (method) create',
      '(resource) accounts.cards > (method) list',
    ]);
    expect(request?.models.map(({ stainlessPath }) => stainlessPath)).toEqual([
      '(resource) accounts > (model) account',
      '(resource) $shared > (model) error_body',
    ]);
  });

  it("writes the fixture's SDKJSON", () => {
    expect(sdkJsonService.serialize(sdkJson)).toMatchSnapshot();
  });
});
