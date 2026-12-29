import type { IClock } from '@stainlex/writer-kit';

import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IOpenPass } from '../interfaces/i-open-pass.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { resolveNextSerial } from './resolve-next-serial.function.js';

/** How many writers can want the same number at once before something else must be wrong. */
const maximumTries = 100;

/**
 * Gives each publishing pass a serial number that no other pass has (F50, design part 1 §5.1).
 *
 * @remarks
 * An open page takes two pages with one number for the same page, so two writers must never share one, not even within a
 * second. Before a pass writes anything a reader sees, it creates `passes/<serial>.json`, which the store lets only one
 * writer do. The file is deleted when the pass has ended. So it also tells every other writer that a pass is under way, or
 * was stopped.
 *
 * **Read `publish.json` again after {@link claim}.** The file of a pass that ended is gone, so its number could be claimed a
 * second time by a writer that looked at the store before that pass began. Then `publish.json` has changed since, and the
 * writer has to start again.
 */
export class PublishNumberService {
  /**
   * @param target - the public store.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly clock: IClock,
  ) {}

  /**
   * Takes the next free number.
   *
   * @param lastSerial - the highest number this writer knows of.
   * @returns the number.
   * @throws {PublishFailedException} when the store fails, or refuses every number.
   */
  async claim(lastSerial: number): Promise<number> {
    const now = this.clock.now();
    const firstSerial = resolveNextSerial(lastSerial, now.getTime());
    for (let serial = firstSerial; serial < firstSerial + maximumTries; serial += 1) {
      const key = toPassKey(serial);
      const body = new TextEncoder().encode(
        `${JSON.stringify({ serial, startedAt: now.toISOString() })}\n`,
      );
      const entityTag = await callPublishStore(`write "${key}"`, () =>
        this.target.write(key, body, { ...resolvePublishHeaders(key), ifNoneMatch: '*' }),
      );
      if (entityTag !== null) return serial;
    }
    throw new PublishFailedException(
      `write "${toPassKey(firstSerial)}"`,
      'it refused every new file, as if each were there already.',
    );
  }

  /**
   * Ends passes.
   *
   * @param serials - their numbers, all of them lower than or the same as the published one.
   * @throws {PublishFailedException} when the store fails.
   */
  async release(serials: ReadonlySet<number>): Promise<void> {
    for (const serial of serials) {
      const key = toPassKey(serial);
      await callPublishStore(`delete "${key}"`, () => this.target.delete(key));
    }
  }
}

/** @returns the key of a pass's file. */
function toPassKey(serial: number): string {
  return `passes/${String(serial)}.json`;
}

/**
 * Reads what a listing says about a pass.
 *
 * @param key - a file's key.
 * @param modifiedAt - when it was written.
 * @returns the pass; `null` when the file is not one of a pass.
 */
export function readOpenPass(key: string, modifiedAt: Date): IOpenPass | null {
  const serial = Number(/^passes\/(\d+)\.json$/.exec(key)?.[1]);
  return Number.isSafeInteger(serial) ? { serial, startedAtMs: modifiedAt.getTime() } : null;
}
