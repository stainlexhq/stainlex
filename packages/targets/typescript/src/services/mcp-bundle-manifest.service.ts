import { mcpServerPackageDirectory } from '@stainlex/sdk-model';
import { initialSdkVersion, type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { ICredentialOption } from '../interfaces/i-credential-option.js';
import type { IMcpbManifest, IMcpbUserConfigField } from '../interfaces/i-mcpb-manifest.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toJson } from './to-json.function.js';

/** The environment variable the server reads the path of its Deno binary from, when it has none of its own. */
const denoPathVariable = 'DENO_PATH';

/** What the host's installer says of the Deno path. */
const denoPathField: IMcpbUserConfigField = {
  type: 'file',
  title: 'Deno path',
  description:
    'The Deno binary that runs the code tool. Leave it empty to use the Deno installed with the server.',
  required: false,
  sensitive: false,
};

/**
 * Writes the MCPB bundle's `manifest.json` (F31, D197, M9 task 754).
 *
 * @remarks
 * The fields follow the public MCPB manifest specification, version 0.3 (`manifest_version`, `name`, `version`,
 * `description`, `author.name`, `server.{type,entry_point,mcp_config}`, and `user_config` with `type`, `title`,
 * `description`, `required` and `sensitive`). The server name comes from {@link McpNamingService}, so the bundle
 * is called what the client sees. Every credential variable is asked for once, whatever number of options reads it,
 * and the API's text is only ever a JSON value, which `JSON.stringify` escapes. The `build` script packs and signs
 * the bundle from this file.
 */
export class McpBundleManifestService implements IMcpServerFileBuilder {
  /**
   * @param mcpNamingService - names the server, and lists the credential options.
   */
  constructor(private readonly mcpNamingService: McpNamingService) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles(request: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const content = toJson(this.buildManifest(request));
    return Promise.resolve([{ path: `${mcpServerPackageDirectory}/manifest.json`, content }]);
  }

  /** Builds the manifest. */
  private buildManifest({ model }: IMcpServerFileRequest): IMcpbManifest {
    const sdkPackageName = requirePackageName(model, typescriptTarget);
    const credentialOptions = this.mcpNamingService
      .listCredentialOptions(model.client)
      .filter(
        ({ environmentVariable }, index, all) =>
          all.findIndex((other) => other.environmentVariable === environmentVariable) === index,
      );
    const variables = [
      ...credentialOptions.map(({ environmentVariable }) => environmentVariable),
      denoPathVariable,
    ];
    return {
      manifest_version: '0.3',
      name: this.mcpNamingService.toServerName(sdkPackageName),
      version: initialSdkVersion,
      description: `The MCP server for the ${model.client.className} API`,
      author: { name: model.client.className },
      server: {
        type: 'node',
        entry_point: 'dist/index.js',
        mcp_config: {
          command: 'node',
          args: [`\${__dirname}/dist/index.js`],
          env: Object.fromEntries(
            variables.map((variable) => [variable, `\${user_config.${variable}}`]),
          ),
        },
      },
      user_config: {
        ...Object.fromEntries(
          credentialOptions.map((option) => [
            option.environmentVariable,
            this.toCredentialField(option),
          ]),
        ),
        [denoPathVariable]: denoPathField,
      },
    };
  }

  /** Maps a credential option to what the installer asks: its name, its description, masked. */
  private toCredentialField(option: ICredentialOption): IMcpbUserConfigField {
    return {
      type: 'string',
      title: option.name,
      description: option.description ?? option.name,
      required: option.isRequired,
      sensitive: true,
    };
  }
}
