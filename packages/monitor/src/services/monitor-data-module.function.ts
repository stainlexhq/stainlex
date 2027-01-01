import type { IMonitorDataModuleContent } from '../interfaces/i-monitor-data-module-content.js';

/** The first lines of every data module: what wrote it, and that it is regenerated, never edited. */
const dataModuleHeader = [
  '// Written by `stainlex monitor bundle`: the check files, the SDK-model snapshot and the pre-compiled',
  '// validators this bundle runs. It holds no secret value, only {{env.NAME}} references. Do not edit it: bundle again.',
];

/**
 * Renders a bundle's `monitor-data.mjs` (F48, M16 appendix §B.1): the exports of `IMonitorDataModule`, in its order.
 *
 * @remarks
 * Each value is written with `JSON.stringify`, so the module is plain data plus the validator factory, imports
 * nothing and calls no `eval`, `new Function` or `require`; it passes the Workers scan of the runtimes. The text is a
 * pure function of the content, LF, ending in a line feed: `files` arrives sorted by path, and the snapshot keeps the
 * key order the SDK-model builder fixes (key order in `paths` is the match order of equally specific templates, so it
 * is not re-sorted).
 *
 * @param content - the bundle's data and its validator factory source.
 * @returns the module's text.
 */
export function renderMonitorDataModule(content: IMonitorDataModuleContent): string {
  return [
    ...dataModuleHeader,
    `export const target = ${JSON.stringify(content.target)};`,
    `export const cliVersion = ${JSON.stringify(content.cliVersion)};`,
    `export const files = ${JSON.stringify(content.files.map(({ path, text }) => ({ path, text })))};`,
    `export const apiModel = ${JSON.stringify(content.apiModel)};`,
    content.validatorFactorySource,
    `export const hasScripts = ${JSON.stringify(content.hasScripts)};`,
    '',
  ].join('\n');
}
