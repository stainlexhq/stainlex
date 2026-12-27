import {
  HttpMethod,
  type IMcpCodePermissionsModel,
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  mcpServerPackageDirectory,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { findWrittenWebSocketMethod } from '../constants/web-socket-method.constant.js';
import type { IMcpMethodPermissions } from '../interfaces/i-mcp-method-permissions.js';
import type { IMcpMethodEntry } from '../interfaces/i-mcp-method-entry.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The variable the code tool hands the SDK's client to submitted code in (M9 design appendix E-10). */
const clientVariable = 'client';

/**
 * Writes `src/methods.ts`: the SDK methods the generated MCP server's code tool knows, and the permissions the
 * config gives it (F31, M9 task 743; M9 design appendix E-12).
 *
 * @remarks
 * - **Which.** Every method the SDK has. One that `mcp: false` hides, on the method or on a resource above it, is
 *   listed as not exposed (`IMethodModel.mcp.isExposed`, D198): left out, a call to it would look like one the
 *   server knows nothing about, and nothing could refuse it by name (R49). A WebSocket method is listed the same
 *   way, because submitted code reaches the API over HTTP requests alone (D195).
 * - **Names.** As the SDK spells them, `accountHolders.list`, which is what permission patterns match. The pinned
 *   Stainless servers match the same spelling (coingecko-typescript `packages/mcp-server/src/methods.ts@463588d`).
 * - **Permissions.** `code_exec_permissions` as written, for the server's flags to override (`mcp.md`). What they
 *   resolve to is `methods-resolver.ts`'s, a template.
 */
export class McpMethodsFileService implements IMcpServerFileBuilder {
  /**
   * @param resourceLayoutService - lists the resources and methods the SDK has.
   * @param typeScriptNamingService - cases the method names.
   */
  constructor(
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const content = `import type { MethodPermissions, McpMethod } from './methods-resolver';

/** Every method of the SDK, in the order the SDK declares them, those hidden from the code tool included. */
export const mcpMethods: readonly McpMethod[] = ${JSON.stringify(this.listMethods(model), null, 2)};

/** What the server allows unless its flags say otherwise. */
export const configuredPermissions: MethodPermissions = ${JSON.stringify(
      this.toPermissions(mcpServer.codePermissions),
      null,
      2,
    )};
`;
    return Promise.resolve([{ path: `${mcpServerPackageDirectory}/src/methods.ts`, content }]);
  }

  /** Lists the client's own methods, then each resource's, depth first in declaration order. */
  private listMethods(model: ISdkModel): IMcpMethodEntry[] {
    return [
      ...this.toMethodEntries(model.client.methods, [], model),
      ...this.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ resource, propertyPath }) => [
          ...this.toMethodEntries(resource.methods, propertyPath, model),
          ...this.toWebSocketEntries(resource, propertyPath, model),
        ]),
    ];
  }

  /** Describes one resource's HTTP methods. */
  private toMethodEntries(
    methods: readonly IMethodModel[],
    propertyPath: readonly string[],
    model: ISdkModel,
  ): IMcpMethodEntry[] {
    return this.resourceLayoutService.listWrittenMethods(methods).map((method) => ({
      ...this.toMethodName(method.name, propertyPath, model),
      httpMethod: method.httpMethod,
      httpPath: method.path,
      isExposed: method.mcp.isExposed,
    }));
  }

  /** Describes a resource's WebSocket method, when the SDK has one: a GET that opens the socket. */
  private toWebSocketEntries(
    resource: IResourceModel,
    propertyPath: readonly string[],
    model: ISdkModel,
  ): IMcpMethodEntry[] {
    const method = findWrittenWebSocketMethod(resource);
    return method === null
      ? []
      : [
          {
            ...this.toMethodName(method.name, propertyPath, model),
            httpMethod: HttpMethod.get,
            httpPath: method.path,
            isExposed: false,
          },
        ];
  }

  /** Names a method as the SDK does, with and without the client. */
  private toMethodName(
    configName: string,
    propertyPath: readonly string[],
    model: ISdkModel,
  ): Pick<IMcpMethodEntry, 'callName' | 'name'> {
    const methodName = this.typeScriptNamingService.toCamelCase(configName, model.casing);
    const name = [...propertyPath, methodName].join('.');
    return { callName: `${clientVariable}.${name}`, name };
  }

  /** Leaves out each permission the config does not set, so the resolver sees it as unset. */
  private toPermissions({
    isHttpGetAllowed,
    allowedMethodPatterns,
    blockedMethodPatterns,
  }: IMcpCodePermissionsModel): IMcpMethodPermissions {
    return {
      ...(isHttpGetAllowed === null ? {} : { allowHttpGets: isHttpGetAllowed }),
      ...(allowedMethodPatterns === null ? {} : { allowedMethods: allowedMethodPatterns }),
      ...(blockedMethodPatterns.length === 0 ? {} : { blockedMethods: blockedMethodPatterns }),
    };
  }
}
