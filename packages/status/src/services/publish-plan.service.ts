import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { hashBytes } from './hash-bytes.function.js';
import { toSiteModelText } from './site-model-text.function.js';

/** Draws the files of a model, and compares them with what is published (F50, design part 1 §5.1, steps 3 and 4). */
export class PublishPlanService {
  /** @param documentSource - draws the files readers get. */
  constructor(private readonly documentSource: ISiteDocumentSource) {}

  /**
   * Draws every file of the page.
   *
   * @param model - the public model.
   * @returns the files with their hashes. The same model gives the same bytes.
   */
  async drawPlan(model: ISiteModel): Promise<IPublishPlan> {
    const body = new TextEncoder().encode(toSiteModelText(model));
    const site = await hashBytes(body);
    const documents = await this.documentSource.createDocuments(model);
    const files = await Promise.all(
      documents.map(async (document) => ({ ...document, sha256: await hashBytes(document.body) })),
    );
    files.push({ key: `site/${site}.json`, body, stage: PublishStage.site, sha256: site });
    return { site, files };
  }

  /**
   * Tells whether a plan is exactly what is published.
   *
   * @param plan - the files, drawn with the published serial number and time of change.
   * @param manifest - what is published.
   * @returns true when no file is new, changed or gone.
   */
  isPublished({ files }: IPublishPlan, manifest: IPublishManifest): boolean {
    return (
      files.length === Object.keys(manifest.files).length &&
      files.every(({ key, sha256 }) => manifest.files[key]?.sha256 === sha256)
    );
  }

  /**
   * Chooses the files to write.
   *
   * @param plan - the files as they must be.
   * @param manifest - what was published last; `null` when nothing was.
   * @param storedTags - the entity tag of each file in the store, when that may not hold what `publish.json` lists; else
   *   `null`. A pass that was stopped may have written over a file it lists as it was before, which only the tag shows.
   * @returns the files whose content is new, and those the store holds in another version than `publish.json` says.
   */
  selectWrites(
    { files }: IPublishPlan,
    manifest: IPublishManifest | null,
    storedTags: ReadonlyMap<string, string> | null,
  ): IPlannedFile[] {
    return files.filter(({ key, sha256 }) => {
      const published = manifest?.files[key];
      if (published?.sha256 !== sha256) return true;
      return storedTags !== null && storedTags.get(key) !== published.entityTag;
    });
  }
}
