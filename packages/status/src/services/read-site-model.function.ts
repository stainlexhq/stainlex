import type { IDocumentValidator } from '@stainlex/monitor';

import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { parseSiteModelText } from './site-model-text.function.js';

/**
 * @param manifest - the `publish.json` that was read.
 * @returns the key of the model it names.
 */
export function toSiteModelKey({ site }: Pick<IPublishManifest, 'site'>): string {
  return `site/${site}.json`;
}

/**
 * Reads the public model that `publish.json` names (F50, design part 1 §5.4).
 *
 * @param target - the public store.
 * @param manifest - the `publish.json` that was read.
 * @param isSiteModel - the compiled `siteModelSchema`.
 * @returns the model; `null` when there is no such file, as when somebody has published since and deleted it.
 * @throws {PublishFailedException} when the store cannot be read.
 * @throws {ModelTooNewException} when a newer stainlex published the page. It names its version.
 */
export async function readSiteModel(
  target: Pick<IPublishTarget, 'read'>,
  manifest: IPublishManifest,
  isSiteModel: IDocumentValidator<ISiteModel>,
): Promise<ISiteModel | null> {
  const key = toSiteModelKey(manifest);
  const file = await callPublishStore(`read "${key}"`, () => target.read(key));
  if (file === null) return null;
  try {
    return parseSiteModelText(file.text, isSiteModel);
  } catch (error) {
    if (!(error instanceof ModelTooNewException)) throw error;
    throw new ModelTooNewException(error.foundVersion, error.knownVersion, manifest.generator);
  }
}
