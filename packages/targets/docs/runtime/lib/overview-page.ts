import type { IDocsLanguageMetadata } from '../interfaces/i-docs-sdk-json.js';
import type { IPageSection } from '../interfaces/i-reference-page.js';

/** The sections of a language's overview, in page order. */
export const overviewSections = {
  installation: { id: 'installation', title: 'Installation' },
  resources: { id: 'resources', title: 'Resources' },
} as const satisfies Record<string, IPageSection>;

/**
 * Lists the sections an overview has, for its table of contents.
 *
 * @param sdkPackage - the language's SDK package; `undefined` for HTTP.
 * @returns the sections, in page order.
 */
export function listOverviewSections(
  sdkPackage: IDocsLanguageMetadata | undefined,
): IPageSection[] {
  const hasInstallation = sdkPackage !== undefined && sdkPackage.install !== '';
  return [...(hasInstallation ? [overviewSections.installation] : []), overviewSections.resources];
}
