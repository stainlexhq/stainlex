import {
  type IRefusalRegistryEntry,
  type IUnwritableShapeRow,
  listRegistryEntries,
  ShapeEvidence,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

/**
 * The longest resource or method name a page can have, in bytes of UTF-8. A file name may have 255; the
 * rest is room for `.md` and for the search index.
 */
export const maximumPageNameBytes = 200;

/**
 * The docs site's refusal rows (M20 design appendix E): what the site does not render, or renders
 * in a reduced form, each with its evidence.
 *
 * @remarks
 * - Webhook events are not rendered. Stainless gives no event its own page, but gives the webhooks
 *   resource an Events overview (appendix F, U-2, closed by task 1540:
 *   `stl-starlight/plugin/sidebar-utils/sidebar-builder.ts:183-191`). A webhook unwrap method is still
 *   listed on its resource page, as a method.
 * - An example response that is not JSON is shown as plain text, with no tree, as Stainless shows a
 *   response's content and content type (`docs-ui/src/components/snippets.tsx:185`).
 * - A name that cannot be part of an address is refused before anything is written, as its page could not
 *   be served. So are a name too long for a file system, and one of two names that would share a page
 *   where letter case and the encoding of accents do not count (Windows, macOS).
 * - One SDK version only (D228): Stainless's docs read only the first configured version
 *   (docs-stainless research page, `loadPluginConfig.ts`); side-by-side versions are M21.
 */
export const docsSiteRefusalRows = {
  pageName: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'its name cannot be part of a page address; rename it in the config, with letters, digits, `_` and `-`',
    reason: 'a page is served under the resource and method names',
    owner: 'F45 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  longPageName: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase: `its name is longer than the ${String(maximumPageNameBytes)} bytes a page address can hold; give it a shorter name in the config`,
    reason: 'a page is a file under the resource and method names',
    owner: 'F45 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  collidingPageName: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'its page and the page of another name would be one file on Windows and macOS, as only letter case or an accent tells the names apart; rename one of the two in the config, for example `pets` to `pets_v2`',
    reason: 'a page is a file under the resource and method names',
    owner: 'F45 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  webhookEventPage: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'webhook events get no reference page and no overview; their unwrap methods are listed as methods',
    reason: 'webhook events are not rendered (U-2)',
    owner: 'F45 (phase 3)',
    evidence: ShapeEvidence.seen,
  },
  nonJsonExampleResponse: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase: 'an example response that is not JSON is shown as plain text, with no tree',
    reason: 'a response tree is read from JSON only',
    owner: 'F45 (M20)',
    evidence: ShapeEvidence.seen,
  },
  secondSdkVersion: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase: 'only one SDK version is documented; side-by-side versions are not supported yet',
    reason: 'one version per site (D228)',
    owner: 'F45 (M21)',
    evidence: ShapeEvidence.unseen,
  },
} as const satisfies Readonly<Record<string, IUnwritableShapeRow>>;

/**
 * The docs refusal registry (M20 task 1546, design appendix E): every docs row with its stable id
 * (`<table>.<key>`), in declaration order. The support matrix renders it.
 */
export const docsRefusalRegistry: readonly IRefusalRegistryEntry[] = listRegistryEntries(
  'site',
  docsSiteRefusalRows,
);
