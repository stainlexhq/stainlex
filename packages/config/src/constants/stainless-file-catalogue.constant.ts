import { StainlessSearchScope } from '../enums/stainless-search-scope.enum.js';
import type { IStainlessFileCatalogueEntry } from '../interfaces/i-stainless-file-catalogue-entry.js';

/**
 * Every Stainless config-repo file stainlex recognises, and where each is looked for.
 *
 * @remarks
 * Written once (M19 design appendix §5.1): discovery's `Migration/NotMigrated` and
 * `Migration/LeftoverStainlessFile`, the Stainless importer's detection and the historical-revision
 * fallback all read it. Evidence per entry: compatibility mode (`stainless.yml`, and the
 * `stainless/` folder in the tiger-data-docs pin `test/reference/tiger-data-docs-693632de`);
 * `openapi.stainless.yml` in the honcho and lumaai pins; the workspace file forms in raw 08 §5 and
 * `packages/migrate/src/constants/adoption-input-pinning.constant.ts` (grid-api, scale-agentex).
 */
export const stainlessFileCatalogue: readonly IStainlessFileCatalogueEntry[] = [
  { name: 'stainless.yml', searchScope: StainlessSearchScope.startDirectory },
  { name: 'stainless/stainless.yml', searchScope: StainlessSearchScope.startDirectory },
  { name: '*.stainless.yml', searchScope: StainlessSearchScope.startDirectory },
  { name: '.stainless/workspace.json', searchScope: StainlessSearchScope.walkingUp },
  { name: 'stainless/workspace.json', searchScope: StainlessSearchScope.walkingUp },
  { name: 'stainless-workspace.json', searchScope: StainlessSearchScope.walkingUp },
];
