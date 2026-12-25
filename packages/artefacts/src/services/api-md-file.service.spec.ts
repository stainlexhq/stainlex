import { SpecPointerService } from '@stainlex/openapi';
import {
  type IMethodModel,
  type IMethodStreamingModel,
  type IModelDefinition,
  type IResourceModel,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  ModelNamingService,
  PrimitiveKind,
  ResponseKind,
  StreamFormat,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { ILanguageProfile, IWrittenResource } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createStubLanguageProfile } from '../../../writer-kit/src/services/language-profile.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';

const acmeFixture = await loadAcmeFixture();

const [acmeAccounts] = acmeFixture.model.resources;
const acmeAccountModel = acmeFixture.model.models[0];
const acmeRetrieve = acmeAccounts?.methods.find(({ name }) => name === 'retrieve');
if (acmeAccounts === undefined || acmeAccountModel === undefined || acmeRetrieve === undefined) {
  throw new Error('the acme fixture lost its accounts resource');
}

/** The resource every case starts from: acme's `accounts`, renamed `models`, `retrieve` rebound. */
const modelsResource: IResourceModel = {
  ...acmeAccounts,
  name: 'models',
  methods: [{ ...acmeRetrieve, path: '/v1/models/{model_id}' }],
};

/**
 * Builds a model whose only resource is the given one.
 *
 * @param resource - the resource.
 * @param models - the declared models.
 */
function modelWith(
  resource: IResourceModel,
  models: readonly IModelDefinition[] = acmeFixture.model.models,
): ISdkModel {
  return { ...acmeFixture.model, resources: [resource], models };
}

const { apiMdFileService } = createArtefactsModule(
  createTypeScriptWriter(new ModelNamingService()).languageProfile,
  new SpecPointerService(),
);

/**
 * Narrows a value the fixture is known to hold.
 *
 * @param value - the value.
 */
function assertDefined<T>(value: T | null | undefined): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error('the acme fixture lost a value');
  }
}

