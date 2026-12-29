import { PublishStage } from '../enums/publish-stage.enum.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { readEmergencyId } from './publish-key.function.js';
import { readOpenPass } from './publish-number.service.js';

/** How many files are written at a time (F50, design part 3 §18). */
const batchSize = 8;

/** The stages in the order they are written. */
export const stagesInOrder = [
  PublishStage.assets,
  PublishStage.pages,
  PublishStage.site,
  PublishStage.front,
];

const emergencyPrefix = 'emergency/';

/** Writes the files of a pass in the order that keeps the page whole (F50, design part 1 §5.1, step 4). */
export class PublishWriteService {
  /** @param target - the public store. */
  constructor(private readonly target: IPublishTarget) {}

  /**
   * Writes files, stage by stage.
   *
   * @param files - the files.
   * @returns the entity tag of each by its key.
   * @throws {PublishFailedException} when one could not be written. By then no other write is under way, so none can land
   *   on top of the next pass.
   */
  async writeFiles(files: readonly IPlannedFile[]): Promise<Map<string, string>> {
    const entityTags = new Map<string, string>();
    for (const stage of stagesInOrder) {
      const stageFiles = files.filter((file) => file.stage === stage);
      for (let start = 0; start < stageFiles.length; start += batchSize) {
        const batch = stageFiles.slice(start, start + batchSize);
        const writes = batch.map(async (file) => {
          entityTags.set(file.key, await this.writeFile(file));
        });
        await Promise.allSettled(writes);
        // All have ended; this throws the first failure.
        await Promise.all(writes);
      }
    }
    return entityTags;
  }

  /**
   * Lists the whole store.
   *
   * @returns every file, with the changes made without the admin and the passes that have not ended.
   * @throws {PublishFailedException} when the store fails.
   */
  async listStore(): Promise<IStoreListing> {
    const files = await callPublishStore('list the store', () => this.target.list(''));
    const emergencyFileIds = toEmergencyFileIds(files);
    const inEmergency = files.filter(({ key }) => key.startsWith(emergencyPrefix));
    return {
      files: new Map(files.map((file) => [file.key, file])),
      emergencyFileIds,
      strayFileCount: inEmergency.length - emergencyFileIds.length,
      openPasses: files
        .map(({ key, modifiedAt }) => readOpenPass(key, modifiedAt))
        .filter((openPass) => openPass !== null),
    };
  }

  /**
   * Lists the changes that were written without the admin.
   *
   * @returns the ids of their files.
   * @throws {PublishFailedException} when the store fails.
   */
  async listEmergencyFileIds(): Promise<string[]> {
    const files = await callPublishStore(`list "${emergencyPrefix}"`, () =>
      this.target.list(emergencyPrefix),
    );
    return toEmergencyFileIds(files);
  }

  /** Writes one file, and gives its entity tag. */
  private async writeFile({ body, key }: IPlannedFile): Promise<string> {
    const action = `write "${key}"`;
    const entityTag = await callPublishStore(action, () =>
      this.target.write(key, body, resolvePublishHeaders(key)),
    );
    if (entityTag === null) {
      throw new PublishFailedException(action, 'it refused a write that had no condition.');
    }
    return entityTag;
  }
}

/** @returns the ids of the changes made without the admin that are among some files. */
function toEmergencyFileIds(files: readonly IListedFile[]): string[] {
  return files.flatMap(({ key }) => readEmergencyId(key) ?? []);
}
