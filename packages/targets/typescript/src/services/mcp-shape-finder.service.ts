import {
  type IClientModel,
  type IMcpDockerPublishingModel,
  type IMethodModel,
  type ISdkModel,
  npmRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { type IUnwritableShape, toRowShape } from '@stainlex/writer-kit';

import {
  dockerImageNamePattern,
  dockerRegistryPattern,
  dockerRegistryPrefixPattern,
} from '../constants/docker-image-address.constant.js';
import { typeScriptMcpRefusalRows } from '../constants/typescript-mcp-refusal-rows.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpNamedTool } from '../interfaces/i-mcp-named-tool.js';
import type { ResourceLayoutService } from './resource-layout.service.js';

/** The key of the Docker image, where its refusals are located. */
const configKeyPath = 'targets.typescript.options.mcp_server.publish.docker';

/**
 * Finds what the generated MCP server cannot be written with although the SDK can (F31, M9 task 760).
 *
 * @remarks
 * An SDK without `mcp_server` is never judged. Only a `tool_name` the config sets is compared: what Stainless derives
 * for a method that sets none is UNCONFIRMED (`wiki/03-stainless-reference/targets/mcp.md`), and a derived name
 * nothing shows to a user must not stop a build.
 */
export class McpShapeFinderService {
  /**
   * @param resourceLayoutService - lists the resources and methods the SDK has.
   */
  constructor(private readonly resourceLayoutService: ResourceLayoutService) {}

  /**
   * Lists the shapes.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns one shape for a Docker image without a name that a registry takes, one per credential option no environment variable can fill, then one per exposed method whose tool
   *   name an earlier one has, each in the SDK's order; none without `mcp_server`.
   */
  listShapes(model: ISdkModel): readonly IUnwritableShape[] {
    return (model.typescriptTarget?.mcpServer ?? null) === null
      ? []
      : [
          ...this.listDockerShapes(model),
          ...this.listCredentialShapes(model.client),
          ...this.listToolNameShapes(model),
        ];
  }

  /** Refuses a Docker image without a name, or with one no registry takes, before the release that would push it. */
  private listDockerShapes(model: ISdkModel): IUnwritableShape[] {
    const docker = model.typescriptTarget?.mcpServer?.docker ?? null;
    if (docker === null) {
      return [];
    }
    if (this.isImageAddress(docker)) {
      return this.listEnvironmentShapes(model, docker);
    }
    return [
      toRowShape(typeScriptMcpRefusalRows.mcpDockerImageWithoutName, {
        description: 'mcp_server.publish.docker: an image without a name that a registry takes',
        specPointer: null,
        configKeyPath,
        mcpServerAdvice: `Set \`image_name: <owner>/<name>\` below \`${configKeyPath}\`, in small letters and without a tag, and there \`registry\` when it is not docker.io`,
      }),
    ];
  }

  /** Refuses an image whose login is in another environment than npm's token: the release doctor runs in one (R94). */
  private listEnvironmentShapes(
    { targetPackages }: ISdkModel,
    { releaseEnvironment }: IMcpDockerPublishingModel,
  ): IUnwritableShape[] {
    const npm = targetPackages
      .filter(({ target }) => target === typescriptTarget)
      .flatMap(({ registries }) => registries)
      .find(
        ({ authMethod, registry }) =>
          registry === npmRegistry && authMethod === RegistryAuthMethod.token,
      );
    if (npm === undefined || npm.releaseEnvironment === releaseEnvironment) {
      return [];
    }
    const [dockerName, npmName] = [releaseEnvironment, npm.releaseEnvironment].map((name) =>
      name === null ? 'none' : `\`${name}\``,
    );
    return [
      toRowShape(typeScriptMcpRefusalRows.mcpDockerReleaseEnvironment, {
        description:
          'mcp_server.publish.docker: a release environment that differs from that of publish.npm',
        specPointer: null,
        configKeyPath,
        mcpServerAdvice: `Docker's \`release_environment\` is ${dockerName ?? ''} and npm's is ${npmName ?? ''}: give both the same, or set \`codeflow.release_environment\` alone`,
      }),
    ];
  }

  /** Tells whether an image can be pushed under its name to its registry. */
  private isImageAddress({ imageName, registry }: IMcpDockerPublishingModel): boolean {
    return (
      imageName !== null &&
      dockerImageNamePattern.test(imageName) &&
      !dockerRegistryPrefixPattern.test(imageName) &&
      dockerRegistryPattern.test(registry)
    );
  }

  /** Refuses each credential that neither a variable nor a default can fill. */
  private listCredentialShapes(client: IClientModel): IUnwritableShape[] {
    return client.options
      .filter(
        ({ credentialRole, defaultValue, environmentVariable }) =>
          credentialRole !== null && environmentVariable === null && defaultValue === null,
      )
      .map(({ name }) => {
        const configKeyPath = `client_settings.opts.${name}`;
        const variable = `${client.environmentVariablePrefix}_${name.toUpperCase()}`;
        return toRowShape(typeScriptMcpRefusalRows.mcpCredentialWithoutEnvironmentVariable, {
          description: `client option ${name}: a credential with no environment variable`,
          specPointer: null,
          configKeyPath,
          userDetail: name,
          mcpServerAdvice: `Add \`read_env: ${variable}\` to \`${configKeyPath}\``,
        });
      });
  }

  /** Refuses each tool whose name an earlier one has, so that leaving it out keeps the first. */
  private listToolNameShapes(model: ISdkModel): IUnwritableShape[] {
    const tools = this.listNamedTools(model);
    return tools.flatMap(({ configKeyPath, name, toolName }, index) => {
      const first = tools.findIndex((tool) => tool.toolName === toolName);
      const holder = tools[first];
      return first === index || holder === undefined
        ? []
        : [
            toRowShape(typeScriptMcpRefusalRows.mcpToolNameCollision, {
              description: `method ${name}: its tool name ${toolName} is also the tool name of ${holder.name}`,
              specPointer: null,
              configKeyPath,
              subject: name,
              userDetail: toolName,
              mcpServerAdvice: `\`${holder.name}\` has that name too: set \`mcp: { tool_name: <another name> }\` on one of the two`,
            }),
          ];
    });
  }

  /** Lists the exposed methods that set a tool name, the client's own first, then each resource's. */
  private listNamedTools(model: ISdkModel): IMcpNamedTool[] {
    return [
      ...this.toNamedTools(model.client.methods, []),
      ...this.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ names, resource }) => this.toNamedTools(resource.methods, names)),
    ];
  }

  private toNamedTools(
    methods: readonly IMethodModel[],
    resourceNames: readonly string[],
  ): IMcpNamedTool[] {
    return this.resourceLayoutService
      .listWrittenMethods(methods)
      .flatMap(({ configKeyPath, mcp, name }) =>
        mcp.isExposed && mcp.toolName !== null
          ? [{ configKeyPath, name: [...resourceNames, name].join('.'), toolName: mcp.toolName }]
          : [],
      );
  }
}