describe('ApiMdFileService', () => {
  it('models lists retrieve with get /v1/models/{model_id}', () => {
    const { content, path } = apiMdFileService.build(modelWith(modelsResource));

    expect(path).toBe('api.md');
    expect(content).toContain(
      '- <code title="get /v1/models/{model_id}">client.models.<a href="./src/resources/models.ts">retrieve</a>(accountID) -> Account</code>',
    );
  });

  it('a document: false method is absent', () => {
    const hidden: IMethodModel = { ...acmeRetrieve, name: 'secret', isDocumented: false };
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, methods: [...modelsResource.methods, hidden] }),
    );

    expect(content).toContain('retrieve</a>');
    expect(content).not.toContain('secret');
  });

  it('a document: false resource is absent', () => {
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, isDocumented: false }),
    );

    expect(content).not.toContain('client.models.');
    expect(content).not.toContain('# Models');
  });

  it('the type list precedes the method list', () => {
    const { content } = apiMdFileService.build(modelWith(modelsResource));

    expect(content.indexOf('Types:')).toBeGreaterThan(-1);
    expect(content.indexOf('Types:')).toBeLessThan(content.indexOf('Methods:'));
  });

  it('Types lists both sides of a model with a params counterpart', () => {
    const resourcePath = ['models'];
    const params: IModelDefinition = { ...acmeAccountModel, name: 'AccountParam', resourcePath };
    const both: IModelDefinition = {
      ...acmeAccountModel,
      resourcePath,
      paramsModelName: 'AccountParam',
    };
    const { content } = apiMdFileService.build(modelWith(modelsResource, [both, params]));

    expect(content).toContain('<a href="./src/resources/models.ts">Account</a>');
    expect(content).toContain('<a href="./src/resources/models.ts">AccountParam</a>');
  });

  it('nests a sub-resource one heading deeper, in its own file', () => {
    const cards: IResourceModel = { ...modelsResource, name: 'cards', subresources: [] };
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, subresources: [cards] }),
    );

    expect(content).toContain('\n# Models\n');
    expect(content).toContain('\n## Cards\n');
    expect(content).toContain('client.models.cards.<a href="./src/resources/models/cards.ts">');
  });

  it('lists a written webhook method with its event type', () => {
    const unwrap: IWebhookUnwrapMethodModel = {
      name: 'unwrap',
      event: {
        kind: TypeReferenceKind.model,
        name: 'Account',
        isNullable: false,
        isEmptyObject: false,
      },
      discriminator: null,
      key: null,
      description: null,
      summary: null,
      deprecation: null,
      excludedTargets: [],
      cli: { isEnabled: true },
      configKeyPath: 'resources.models.methods.unwrap',
      eventSpecPointers: [],
    };
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, methods: [], webhookUnwrapMethods: [unwrap] }),
    );

    expect(content).toContain('ModelsUnwrapEvent</a></code>');
    expect(content).toContain(
      '- <code>client.models.<a href="./src/resources/models.ts">unwrap</a>(body) -> ModelsUnwrapEvent</code>',
    );
  });

  it('a document: false resource hides its sub-resources and keeps its siblings', () => {
    const cards: IResourceModel = { ...modelsResource, name: 'cards', subresources: [] };
    const sibling: IResourceModel = {
      ...modelsResource,
      name: 'plans',
      methods: modelsResource.methods,
    };
    const hidden: IResourceModel = {
      ...modelsResource,
      isDocumented: false,
      subresources: [cards],
    };
    const { content } = apiMdFileService.build({
      ...acmeFixture.model,
      resources: [hidden, sibling],
    });

    expect(content).not.toContain('Cards');
    expect(content).not.toContain('client.models');
    expect(content).toContain('client.plans.<a href="./src/resources/plans.ts">retrieve</a>');
  });

  it('a dual-mode method shows its non-streaming response, a stream-only method its stream', () => {
    const { responseType } = acmeRetrieve;
    assertDefined(responseType);
    const streaming: IMethodStreamingModel = {
      isConfigured: false,
      format: StreamFormat.sse,
      paramDiscriminator: 'stream',
      paramsBaseName: null,
      eventType: responseType,
      eventTypeName: 'AccountEvent',
      excludedTargets: [],
    };
    const dualMode: IMethodModel = { ...acmeRetrieve, name: 'create', streaming };
    const streamOnly: IMethodModel = {
      ...acmeRetrieve,
      name: 'watch',
      streaming: { ...streaming, paramDiscriminator: null },
    };
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, methods: [dualMode, streamOnly] }),
    );

    expect(content).toContain('create</a>(accountID) -> Account</code>');
    expect(content).toContain('watch</a>(accountID) -> Stream<AccountEvent></code>');
  });

  it('an event stream with no streaming block lists its string event type and shows `string` (H5, hypeman-ts api.md:48,58@22f83f9d)', () => {
    const logs: IMethodModel = {
      ...acmeRetrieve,
      name: 'logs',
      responseKind: ResponseKind.binary,
      responseType: null,
      responseTypeName: null,
      streaming: null,
      unconfiguredEventStream: {
        isConfigured: false,
        format: StreamFormat.sse,
        paramDiscriminator: null,
        paramsBaseName: null,
        eventType: {
          kind: TypeReferenceKind.primitive,
          primitive: PrimitiveKind.string,
          format: null,
          constraints: null,
          isNullable: false,
          isRecursionCut: false,
        },
        eventTypeName: 'ModelLogsResponse',
        excludedTargets: [],
      },
    };
    const { content } = apiMdFileService.build(modelWith({ ...modelsResource, methods: [logs] }));

    expect(content).toContain('>ModelLogsResponse</a></code>');
    expect(content).toContain('logs</a>(accountID) -> string</code>');
  });

  it('a paginated method shows its page alias', () => {
    const { responseType } = acmeRetrieve;
    assertDefined(responseType);
    const list: IMethodModel = {
      ...acmeRetrieve,
      name: 'list',
      pagination: {
        schemeName: 'cursor_page',
        itemType: responseType,
        itemName: 'Account',
        hasPageAlias: true,
      },
    };
    const { content } = apiMdFileService.build(modelWith({ ...modelsResource, methods: [list] }));

    expect(content).toContain('list</a>(accountID) -> AccountsCursorPage</code>');
  });

  it('a method with no response body shows void', () => {
    const remove: IMethodModel = {
      ...acmeRetrieve,
      name: 'delete',
      responseType: null,
      responseKind: ResponseKind.none,
    };
    const { content } = apiMdFileService.build(modelWith({ ...modelsResource, methods: [remove] }));

    expect(content).toContain('delete</a>(accountID) -> void</code>');
  });

  it('an alias lists its target response type once', () => {
    const target: IMethodModel = { ...acmeRetrieve, responseTypeName: 'AccountGetResponse' };
    const alias: IMethodModel = { ...target, name: 'fetch', aliasOf: 'retrieve' };
    const { content } = apiMdFileService.build(
      modelWith({ ...modelsResource, methods: [target, alias] }),
    );

    expect(content.split('>AccountGetResponse</a>')).toHaveLength(2);
  });

  it('lists a models-only Shared group before the resources, and the client methods first', () => {
    const shared: IModelDefinition = { ...acmeAccountModel, resourcePath: ['$shared'] };
    const { content } = apiMdFileService.build({
      ...modelWith(modelsResource, [shared]),
      client: { ...acmeFixture.model.client, methods: [acmeRetrieve] },
    });

    expect(content.indexOf('# Shared')).toBeGreaterThan(-1);
    expect(content.indexOf('# Shared')).toBeLessThan(content.indexOf('# Models'));
    expect(
      content.indexOf('client.<a href="./src/resources/top-level.ts">retrieve</a>'),
    ).toBeLessThan(content.indexOf('# Shared'));
  });
});

