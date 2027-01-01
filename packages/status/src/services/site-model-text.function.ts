import type { IDocumentValidator } from '@stainlex/monitor';

import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStoredSiteModel } from '../interfaces/i-stored-site-model.js';

/**
 * Writes a public model as the text of `site.json` (F50, appendix §F).
 *
 * @param model - the model.
 * @returns the text. The keys of every object are in alphabetical order, so the admin and the CLI write the same bytes for
 *   the same model, however each built it.
 */
export function toSiteModelText(model: ISiteModel): string {
  return `${JSON.stringify(model, (_key, value: unknown) => sortKeys(value))}\n`;
}

/**
 * Reads the text of a `site.json`.
 *
 * @param text - the file's text.
 * @param isSiteModel - the compiled `siteModelSchema`.
 * @returns the model, in the shape of this version whichever it was written in.
 * @throws {ModelTooNewException} when a newer stainlex wrote it; its version is looked at before anything else.
 * @throws Error when it is not a model of this version or an older one.
 */
export function parseSiteModelText(
  text: string,
  isSiteModel: IDocumentValidator<ISiteModel>,
): ISiteModel {
  const document: unknown = JSON.parse(text);
  const foundVersion = readSchemaVersion(document);
  if (foundVersion > siteModelVersion) {
    throw new ModelTooNewException(foundVersion, siteModelVersion);
  }
  if (!isSiteModel(document)) {
    const [fault] = isSiteModel.errors ?? [];
    throw new Error(
      `The page's site.json has the wrong form at "${fault?.instancePath ?? ''}": ${fault?.message ?? 'unknown'}.`,
    );
  }
  return toPresentShape(document);
}

/** @returns a model of any version in the shape of this one: a page without a list of other status pages has an empty one. */
function toPresentShape({ linkedPages = [], page, ...stored }: IStoredSiteModel): ISiteModel {
  return {
    ...stored,
    schemaVersion: siteModelVersion,
    page: {
      ...page,
      isPoweredByHidden: page.isPoweredByHidden ?? false,
      linkedPagesTitle: page.linkedPagesTitle ?? null,
    },
    linkedPages,
  };
}

/** @returns the document's version; 0 when it has none. */
function readSchemaVersion(document: unknown): number {
  const isVersioned =
    typeof document === 'object' && document !== null && 'schemaVersion' in document;
  return isVersioned && typeof document.schemaVersion === 'number' ? document.schemaVersion : 0;
}

/** @returns an object with its keys in order; anything else as it is. */
function sortKeys(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value).sort(([first], [second]) => (first < second ? -1 : 1)),
  );
}
