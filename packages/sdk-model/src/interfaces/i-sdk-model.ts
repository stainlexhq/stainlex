import type { ICasingModel } from './i-casing-model.js';
import type { ICliTargetModel } from './i-cli-target-model.js';
import type { IClientModel } from './i-client-model.js';
import type { IDocumentedSchemas } from './i-documented-schemas.js';
import type { IGoTargetModel } from './i-go-target-model.js';
import type { IModelDefinition } from './i-model-definition.js';
import type { IMultipartSettingsModel } from './i-multipart-settings-model.js';
import type { IOpenApiPublicationModel } from './i-openapi-publication-model.js';
import type { IPackageConstantModel } from './i-package-constant-model.js';
import type { IPaginationSchemeModel } from './i-pagination-scheme-model.js';
import type { IPythonTargetModel } from './i-python-target-model.js';
import type { IQuerySettingsModel } from './i-query-settings-model.js';
import type { IReadmeExampleModel } from './i-readme-example-model.js';
import type { IReadmeModel } from './i-readme-model.js';
import type { IResourceModel } from './i-resource-model.js';
import type { IStreamingHandlerModel } from './i-streaming-handler-model.js';
import type { ITargetPackageModel } from './i-target-package-model.js';
import type { ITestSettingsModel } from './i-test-settings-model.js';
import type { ITypeScriptTargetModel } from './i-typescript-target-model.js';

/**
 * The language-neutral description of one SDK: the only input a target writer reads.
 *
 * @remarks
 * A target writer never reads the spec or `stainless.yml` (architecture v2, goal 2), so anything a
 * writer needs is here. Every collection is an ordered array, never a map, so two builds of the
 * same inputs are deep-equal with identical order (P3).
 *
 * Naming split: type names (`client.className`, `models[].name`, `paramsTypeName` and model type
 * references) are already PascalCase, because naming types is the normaliser's job (F7). Resource,
 * method, option and parameter names keep their config or wire spelling, and each target writer
 * cases them in its own idiom.
 */
export interface ISdkModel {
  /** The client class. */
  client: IClientModel;
  /** The top-level resources, in the config's source order. */
  resources: readonly IResourceModel[];
  /**
   * The declared models: the config's, in source order across resources (`$shared` included), then
   * those the spec declares with `x-stainless-model`, in spec order.
   */
  models: readonly IModelDefinition[];
  /**
   * Whether the fields of the models, of their inline objects and of the methods' parameters are in
   * Stainless's order (`orderSchemaFields`: required first, `id` and `token` leading, then by wire
   * name) rather than spec order: `settings.sort_schema_properties`, sorted unless `false` (F7, M18
   * tasks 1329 and 1368). The SDK model is already ordered so; a writer that groups fields again
   * (Python's request fields) reads it to keep spec order within its groups.
   */
  sortsSchemaProperties: boolean;
  /** The casing every target writer applies to the names the SDK model leaves uncased (F7). */
  casing: ICasingModel;
  /** The values the root package exports, from `constants.package`, in config order (F7). */
  packageConstants: readonly IPackageConstantModel[];
  /** How many spec endpoints a method is bound to, for `.stats.yml` (F6, F34). */
  configuredEndpointCount: number;
  /** The MD5 of the spec file's raw bytes, for `.stats.yml` (D24). */
  specHash: string;
  /** The MD5 of the config file's raw bytes, for `.stats.yml` (D24). */
  configHash: string;
  /**
   * Each target's package name, from `targets.<target>.package_name`, in config order: what the
   * package files declare and the generated tests import (F34, G47-I3).
   */
  targetPackages: readonly ITargetPackageModel[];
  /**
   * The TypeScript target's options beyond its package, from `targets.typescript` (or the deprecated
   * `targets.node`): its MCP server (F31). `null` when the target is absent or skipped.
   */
  typescriptTarget: ITypeScriptTargetModel | null;
  /**
   * The Python target's package and options, from `targets.python` and `client_settings.python`
   * (F22), or `null` when `targets.python` is absent or skipped. Nothing is defaulted.
   */
  pythonTarget: IPythonTargetModel | null;
  /**
   * The Go target's package and options, from `targets.go` (F23), or `null` when
   * `targets.go` is absent or skipped. Nothing is defaulted.
   */
  goTarget: IGoTargetModel | null;
  /**
   * The CLI target, from `targets.cli` with its repository and binary name resolved (F30), or `null`
   * when `targets.cli` is absent or skipped.
   */
  cliTarget: ICliTargetModel | null;
  /**
   * What the OpenAPI target publishes (F32, F36), or `null` when `targets.openapi` is absent or
   * skipped.
   */
  openapiPublication: IOpenApiPublicationModel | null;
  /** The organisation's name as written in `organization.name`, such as the MIT licence's holder (F34). */
  organizationName: string;
  /** The API documentation link, from `organization.docs`, or `null` (F34). */
  docsUrl: string | null;
  /**
   * The README example requests that fit the SDK, resolved to their methods: one per
   * `readme.example_requests` slot the config sets, `default` first (F34).
   */
  readmeExamples: readonly IReadmeExampleModel[];
  /** The README settings besides the examples: title, screencast, client variable, attribution (F34). */
  readme: IReadmeModel;
  /**
   * The pagination schemes, in config order: every scheme that passed its checks, whether or not a
   * method returns it (F13). Empty when the config has no `pagination`.
   */
  paginationSchemes: readonly IPaginationSchemeModel[];
  /** How the SDK encodes its query strings, from `query_settings` with the defaults filled in (F19). */
  querySettings: IQuerySettingsModel;
  /** How `multipart/form-data` bodies are encoded, from `multipart_settings` (F15). */
  multipartSettings: IMultipartSettingsModel;
  /**
   * The SDK-wide `streaming.on_event` handlers, in declared order (the first match wins), or one
   * fallthrough `yield` when the list is empty or absent (F14, M2-Q41).
   */
  streamingHandlers: readonly IStreamingHandlerModel[];
  /** The SDK-wide settings of the generated tests, such as whether mock tests are skipped (F35). */
  testSettings: ITestSettingsModel;
  /**
   * The spec's schemas only the documentation shows, typed when it asks for them (R76): error bodies, and the envelopes
   * of unwrapped responses.
   */
  documentedSchemas: IDocumentedSchemas;
}