describe('ApiMdFileService, models-only groups in resource order (task 481)', () => {
  /** A profile that lists groups in resource order and writes the given resource locations. */
  function buildWithWritten(names: readonly string[]): string {
    const profile: ILanguageProfile = {
      ...createStubLanguageProfile('stub'),
      listsModelOnlyGroupsInResourceOrder: true,
      listWrittenResources: (): IWrittenResource[] => [
        {
          resource: modelsResource,
          names,
          className: 'Models',
          propertyPath: names,
          filePath: 'models',
        },
      ],
    };
    const { apiMdFileService: service } = createArtefactsModule(profile, new SpecPointerService());
    return service.build(modelWith(modelsResource)).content;
  }

  it('places a written resource the resource tree reaches', () => {
    expect(buildWithWritten(['models'])).toContain('# models');
  });

  it('throws, as an internal guard, for a written resource the resource tree does not reach, rather than leaving it out', () => {
    expect(() => buildWithWritten(['elsewhere'])).toThrow(
      'api.md places no group for the written resource elsewhere, which the resource tree lacks',
    );
  });
});

describe('ApiMdFileService, TypeScript models-only groups in resource order (follow-up 481-U)', () => {
  it('lists a models-only sub-resource where its resource stands, `$shared` still first (isaacus-typescript api.md:55-57@3c85fd30)', () => {
    const models = { ...modelsResource, name: 'models' };
    const ilgs: IResourceModel = {
      ...modelsResource,
      name: 'ilgs',
      methods: [],
      subresources: [{ ...modelsResource, name: 'v1', methods: [], subresources: [] }],
    };
    const shared: IModelDefinition = {
      ...acmeAccountModel,
      name: 'Shared',
      resourcePath: ['$shared'],
    };
    const document: IModelDefinition = {
      ...acmeAccountModel,
      name: 'Document',
      resourcePath: ['ilgs', 'v1'],
    };
    const { content } = apiMdFileService.build({
      ...acmeFixture.model,
      resources: [models, ilgs],
      models: [{ ...acmeAccountModel, resourcePath: ['models'] }, shared, document],
    });

    const headings = content.split('\n').filter((line) => line.startsWith('#'));
    expect(headings).toEqual(['# Acme', '# Shared', '# Models', '# Ilgs', '## V1']);
  });
});
