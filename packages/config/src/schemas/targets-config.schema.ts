import type { SchemaObject } from 'ajv';

import {
  choice,
  either,
  flag,
  group,
  headerMap,
  text,
  textList,
} from '../constants/schema-fragments.constant.js';
import {
  outputFormats,
  environmentKey,
  publish,
  target,
  publishOption,
} from '../constants/target-schema-fragments.constant.js';
import { terraformDataSourceSchema, terraformTimeoutsSchema } from './resources-config.schema.js';

const browserSchema: SchemaObject = group('Whether the SDK may run in browsers.', {
  state: choice(['allow', 'disallow', 'dangerous_allow'], 'Whether browsers are allowed.'),
  message: text('The error thrown when a disallowed browser uses the SDK.'),
  headers: headerMap('Headers sent on requests made from browsers.'),
});

const mcpServerSchema: SchemaObject = either(['boolean', 'object'], 'Generates an MCP server.', {
  properties: {
    package_name: text('The name of the MCP package.'),
    enable_code_tool: flag('The code-execution tool, which runs model-written TypeScript.'),
    enable_docs_tool: flag('The SDK docs-search tool.'),
    enable_get_agentic_help_tool: flag('Deprecated: the tool was removed.'),
    generate_cloudflare_worker: flag('Emits a Cloudflare Worker serving a remote MCP server.'),
    instructions: text('Instructions sent to the client when the server starts.'),
    oauth_resource_metadata: group('OAuth metadata advertised over Streamable HTTP.', {
      authorization_servers: textList('The advertised authorization servers.'),
      scopes_supported: textList('The advertised scopes.'),
    }),
    code_exec_permissions: group('Which methods the code tool may call (UNCONFIRMED).', {
      allow_http_gets: flag('Allows every GET-backed method.'),
      allowed_methods: textList('Regular expressions of the methods to allow.'),
      blocked_methods: textList('Regular expressions of the methods to block after allows.'),
    }),
    oauth_authorization_flow: group('OAuth for pre-registered apps (UNCONFIRMED).', {
      token_url: text('The token endpoint.'),
      authorization_url: text('The authorization endpoint.'),
      scopes: textList('The scopes requested.'),
    }),
    publish: publish({
      docker: either(['boolean', 'string', 'object'], 'Docker image publishing.', {
        properties: {
          image_name: text('The image name, such as myorg/my-api-mcp.'),
          registry: text('The registry to push to.'),
          release_environment: environmentKey,
        },
      }),
    }),
    host: group('Deprecated: hosting moved to a dashboard toggle.', {
      stainless: flag('Deprecated: published the server to Stainless hosting.'),
    }),
  },
});

const typescriptTarget: SchemaObject = {
  ...target('The TypeScript SDK.', {
    package_name: text('The npm package name and import.'),
    publish: publish({
      npm: publishOption(['boolean', 'object'], 'Publishes to npm.', {
        auth_method: choice(['access-token', 'oidc'], 'How the npm publish authenticates.'),
        release_environment: environmentKey,
      }),
      jsr: publishOption(['boolean', 'object'], 'Publishes to JSR.', {
        package_name: text('The JSR package name.'),
        use_access_token: flag('Uses an access token instead of OIDC.'),
        release_environment: environmentKey,
      }),
    }),
    options: group('TypeScript options.', {
      browser: browserSchema,
      node_migration: group('The node-to-typescript migration guide.', {
        previous_version: text('The version string the guide migrates from.'),
        migrated_version: text('The version string the guide migrates to.'),
      }),
      enable_treeshaking: flag('Lets users import a subset of resources for smaller bundles.'),
      package_manager: choice(
        ['pnpm', 'yarn', 'npm'],
        'The package manager that builds the SDK; npm is UNCONFIRMED (the reference lists pnpm and yarn; only a docs comment shows npm).',
      ),
      mcp_server: mcpServerSchema,
    }),
  }),
  if: { properties: { skip: { const: true } }, required: ['skip'] },
  else: { required: ['package_name'] },
};

/**
 * The deprecated `node` target, read as `typescript` (F21). Its `package_name` is required unless it
 * is skipped, as `typescript`'s is, so a missing one is `Config/SchemaViolation` rather than a
 * target that cannot be written (M2-Q34; the reference marks it required).
 */
