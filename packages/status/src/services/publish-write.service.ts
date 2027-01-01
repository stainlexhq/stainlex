import { publishTimes } from '../constants/publish-times.constant.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { IWriteGuard } from '../interfaces/i-write-guard.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { isHashedKey, readEmergencyId } from './publish-key.function.js';
import { readOpenPass } from './publish-number.service.js';

/**
 * How many files are written at a time (F50, design part 3 §18). A store far away takes 0.4 s for each, and the first publishing of
 * a large page has 3,000. The AWS SDK opens 50 connections at most.
 */
const writesAtOnce = 32;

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
   * @remarks
   * With a guard, each file replaces only the version that this writer has seen. So a write that was on its way when its sender
   * was killed is refused once somebody has published a newer version, however late it lands. Files that are named by their hash
   * need no condition: whoever writes one writes the same bytes.
   *
   * @param files - the files.
   * @param guard - what the writer has seen; `null` for files that are copied into a store that has no page yet.
   * @returns the entity tag of each by its key; `null` when somebody else has published meanwhile, so that the rest is in vain.
   * @throws {PublishFailedException} when one could not be written. By then no other write is under way, so none can land
   *   on top of the next pass.
   */
  async writeFiles(
    files: readonly IPlannedFile[],
    guard: IWriteGuard,
  ): Promise<Map<string, string> | null>;
  async writeFiles(files: readonly IPlannedFile[], guard: null): Promise<Map<string, string>>;
  async writeFiles(
    files: readonly IPlannedFile[],
    guard: IWriteGuard | null,
  ): Promise<Map<string, string> | null> {
    const entityTags = new Map<string, string>();
    for (const stage of stagesInOrder) {
      const stageFiles = files.filter((file) => file.stage === stage);
      const isWhole = await this.writeStage(stageFiles, async (file) => {
        const entityTag =
          guard === null || isHashedKey(file.key)
            ? await this.writeFile(file)
            : await this.replaceFile(file, guard);
        if (entityTag !== null) entityTags.set(file.key, entityTag);
        return entityTag !== null;
      });
      if (!isWhole) return null;
    }
    return entityTags;
  }

  /**
   * Writes the files of one stage, the next one as soon as one is done. After a failure or a refusal none is begun.
   *
   * @param files - the files.
   * @param write - writes one; false when the rest is in vain.
   * @returns whether all were written; rejects with the first failure. By then no write is under way.
   */
  private async writeStage(
    files: readonly IPlannedFile[],
    write: (file: IPlannedFile) => Promise<boolean>,
  ): Promise<boolean> {
    const waiting = files.values();
    let isStopped = false;
    const writeWaiting = async (): Promise<boolean> => {
      for (const file of waiting) {
        const isWritten = await write(file).catch((error: unknown) => {
          isStopped = true;
          throw error;
        });
        if (!isWritten) isStopped = true;
        if (isStopped) return isWritten;
      }
      return true;
    };
    const writers = Array.from({ length: writesAtOnce }, writeWaiting);
    await Promise.allSettled(writers);
    return (await Promise.all(writers)).every((isWritten) => isWritten);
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

  /**
   * Replaces the version of a file that this writer has seen.
   *
   * @returns the new entity tag; `null` when the file was replaced by somebody who has published since. While nobody has, another
   *   writer is at work too, and the commit decides between the two: then the file is written over that one's.
   */
  private async replaceFile(
    { body, key }: IPlannedFile,
    guard: IWriteGuard,
  ): Promise<string | null> {
    let knownTag = guard.listing.files.get(key)?.entityTag;
    for (let tries = 0; tries < publishTimes.maximumRounds; tries += 1) {
      const condition =
        knownTag === undefined ? ({ ifNoneMatch: '*' } as const) : { ifMatch: knownTag };
      const entityTag = await callPublishStore(`write "${key}"`, () =>
        this.target.write(key, body, { ...resolvePublishHeaders(key), ...condition }),
      );
      if (entityTag !== null) return entityTag;
      // From the file itself: a listing can be late, and some gateways list other tags than they compare with.
      knownTag = (await callPublishStore(`read "${key}"`, () => this.target.read(key)))?.entityTag;
      // Asked after the look at the file: what is there now is then of nobody who has published.
      if (!(await guard.isCurrent())) return null;
    }
    return null;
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
