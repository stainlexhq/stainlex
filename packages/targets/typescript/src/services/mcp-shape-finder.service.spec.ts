import {
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  ModelNamingService,
  npmRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  defaultMcpServer,
  withCredentialOptions,
} from '../test-support/mcp-server.spec-support.js';
import {
  buildAcmeFixtureModel,
  createTypeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

/** What stops the generated MCP server but not the SDK (F31, M9 task 760), as the writer raises it. */

const mcpKinds = [
  UnwritableShapeKind.mcpToolNameCollision,
  UnwritableShapeKind.mcpCredentialWithoutEnvironmentVariable,
  UnwritableShapeKind.mcpDockerImageWithoutName,
  UnwritableShapeKind.mcpDockerReleaseEnvironment,
];
const writer = createTypeScriptWriter(new ModelNamingService());

let model: ISdkModel;
let retrieve: IMethodModel;
let create: IMethodModel;

/** Gives a method another name and a tool name, exposed or not. */
const withTool = (
  method: IMethodModel,
  name: string,
  toolName: string | null,
  isExposed = true,
): IMethodModel => ({
  ...method,
  name,
  configKeyPath: `resources.accounts.methods.${name}`,
  mcp: { ...method.mcp, toolName, isExposed },
});

/** Puts the methods in the `accounts` resource. */
const withMethods = (methods: readonly IMethodModel[]): ISdkModel => ({
  ...model,
  resources: model.resources.map((resource): IResourceModel => ({ ...resource, methods })),
});

/** Lists the MCP shapes of an SDK, with the server unless told otherwise. */
const listShapes = (
  sdkModel: ISdkModel,
  mcpServer: typeof defaultMcpServer | null = defaultMcpServer,
): readonly IUnwritableShape[] =>
  writer
    .findUnwritableShapes({
      ...sdkModel,
      typescriptTarget: { target: 'typescript', packageName: 'acme', mcpServer },
    })
    .filter(({ kind }) => mcpKinds.includes(kind));

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
  const [first, second] = model.resources[0]?.methods ?? [];
  if (first === undefined || second === undefined) {
    throw new Error('the fixture has no two methods');
  }
  [retrieve, create] = [first, second];
});

describe('two methods with one tool name', () => {
  it('refuses two methods with one tool name', () => {
    const shapes = listShapes(
      withMethods([
        withTool(retrieve, 'retrieve', 'account'),
        withTool(create, 'create', 'account'),
      ]),
    );

    expect(shapes).toEqual([
      {
        kind: UnwritableShapeKind.mcpToolNameCollision,
        specPointer: null,
        configKeyPath: 'resources.accounts.methods.create',
        owner: 'F31 (phase 3)',
        description:
          'method accounts.create: its tool name account is also the tool name of accounts.retrieve',
        subject: 'accounts.create',
        userPhrase: 'another method already has its tool name (`account`)',
        mcpServerAdvice:
          '`accounts.retrieve` has that name too: set `mcp: { tool_name: <another name> }` on one of the two',
      },
    ]);
  });

  it('keeps the first method and refuses every later one', () => {
    const shapes = listShapes(
      withMethods(['one', 'two', 'three'].map((name) => withTool(retrieve, name, 'account'))),
    );

    expect(shapes.map(({ subject }) => subject)).toEqual(['accounts.two', 'accounts.three']);
  });

  it.each([
    [
      'one of them is hidden',
      (): ISdkModel =>
        withMethods([withTool(retrieve, 'a', 'x'), withTool(create, 'b', 'x', false)]),
    ],
    [
      'neither sets a tool name',
      (): ISdkModel => withMethods([withTool(retrieve, 'a', null), withTool(create, 'b', null)]),
    ],
    [
      'the names differ',
      (): ISdkModel => withMethods([withTool(retrieve, 'a', 'x'), withTool(create, 'b', 'y')]),
    ],
  ])('accepts the methods when %s', (_case, build) => {
    expect(listShapes(build())).toEqual([]);
  });
});

