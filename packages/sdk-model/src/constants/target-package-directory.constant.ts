import type { ISdkModel } from '../interfaces/i-sdk-model.js';

/**
 * The directory of a target's root package, relative to the target's output: the package the SDK
 * itself is published as (F38, M8 task 709).
 */
export const rootPackageDirectory = '.';

/**
 * The directory of the MCP server package inside the TypeScript output (F31; `mcp.md`: "Generate the
 * MCP server under `packages/mcp-server`").
 */
export const mcpServerPackageDirectory = 'packages/mcp-server';

/**
 * The folder the MCP server package is published from: its build fills it, because the package beside it links
 * the SDK of its own repository (F31).
 */
export const mcpServerPublishDirectory = `${mcpServerPackageDirectory}/publish`;

/**
 * Finds the package name of a target's root package in `targetPackages`: the entry whose `directory`
 * is `.`, never the TypeScript target's MCP server package that follows it (F31, M8 task 709).
 *
 * @param model - the SDK model.
 * @param target - the target, e.g. `typescript`.
 * @returns the root package's name, or `undefined` when the target lists none.
 */
export function findRootPackageName(model: ISdkModel, target: string): string | undefined {
  return model.targetPackages.find(
    (targetPackage) =>
      targetPackage.target === target && targetPackage.directory === rootPackageDirectory,
  )?.packageName;
}
