import {
  type IMcpCodePermissionsModel,
  type IMethodModel,
  type ISdkModel,
  mcpServerPackageDirectory,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IMcpMethodPermissions } from '../interfaces/i-mcp-method-permissions.js';
import type { IMcpSdkMethod } from '../interfaces/i-mcp-sdk-method.js';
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
 * - **Which.** Every method the SDK has, less those `mcp: false` hides, on the method or on a resource above it
 *   (`IMethodModel.mcp.isExposed`, D198).
 * - **Names.** As the SDK spells them, because a pattern's match is looked for in submitted code (E-11). That a
 *   config's patterns match this spelling, not the config's own snake_case, is UNCONFIRMED: Stainless documents
 *   only "dotted SDK method names, such as `users.messages.list`", which is the same in both.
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
    const content = `import type { MethodPermissions, SdkMethod } from './methods-resolver';

/** Every SDK method the code tool knows, in the order the SDK declares them. */
export const sdkMethods: readonly SdkMethod[] = ${JSON.stringify(this.listMethods(model), null, 2)};

/** What the server allows unless its flags say otherwise. */
export const configuredPermissions: MethodPermissions = ${JSON.stringify(
      this.toPermissions(mcpServer.codePermissions),
      null,
      2,
    )};
`;
    return Promise.resolve([{ path: `${mcpServerPackageDirectory}/src/methods.ts`, content }]);
  }

  /** Lists the client's own exposed methods, then each resource's, depth first in declaration order. */
  private listMethods(model: ISdkModel): IMcpSdkMethod[] {
    return [
      ...this.toSdkMethods(model.client.methods, [], model),
      ...this.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ resource, propertyPath }) =>
          this.toSdkMethods(resource.methods, propertyPath, model),
        ),
    ];
  }

  /** Describes one resource's exposed methods. */
  private toSdkMethods(
    methods: readonly IMethodModel[],
    propertyPath: readonly string[],
    model: ISdkModel,
  ): IMcpSdkMethod[] {
    return this.resourceLayoutService
      .listWrittenMethods(methods)
      .filter(({ mcp }) => mcp.isExposed)
      .map((method) => {
        const methodName = this.typeScriptNamingService.toCamelCase(method.name, model.casing);
        const name = [...propertyPath, methodName].join('.');
        return {
          callName: `${clientVariable}.${name}`,
          name,
          httpMethod: method.httpMethod,
          httpPath: method.path,
        };
      });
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
