import { describe, expect, it } from 'vitest';

import type { ICliGoSdkOptionsConfig } from '../interfaces/i-cli-go-sdk-options-config.js';
import type { ICliHomebrewPublishConfig } from '../interfaces/i-cli-homebrew-publish-config.js';
import type { ICliPublishConfig } from '../interfaces/i-cli-publish-config.js';
import type { ICliTargetConfig } from '../interfaces/i-cli-target-config.js';
import type { IMcpCodeExecPermissionsConfig } from '../interfaces/i-mcp-code-exec-permissions-config.js';
import type { IMcpDockerPublishConfig } from '../interfaces/i-mcp-docker-publish-config.js';
import type { IMcpOAuthAuthorizationFlowConfig } from '../interfaces/i-mcp-oauth-authorization-flow-config.js';
import type { IMcpOAuthResourceMetadataConfig } from '../interfaces/i-mcp-oauth-resource-metadata-config.js';
import type { IMcpServerConfig } from '../interfaces/i-mcp-server-config.js';
import type { IMcpServerHostConfig } from '../interfaces/i-mcp-server-host-config.js';
import type { IMcpServerPublishConfig } from '../interfaces/i-mcp-server-publish-config.js';
import type { IMethodCliConfig } from '../interfaces/i-method-cli-config.js';
import type { IMethodMcpConfig } from '../interfaces/i-method-mcp-config.js';
import type { IResourceMcpConfig } from '../interfaces/i-resource-mcp-config.js';
import { resourceSchema } from './resources-config.schema.js';
import { targetsSchema } from './targets-config.schema.js';

interface ISchemaNode {
  properties?: Record<string, ISchemaNode>;
  additionalProperties?: boolean | ISchemaNode;
  anyOf?: ISchemaNode[];
}

/** Every member of a config interface, so the compiler rejects a missing or an extra one. */
type MemberList<T> = Record<keyof Required<T>, true>;

// The schema is `SchemaObject`, whose members are `any`; the walk needs them typed.
const targets = targetsSchema as ISchemaNode;
const resource = resourceSchema as ISchemaNode;

/**
 * Walks a dotted path of property names down the schema.
 *
 * @param root - the node to start from.
 * @param path - the property names, outermost first.
 * @returns the node the path names.
 */
function walk(root: ISchemaNode, path: readonly string[]): ISchemaNode {
  return path.reduce<ISchemaNode>((node, name) => {
    const child = node.properties?.[name];
    if (child === undefined) {
      throw new Error(`the schema has no property ${name}`);
    }
    return child;
  }, root);
}

/**
 * Lists a schema node's property names in sorted order.
 *
 * @param node - the schema node.
 * @returns the names.
 */
function propertyNames(node: ISchemaNode): string[] {
  return Object.keys(node.properties ?? {}).sort();
}

/**
 * Lists a member list's names in sorted order.
 *
 * @param members - the member list.
 * @returns the names.
 */
function memberNames(members: Readonly<Record<string, true>>): string[] {
  return Object.keys(members).sort();
}

// `enable_all_resources` comes from the F31 key set, not from the Stainless schema this spec walks.
const mcpServerMembers: MemberList<Omit<IMcpServerConfig, 'enable_all_resources'>> = {
  package_name: true,
  enable_code_tool: true,
  enable_docs_tool: true,
  enable_get_agentic_help_tool: true,
  generate_cloudflare_worker: true,
  instructions: true,
  oauth_resource_metadata: true,
  code_exec_permissions: true,
  oauth_authorization_flow: true,
  publish: true,
  host: true,
};
const resourceMetadataMembers: MemberList<IMcpOAuthResourceMetadataConfig> = {
  authorization_servers: true,
  scopes_supported: true,
};
const codeExecMembers: MemberList<IMcpCodeExecPermissionsConfig> = {
  allow_http_gets: true,
  allowed_methods: true,
  blocked_methods: true,
};
const authorizationFlowMembers: MemberList<IMcpOAuthAuthorizationFlowConfig> = {
  token_url: true,
  authorization_url: true,
  scopes: true,
};
const mcpPublishMembers: MemberList<IMcpServerPublishConfig> = {
  github: true,
  release: true,
  docker: true,
};
const dockerMembers: MemberList<IMcpDockerPublishConfig> = {
  image_name: true,
  registry: true,
  release_environment: true,
};
const hostMembers: MemberList<IMcpServerHostConfig> = { stainless: true };

