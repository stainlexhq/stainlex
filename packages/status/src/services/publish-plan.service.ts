import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IOldFiles } from '../interfaces/i-old-files.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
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
   * @param oldFiles - the files of what the model does not hold any more.
   * @returns the files with their hashes. The same model gives the same bytes.
   */
  async drawPlan(model: ISiteModel, oldFiles: IOldFiles): Promise<IPublishPlan> {
    const body = new TextEncoder().encode(toSiteModelText(model));
    const site = await hashBytes(body);
    const files = [
      ...(await planDocuments(await this.documentSource.createDocuments(model))),
      ...oldFiles.files,
      { key: `site/${site}.json`, body, stage: PublishStage.site, sha256: site },
    ];
    const drawnKeys = new Set(files.map(({ key }) => key));
    const keptFiles = Object.fromEntries(
      Object.entries(oldFiles.keptFiles).filter(([key]) => !drawnKeys.has(key)),
    );
    return { site, files, keptFiles };
  }

  /**
   * Tells whether a plan is exactly what is published.
   *
   * @param plan - the files, drawn with the published serial number and time of change.
   * @param manifest - what is published.
   * @returns true when no file is new, changed or gone.
   */
  isPublished({ files, keptFiles }: IPublishPlan, manifest: IPublishManifest): boolean {
    const fileCount = files.length + Object.keys(keptFiles).length;
    return (
      fileCount === Object.keys(manifest.files).length &&
      files.every(({ key, sha256 }) => manifest.files[key]?.sha256 === sha256)
    );
  }

  /**
   * Chooses the files to write.
   *
   * @param plan - the files as they must be.
   * @param manifest - what was published last; `null` when nothing was.
   * @param listing - what the store holds. Another writer may have written over a file `publish.json` lists as it was before,
   *   which only the entity tag shows.
   * @returns the files whose content is new, and those the store holds in another version than `publish.json` says.
   */
  selectWrites(
    { files }: IPublishPlan,
    manifest: IPublishManifest | null,
    listing: IStoreListing,
  ): IPlannedFile[] {
    return files.filter(({ key, sha256 }) => {
      const published = manifest?.files[key];
      return (
        published?.sha256 !== sha256 || listing.files.get(key)?.entityTag !== published.entityTag
      );
    });
  }
}

/**
 * Works out what `publish.json` says about the content of files.
 *
 * @param documents - the files as they were drawn.
 * @returns the files with their hashes.
 */
export function planDocuments(documents: readonly IPublishDocument[]): Promise<IPlannedFile[]> {
  return Promise.all(
    documents.map(async (document) => ({ ...document, sha256: await hashBytes(document.body) })),
  );
}
