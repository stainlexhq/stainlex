import type { IApiV2Content } from '../interfaces/i-api-v2-content.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';

/** @returns the text of each `/api/v2` file of a model, by its key without the folder and the ending. */
export function readApiV2Texts(model: ISiteModel): ReadonlyMap<string, string> {
  return new Map(
    createStatusPageServices()
      .apiV2.createFiles(model)
      .map(({ key, body }) => [
        key.replace(/^api\/v2\/(.*)\.json$/, '$1'),
        new TextDecoder().decode(body),
      ]),
  );
}

/** @returns what each of those files holds. */
export function readApiV2Files(model: ISiteModel): ReadonlyMap<string, IApiV2Content> {
  return new Map(
    [...readApiV2Texts(model)].map(([name, text]) => [name, JSON.parse(text) as IApiV2Content]),
  );
}