const nodeTarget: SchemaObject = {
  ...target('The deprecated node target; use typescript.', {
    package_name: text('The npm package name.'),
    publish: publish({ npm: flag('Publishes to npm.') }),
    options: group('Node options.', { browser: browserSchema, mcp_server: mcpServerSchema }),
  }),
  if: { properties: { skip: { const: true } }, required: ['skip'] },
  else: { required: ['package_name'] },
};

const pythonTarget: SchemaObject = target('The Python SDK.', {
  package_name: text('The import name.'),
  project_name: text('The pip install distribution name.'),
  publish: publish({
    pypi: publishOption(['boolean', 'object'], 'Publishes to PyPI.', {
      auth_method: choice(['api-token', 'oidc'], 'How the PyPI publish authenticates.'),
      release_environment: environmentKey,
      package_name: text('Deprecated in favour of project_name.'),
    }),
  }),
  options: group('Python options.', {
    use_uv: flag('Uses uv rather than Rye.'),
    use_eager_iterables: flag('Generates an eager iterable type that Pydantic validates up front.'),
    python_version_range: text('The supported Python versions.'),
    websockets_extra_name: text('Renames the WebSocket extra.'),
    standardwebhooks_extra_name: text('Renames the Standard Webhooks extra.'),
  }),
});

const goModuleOverride = text('Overrides the module path.');
const goLanguageVersion = text('The Go version used.');
const goSdkOptions: SchemaObject = {
  go_module_path_override: goModuleOverride,
  go_sdk_package: text('The Go SDK package to depend on.'),
  go_sdk_version: text('The Go SDK version to depend on.'),
  go_language_version: goLanguageVersion,
};

const goTarget: SchemaObject = target('The Go SDK.', {
  package_name: text('The name of the root package.'),
  module_path: text('Shown on the Go docs page but not defined by the reference (UNCONFIRMED).'),
  options: group('Go options.', {
    go_module_path_override: goModuleOverride,
    option_package_name: text('The name of the options package.'),
    client_name: text('The client struct name; the constructor is New<Name>.'),
    go_language_version: goLanguageVersion,
    code_style: either(['string', 'null'], 'Undocumented; its meaning is UNCONFIRMED.', {
      enum: ['v2', 'v2_migration', 'v1', null],
    }),
    enable_v2: either(
      ['boolean', 'string'],
      'true writes version 2 of the Go SDK, which init sets for a new SDK. Without the key it is version 1. A change breaks the code that uses the SDK.',
    ),
    union_property_getters: flag('Getters for nested union properties.'),
    subtle_union_naming: flag('Drops the Union suffix and Of prefix from union names.'),
    remove_params_suffix: flag('Drops the Param suffix (V2 only).'),
    path_param_encoding: flag('false stops path parameters being URI-encoded.'),
    escape_html_in_json: flag('Escapes HTML in JSON, as the standard library does.'),
    nullable_map_items: flag('Uses pointers for nullable items inside maps and arrays.'),
    back_compat_options_field_name: flag('false makes the Options field of clients private.'),
  }),
});

/** Java and Kotlin take the same keys; only the wording of the descriptions differs. */
const jvmTarget = (language: string): SchemaObject =>
  target(`The ${language} SDK.`, {
    reverse_domain: text('The base package, such as com.example.api.'),
    publish: publish({
      maven: publishOption(['boolean', 'object'], 'Publishes to Maven Central.', {
        group_id: text('The Maven groupId.'),
        artifact_id: text('The Maven artifactId.'),
        sonatype_platform: choice(['portal', 'ossrh'], 'Which Sonatype flow to use.'),
        sonatype_host: text('The Sonatype host.'),
      }),
      docs: flag('Ships HTML docs in the JAR.'),
      proguard: flag('Ships ProGuard keep rules.'),
      graalvm_metadata: flag('Ships GraalVM reachability metadata.'),
      spring_boot_starter: flag('Publishes a Spring Boot starter artifact.'),
    }),
    options: group(`${language} options.`, {
      gradle_properties: group('Gradle JVM settings.', {
        jvm_min_memory: text('The minimum heap.'),
        jvm_max_memory: text('The maximum heap.'),
      }),
    }),
  });

