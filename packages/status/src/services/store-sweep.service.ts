import type { IClock } from '@stainlex/writer-kit';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import { isOwnKey } from './publish-key.function.js';

/**
 * Finds the files nobody will ever miss: what a stopped pass wrote and no later one listed (F50, design part 1 §5.1).
 *
 * @remarks
 * It takes only files whose key is one of stainlex's own. An owner's `robots.txt` stays, and so does everything in
 * `emergency/`, which is the only record of a change made without the admin.
 */
export class StoreSweepService {
  /** @param clock - the only source of now. */
  constructor(private readonly clock: IClock) {}

  /**
   * @param file - a file that `publish.json` names nowhere.
   * @returns whether it is stainlex's own and more than a day old. A younger one may belong to a pass under way, or be an image
   *   somebody has uploaded and not saved yet.
   */
  isLeftBehind({ key, modifiedAt }: IListedFile): boolean {
    const ageMs = this.clock.now().getTime() - modifiedAt.getTime();
    return isOwnKey(key) && ageMs > publishTimes.droppedFileMs;
  }
}