const mcpServerPath = ['typescript', 'options', 'mcp_server'];

/**
 * The README keys every target's schema shares, typed on the targets whose README reads them
 * (`ITypeScriptTargetConfig`), not on the CLI target, which writes no README yet.
 */
const sharedReadmeKeys = new Set(['readme_title', 'screencast']);

const cliTargetMembers: MemberList<ICliTargetConfig> = {
  skip: true,
  production_repo: true,
  keep_files: true,
  publish: true,
  edition: true,
  binary_name: true,
  default_format: true,
  default_json_get_format: true,
  default_error_format: true,
  options: true,
};
const cliOptionsMembers: MemberList<ICliGoSdkOptionsConfig> = {
  go_module_path_override: true,
  go_sdk_package: true,
  go_sdk_version: true,
  go_language_version: true,
};
const cliPublishMembers: MemberList<ICliPublishConfig> = {
  github: true,
  release: true,
  release_environment: true,
  macos: true,
  homebrew: true,
};
const homebrewMembers: MemberList<ICliHomebrewPublishConfig> = {
  tap_repo: true,
  homepage: true,
  description: true,
};
const resourceMcpMembers: MemberList<IResourceMcpConfig> = { tags: true };
const methodMcpMembers: MemberList<IMethodMcpConfig> = {
  tags: true,
  tool_name: true,
  description: true,
};
const methodCliMembers: MemberList<IMethodCliConfig> = {
  enabled: true,
  filter: true,
  format: true,
};

/**
 * Finds the object form of a method entry: the shorthand-or-object node's object branch.
 *
 * @returns the method object's schema node.
 */
function methodObject(): ISchemaNode {
  const methods = walk(resource, ['methods']).additionalProperties;
  const objectForm =
    typeof methods === 'object' ? methods.anyOf?.find((node) => node.properties) : undefined;
  if (objectForm === undefined) {
    throw new Error('the schema has no method object form');
  }
  return objectForm;
}

describe('typed config coverage', () => {
  it.each([
    { path: [], members: mcpServerMembers },
    { path: ['oauth_resource_metadata'], members: resourceMetadataMembers },
    { path: ['code_exec_permissions'], members: codeExecMembers },
    { path: ['oauth_authorization_flow'], members: authorizationFlowMembers },
    { path: ['publish'], members: mcpPublishMembers },
    { path: ['publish', 'docker'], members: dockerMembers },
    { path: ['host'], members: hostMembers },
  ])('types every mcp_server property at $path', ({ path, members }) => {
    const node = walk(targets, [...mcpServerPath, ...path]);

    expect(memberNames(members)).toEqual(propertyNames(node));
  });

  it.each([
    { path: [], members: cliTargetMembers },
    { path: ['options'], members: cliOptionsMembers },
    { path: ['publish'], members: cliPublishMembers },
    { path: ['publish', 'homebrew'], members: homebrewMembers },
  ])('types every targets.cli property at $path', ({ path, members }) => {
    const node = walk(targets, ['cli', ...path]);
    const names = propertyNames(node).filter((name) => !sharedReadmeKeys.has(name));

    expect(memberNames(members)).toEqual(names);
  });

  it('types every resources.*.mcp property', () => {
    expect(memberNames(resourceMcpMembers)).toEqual(propertyNames(walk(resource, ['mcp'])));
  });

  it.each([
    { key: 'mcp', members: methodMcpMembers },
    { key: 'cli', members: methodCliMembers },
  ])('types every resources.*.methods.*.$key property', ({ key, members }) => {
    expect(memberNames(members)).toEqual(propertyNames(walk(methodObject(), [key])));
  });

  it('types mcp_server under targets.node with the same interface', () => {
    const node = walk(targets, ['node', 'options', 'mcp_server']);

    expect(memberNames(mcpServerMembers)).toEqual(propertyNames(node));
  });
});