const rubyTarget: SchemaObject = target('The Ruby SDK.', {
  gem_name: text('The gem name.'),
  package_name: either(['string', 'null'], 'The name of the root module.'),
  publish: publish({ rubygems: flag('Publishes to RubyGems.') }),
  options: group('Ruby options.', { client_name: text('The client class name.') }),
});

const phpTarget: SchemaObject = target('The PHP SDK.', {
  package_name: text('The root namespace inside the library.'),
  composer_package_name: text('The Composer and Packagist name, vendor/name.'),
  composer_repository_url: text('The repository URL for Composer and Packagist.'),
  publish: publish({ packagist: flag('Publishes to Packagist; needs a public repo.') }),
  options: { type: 'object', description: 'PHP options; none are defined.' },
});

const csharpTarget: SchemaObject = target('The C# SDK.', {
  package_name: text('The root namespace and package.'),
  publish: publish({ nuget: flag('Publishes to NuGet.') }),
  strong_name: group('Assembly strong naming.', {
    originator_key: text('The base64 .snk originator key.'),
    public_key: text('The matching public key.'),
  }),
  options: group('C# options.', {
    language_version: {
      type: ['integer', 'string'],
      enum: [10, 12, '10', '12'],
      description: 'The C# language version, not the .NET version.',
    },
    dotnetStandardTests: flag('Also runs the tests on .NET 4.6.2 to check .NET Standard 2.0.'),
  }),
});

const terraformTarget: SchemaObject = target('The Terraform provider.', {
  provider_name: text('The provider name users import.'),
  publish: publish({ hashicorp_registry: flag('Releases to the Terraform Registry.') }),
  options: group('Terraform options.', {
    ...goSdkOptions,
    infer_all_services: flag('Infers every possible resource and data source.'),
    generate_docs: flag('Generates tfplugindocs documentation.'),
    timeouts: {
      ...terraformTimeoutsSchema,
      description: 'A timeouts attribute on every resource.',
    },
    data_source: { ...terraformDataSourceSchema, description: 'Defaults for every data source.' },
  }),
});

const cliTarget: SchemaObject = target('The command-line tool.', {
  binary_name: text('The name of the binary.'),
  default_format: choice(outputFormats, 'The default output format.'),
  default_json_get_format: choice(
    outputFormats,
    'The default format of GET endpoints returning JSON.',
  ),
  default_error_format: choice(outputFormats, 'The default format of error output.'),
  options: group('CLI options.', goSdkOptions),
  publish: publish({
    release_environment: environmentKey,
    macos: either(['boolean', 'object'], 'macOS signing and notarisation; semantics UNCONFIRMED.'),
    homebrew: group('Homebrew publishing.', {
      tap_repo: text('The Homebrew tap repository, org/homebrew-name.'),
      homepage: text('The formula homepage.'),
      description: text('The formula description.'),
    }),
  }),
});

const openapiTarget: SchemaObject = target('The output OpenAPI spec files.', {
  options: group('OpenAPI options.', {
    files: {
      type: 'object',
      additionalProperties: group('One output spec file.', {
        with: {
          type: 'array',
          items: { enum: ['code-samples', 'transforms'] },
          description: 'What the file contains.',
        },
      }),
      description: 'The output spec files, by file name.',
    },
  }),
});

const sqlTarget: SchemaObject = target('The PostgreSQL extension.', {
  extension_name: text('The extension name.'),
  publish: publish({ pgxn: flag('Publishes to PGXN.') }),
  options: { type: 'object', description: 'SQL options; none are defined.' },
});

/**
 * `targets`: the SDKs to generate, by language.
 *
 * @remarks
 * Open like every other mapping (ruling R3): a target name nothing documents is the registry's
 * `Config/UndocumentedKey`, never a schema violation.
 */
export const targetsSchema: SchemaObject = group(
  'The outputs to generate and how to publish them.',
  {
    typescript: typescriptTarget,
    node: nodeTarget,
    python: pythonTarget,
    go: goTarget,
    java: jvmTarget('Java'),
    kotlin: jvmTarget('Kotlin'),
    ruby: rubyTarget,
    php: phpTarget,
    csharp: csharpTarget,
    terraform: terraformTarget,
    cli: cliTarget,
    openapi: openapiTarget,
    sql: sqlTarget,
  },
);
