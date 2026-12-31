import type { IOldFiles } from '../interfaces/i-old-files.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { OldFileService } from './old-file.service.js';

/**
 * Lists the pages that were copied from another store beside the old files of this one (F50, design appendix §B, `publish
 * --to`), so that the pass publishes them too.
 */
export class CarriedFileService implements Pick<OldFileService, 'resolveOldFiles'> {
  /**
   * @param oldFiles - looks after the old files the database can draw. Those win over a copy.
   * @param carriedFiles - the copied files, which are in the store already.
   */
  constructor(
    private readonly oldFiles: Pick<OldFileService, 'resolveOldFiles'>,
    private readonly carriedFiles: IPublishManifest['files'],
  ) {}

  /** @inheritDoc */
  async resolveOldFiles(start: IPublishStart, model: ISiteModel): Promise<IOldFiles> {
    const old = await this.oldFiles.resolveOldFiles(start, model);
    const { files, isChanged, keptFiles } = old;
    const drawnKeys = new Set(files.map(({ key }) => key));
    const carriedFiles = Object.fromEntries(
      Object.entries(this.carriedFiles).filter(([key]) => !drawnKeys.has(key)),
    );
    const publishedFiles = start.state.manifest?.files ?? {};
    return {
      ...old,
      keptFiles: { ...carriedFiles, ...keptFiles },
      isChanged: isChanged || Object.keys(carriedFiles).some((key) => !(key in publishedFiles)),
    };
  }
}
