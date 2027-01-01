import { guardedFetchProblemWords } from '../constants/guarded-fetch-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { settingsLimits } from '../constants/settings-limits.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { IImageField, IImageReading } from '../interfaces/i-image-slot.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { ImageUploadService } from './image-upload.service.js';

/**
 * Fetches the images of the old page once and keeps them with the new one (F50, design part 3 §13 and §15).
 *
 * @remarks
 * The addresses come from the answer of the service, so they are a stranger's: they go through the guarded fetch, and what comes back
 * is taken only when its bytes are an image, as an upload is. What a server says about its answer is never believed.
 */
export class ImportImageService {
  /**
   * @param guardedFetch - calls addresses that are not our own.
   * @param uploads - looks at the bytes and stores them.
   */
  constructor(
    private readonly guardedFetch: IGuardedFetch,
    private readonly uploads: Pick<ImageUploadService, 'takeBytes'>,
  ) {}

  /**
   * Fetches one image.
   *
   * @param address - where it is.
   * @param slot - which image it is to be.
   * @param source - the service that gave the address.
   * @returns the key it is stored under; or `null` and why there is none.
   */
  async fetchImage(
    address: string,
    slot: Pick<IImageField, 'kinds'>,
    source: ImportSource,
  ): Promise<IImageReading> {
    const answer = await this.fetch(address);
    if (typeof answer === 'string') return { key: null, error: answer };
    if (answer.status !== 200) {
      return { key: null, error: importSourceWords[source].problems.imageNotGiven };
    }
    return this.uploads.takeBytes(Uint8Array.from(answer.body), slot, null);
  }

  /** @returns the answer; or why there is none, in words. */
  private async fetch(address: string): Promise<IGuardedAnswer | string> {
    try {
      return await this.guardedFetch.fetch({
        address,
        maxBytes: settingsLimits.imageBytes,
        timeoutMs: importRules.imageTimeoutMs,
      });
    } catch (error) {
      if (error instanceof GuardedFetchFailedException) {
        return guardedFetchProblemWords[error.problem];
      }
      throw error;
    }
  }
}
