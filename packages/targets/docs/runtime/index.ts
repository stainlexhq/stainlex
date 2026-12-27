import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { AstroIntegration } from 'astro';
import type { StarlightPlugin } from '@astrojs/starlight/types';

import type { IPackageManifest } from './interfaces/i-package-manifest.js';
import type {
  IRuntimeDocsOptions,
  IStainlexDocsOptions,
} from './interfaces/i-stainlex-docs-options.js';
import { writeGuideTwins } from './lib/guide-twins.js';
import { convertPageToMarkdown } from './lib/html-to-markdown.js';
import { listInjectedRoutes } from './lib/injected-routes.js';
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
 * @param options - the options, which the routes read through `virtual:stainlex-docs/options`.
 * @returns the integration.
 */
function buildReferenceIntegration(options: IRuntimeDocsOptions): AstroIntegration {
  const { basePath } = options;
  const optionsSource = `export default ${JSON.stringify(options)};`;
  return {
    name: 'stainlex-docs-routes',
    hooks: {
      'astro:config:setup': ({ injectRoute, updateConfig }): void => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'stainlex-docs-options',
                resolveId: (id): string | undefined =>
                  id === optionsModuleId ? `\0${optionsModuleId}` : undefined,
                load: (id): string | undefined =>
                  id === `\0${optionsModuleId}` ? optionsSource : undefined,
              },
            ],
          },
        });
        for (const route of listInjectedRoutes(basePath, options.llmsTxt)) {
          injectRoute({
            pattern: route.pattern,
            entrypoint: fileURLToPath(new URL(`./${route.entrypoint}`, import.meta.url)),
          });
        }
      },
      'astro:build:done': async ({ dir, logger }): Promise<void> => {
        await writeGuideTwins(fileURLToPath(dir), basePath, convertPageToMarkdown, (message) => {
          logger.warn(message);
        });
      },
      'astro:config:done': ({ config }): void => {
        const collision = findGuideCollision(fileURLToPath(config.srcDir), basePath);
        if (collision !== undefined) {
          throw new Error(
            `Docs/RouteCollision: ${collision} has an address at or under ${basePath}, where the API reference is served. ` +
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
      }): void => {
        const starlightManifest = new URL(
          'node_modules/@astrojs/starlight/package.json',
          astroConfig.root,
        );
        // Skipped when Starlight is not installed in the site's own `node_modules` (a hoisted install); the
        // site's peer dependency range still holds the minimum.
        if (existsSync(starlightManifest)) {
          const manifest = JSON.parse(readFileSync(starlightManifest, 'utf8')) as IPackageManifest;
          assertStarlightVersion(manifest.version);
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
          trailingSlash: astroConfig.trailingSlash,
          siteTitle: typeof title === 'string' ? title : (Object.values(title)[0] ?? sdk.name),
          nonRootLocales: Object.keys(config.locales ?? {}).filter((code) => code !== 'root'),
        };
        addIntegration(buildReferenceIntegration(runtimeOptions));
      },
    },
  };
}
