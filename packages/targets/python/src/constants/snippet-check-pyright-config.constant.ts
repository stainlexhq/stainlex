import { snippetUnitDirectory } from '@stainlex/writer-kit';

/** The check-only pyright config that type-checks the generated snippets against the SDK (F36, task 717). */
export const snippetCheckPyrightConfigFileName = 'pyrightconfig.json';

/**
 * Builds `pyrightconfig.json`: it checks the snippet units, and finds the SDK's package in its
 * `src/` through `extraPaths`, so the SDK's tree is the same bytes as the one it ships.
 *
 * @param sdkSourcePath - the SDK's `src` directory: an absolute operating-system path.
 * @returns the config, as pyright reads it.
 */
export function buildSnippetCheckPyrightConfig(sdkSourcePath: string): string {
  const config = { include: [snippetUnitDirectory], extraPaths: [sdkSourcePath] };
  return `${JSON.stringify(config, null, 2)}\n`;
}