describe('a Docker image released in another environment than npm (R94)', () => {
  /** Lists the kinds of what is refused for the two environments. */
  const listKinds = (
    authMethod: RegistryAuthMethod,
    npmEnvironment: string | null,
    dockerEnvironment: string | null,
  ): readonly string[] =>
    listShapes(
      {
        ...model,
        targetPackages: model.targetPackages.map((targetPackage) => ({
          ...targetPackage,
          registries: [{ registry: npmRegistry, authMethod, releaseEnvironment: npmEnvironment }],
        })),
      },
      {
        ...defaultMcpServer,
        docker: {
          imageName: 'acme/mcp',
          registry: 'docker.io',
          releaseEnvironment: dockerEnvironment,
        },
      },
    ).map(({ kind }) => kind);

  it('refuses it when npm has a token, whose secret the one doctor job checks too', () => {
    const { token, oidc } = RegistryAuthMethod;
    const refused = [UnwritableShapeKind.mcpDockerReleaseEnvironment];

    expect(listKinds(token, 'npm', 'docker')).toEqual(refused);
    expect(listKinds(token, null, 'docker')).toEqual(refused);
    expect(listKinds(token, 'release', 'release')).toEqual([]);
    expect(listKinds(oidc, 'npm', 'docker')).toEqual([]);
  });
});

describe('a Docker image without a name', () => {
  it('refuses it and shows how to give one', () => {
    const docker = { imageName: null, registry: 'docker.io', releaseEnvironment: null };

    expect(listShapes(model, { ...defaultMcpServer, docker })).toMatchObject([
      {
        kind: UnwritableShapeKind.mcpDockerImageWithoutName,
        configKeyPath: 'targets.typescript.options.mcp_server.publish.docker',
        userPhrase: 'its Docker image has no name that a registry takes',
        mcpServerAdvice:
          'Set `image_name: <owner>/<name>` below `targets.typescript.options.mcp_server.publish.docker`, in small letters and without a tag, and there `registry` when it is not docker.io',
      },
    ]);
    for (const imageName of [
      'Acme/MCP:latest',
      'acme/mcp:1',
      'ghcr.io/acme/mcp',
      'localhost/mcp',
      '',
    ]) {
      const named = { ...defaultMcpServer, docker: { ...docker, imageName } };
      expect(listShapes(model, named), imageName).toHaveLength(1);
    }
    const oddRegistry = { ...docker, imageName: 'acme/mcp', registry: 'https://ghcr.io' };
    expect(listShapes(model, { ...defaultMcpServer, docker: oddRegistry })).toHaveLength(1);
    expect(
      listShapes(model, { ...defaultMcpServer, docker: { ...docker, imageName: 'acme/mcp' } }),
    ).toEqual([]);
  });
});

describe('a credential no environment variable can fill', () => {
  /** The acme SDK with one credential option that has no `read_env`. */
  const withoutVariable = (defaultValue: string | null = null): ISdkModel => {
    const withOption = withCredentialOptions(model, [['api_token', 'UNUSED', null]]);
    const options = withOption.client.options.map((option) => ({
      ...option,
      environmentVariable: null,
      defaultValue,
    }));
    return {
      ...withOption,
      client: { ...withOption.client, options, environmentVariablePrefix: 'ACME' },
    };
  };

  it('refuses a credential option without read_env and shows how to add one', () => {
    expect(listShapes(withoutVariable())).toEqual([
      {
        kind: UnwritableShapeKind.mcpCredentialWithoutEnvironmentVariable,
        specPointer: null,
        configKeyPath: 'client_settings.opts.api_token',
        owner: 'F31 (phase 3)',
        description: 'client option api_token: a credential with no environment variable',
        subject: undefined,
        userPhrase: 'no environment variable can fill a credential (`api_token`)',
        mcpServerAdvice: 'Add `read_env: ACME_API_TOKEN` to `client_settings.opts.api_token`',
      },
    ]);
  });

  it('accepts one that has a variable, or a default', () => {
    expect(listShapes(withCredentialOptions(model, [['api_token', 'TOKEN', null]]))).toEqual([]);
    expect(listShapes(withoutVariable('public'))).toEqual([]);
  });

  it('raises neither row without mcp_server', () => {
    expect(listShapes(withoutVariable(), null)).toEqual([]);
    expect(
      listShapes(
        withMethods([withTool(retrieve, 'a', 'account'), withTool(create, 'b', 'account')]),
        null,
      ),
    ).toEqual([]);
  });
});
