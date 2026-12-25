import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { AstroIntegration } from 'astro';
import type { StarlightPlugin } from '@astrojs/starlight/types';

import type {
  IRuntimeDocsOptions,
  IStainlexDocsOptions,
} from './interfaces/i-stainlex-docs-options.js';
import { resolveDocsOptions } from './lib/options.js';
import { assertStarlightVersion, findGuideCollision } from './lib/preconditions.js';
import { sdk } from './lib/sdk.js';
import { buildApiSidebarGroup, placeApiSidebarGroup } from './lib/sidebar.js';

export type { IStainlexDocsOptions } from './interfaces/i-stainlex-docs-options.js';

/** The id of the Vite virtual module that carries the resolved options to the routes. */
const optionsModuleId = 'virtual:stainlex-docs/options';

/**
 * Builds the Astro integration that injects the reference routes and carries the options to them.
 *
 * @param basePath - where the reference lives.
 * @param optionsSource - the module text of `virtual:stainlex-docs/options`.
 * @returns the integration.
 */
function buildReferenceIntegration(basePath: string, optionsSource: string): AstroIntegration {
  return {
    name: 'stainlex-docs-routes',
    hooks: {
      'astro:config:setup': ({ injectRoute, updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'stainlex-docs-options',
                resolveId: (id) => (id === optionsModuleId ? `\0${optionsModuleId}` : undefined),
                load: (id) => (id === `\0${optionsModuleId}` ? optionsSource : undefined),
              },
            ],
          },
        });
        injectRoute({
          pattern: `${basePath}/[...slug]`,
          entrypoint: fileURLToPath(new URL('./routes/reference.astro', import.meta.url)),
        });
      },
      'astro:config:done': ({ config }) => {
        const collision = findGuideCollision(fileURLToPath(config.srcDir), basePath);
        if (collision !== undefined) {
          throw new Error(
            `Docs/RouteCollision: ${collision} sits under ${basePath}, where the API reference is served. ` +
              'Move it, or set stainlexDocs({ basePath }).',
          );
        }
      },
    },
  };
}

/**
 * The stainlex docs integration, as a Starlight plugin: it adds the API reference (a page per method per
 * language) and its sidebar from `sdk.json`. Add it to Starlight's `plugins`:
 * `starlight({ plugins: [stainlexDocs()] })`.
 *
 * @param options - `basePath` (default `/api`) and `llmsTxt` (default `true`).
 * @returns the Starlight plugin.
 */
export function stainlexDocs(options: IStainlexDocsOptions = {}): StarlightPlugin {
  const resolved = resolveDocsOptions(options);
  return {
    name: 'stainlex-docs',
    hooks: {
      'config:setup': ({
        addIntegration,
        addRouteMiddleware,
        astroConfig,
        config,
        updateConfig,
      }) => {
        const starlightManifest = new URL(
          'node_modules/@astrojs/starlight/package.json',
          astroConfig.root,
        );
        if (existsSync(starlightManifest)) {
          assertStarlightVersion(JSON.parse(readFileSync(starlightManifest, 'utf8')).version);
        }
        const sidebar = placeApiSidebarGroup(
          config.sidebar,
          buildApiSidebarGroup(sdk, resolved.basePath),
        );
        if (sidebar !== undefined) {
          updateConfig({ sidebar });
        }
        addRouteMiddleware({
          entrypoint: fileURLToPath(new URL('./lib/sidebar-middleware.ts', import.meta.url)),
        });
        const title = config.title;
        const runtimeOptions: IRuntimeDocsOptions = {
          ...resolved,
          siteTitle: typeof title === 'string' ? title : (Object.values(title)[0] ?? sdk.name),
          nonRootLocales: Object.keys(config.locales ?? {}).filter((code) => code !== 'root'),
        };
        addIntegration(
          buildReferenceIntegration(
            resolved.basePath,
            `export default ${JSON.stringify(runtimeOptions)};`,
          ),
        );
      },
    },
  };
}
