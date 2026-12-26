import type { IRegistryPublishingModel } from './i-registry-publishing-model.js';

/**
 * The package one target's SDK is published as, from `targets.<target>.package_name` (F34), and the
 * registries it is published to, from `targets.<target>.publish` (F39). A target lists its root
 * package first; the TypeScript target's MCP server package follows it (F31).
 */
export interface ITargetPackageModel {
  /** The target, for example `typescript`. */
  target: string;
  /** Its package name, for example `acme` or `@acme/sdk`, which the SDK's own tests import. */
  packageName: string;
  /**
   * The registries the package is published to, in a fixed order: npm for TypeScript (task 579).
   * Empty when the config publishes it nowhere, or to a registry stainlex does not write yet.
   */
  registries: readonly IRegistryPublishingModel[];
  /**
   * Where the package sits in the target's output: `.` for the target's root package,
   * `packages/mcp-server` for the TypeScript target's MCP server package (F31, F38, M8 task 709).
   */
  directory: string;
  /**
   * A file the release uploads to the GitHub release for this package, such as the MCP server's
   * `.mcpb` bundle, or `null` for none. Set by M9 task 757; `null` on every entry until then (name to
   * confirm, M8 task 731).
   */
  releaseAssetPattern: string | null;
}
