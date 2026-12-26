import type { ICheckWorkspaceCopy } from './i-check-workspace-copy.js';
import type { IOutputFile } from './i-output-file.js';

/**
 * A folder outside the SDK where a package the SDK ships beside its own source is built and tried, such as the
 * TypeScript SDK's MCP server (F31, M9 task 765).
 *
 * @remarks
 * Such a package depends on npm packages that stainlex does not install, so its commands cannot run on stainlex's own
 * installation. Core installs `packages` once into the user cache, makes a new folder below their `node_modules`, puts
 * `copies` and `files` in it, runs the commands there and deletes it. Nothing is written into the SDK.
 */
export interface ICheckWorkspace {
  /** What is checked, as a message names it, for example `MCP server`. */
  readonly subject: string;
  /** The npm packages the commands need: package name to version range. */
  readonly packages: Readonly<Record<string, string>>;
  /** What is copied from the SDK. */
  readonly copies: readonly ICheckWorkspaceCopy[];
  /** The files that only the check needs, with paths relative to the workspace. */
  readonly files: readonly IOutputFile[];
}
