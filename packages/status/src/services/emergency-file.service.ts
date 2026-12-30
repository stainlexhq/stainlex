import type { IDocumentValidator } from '@stainlex/monitor';

import { drillRecordKey } from '../constants/drill-record-key.constant.js';
import { emergencyFaults } from '../constants/emergency-faults.constant.js';
import { emergencyFileVersion } from '../constants/emergency-file-version.constant.js';
import { emergencyLimits } from '../constants/emergency-limits.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import type { EmergencyAction } from '../enums/emergency-action.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { DrillFailedException } from '../exceptions/drill-failed.exception.js';
import { EmergencyFieldRefusedException } from '../exceptions/emergency-field-refused.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IDrillRecord } from '../interfaces/i-drill-record.js';
import type {
  IEmergencyDocument,
  IEmergencyFileContext,
} from '../interfaces/i-emergency-document.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { IEmergencyView } from '../interfaces/i-emergency-view.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IStatusModuleParts } from '../interfaces/i-status-module-parts.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { isFarAhead, isOpeningAction, readFileTime } from './emergency-fields.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { toEmergencyKey } from './publish-key.function.js';
import { createStatusId } from './status-id.function.js';

/** How many files are read at a time. */
const batchSize = 8;

/** The files of `emergency/` by their ids; `null` for one that cannot be read. */
export type KnownEmergencyFiles = Map<string, EmergencyFile | null>;

/**
 * Makes, writes and reads the files in `emergency/` (F50, design part 1 §5.4, appendix §F).
 *
 * @remarks
 * Such a file is the record of a change. It is never written twice, never changed, and deleted only by the admin that has
 * taken it in. **All of it is public.**
 */
export class EmergencyFileService {
  /**
   * @param target - the public store.
   * @param isEmergencyFile - the compiled `emergencyFileSchema`.
   * @param parts - the clock, and the randomness for the ids.
   * @param generator - the version of stainlex.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly isEmergencyFile: IDocumentValidator<EmergencyFile>,
    private readonly parts: IStatusModuleParts,
    private readonly generator: string,
  ) {}

  /**
   * Makes the file of a change, without writing it.
   *
   * @param request - what is asked for.
   * @param view - what its writer has read: the file is later than all of it, also when the clock of this machine is behind.
   * @param nowMs - the present moment.
   * @returns the file, with an id of its own and, when it opens something, one for that.
   * @throws {EmergencyFieldRefusedException} when it holds a field its action does not take, which may be private.
   * @throws {ChangeRefusedException} when it would have to be dated more than a day ahead, which nobody would read.
   * @throws Error when a field has the wrong form.
   */
  createFile(
    { change, incidentId }: IEmergencyRequest,
    view: IEmergencyView,
    nowMs: number,
  ): EmergencyFile {
    const id = createStatusId(this.parts.random);
    const document = {
      ...{ schemaVersion: emergencyFileVersion, id },
      at: new Date(resolveFileTime(view, incidentId, nowMs)).toISOString(),
      ...{ generator: this.generator, pageId: view.model.page.id },
      incidentId: isOpeningAction(change.action) ? createStatusId(this.parts.random) : incidentId,
      ...{ action: change.action, fields: change.fields },
    };
    // What is checked is what will be read, and not an object with more in it than its text.
    const file: unknown = JSON.parse(JSON.stringify(document));
    this.assertAllowed(file, change.action);
    return file;
  }

  /**
   * Writes a file. From then on the change is on record.
   *
   * @remarks
   * A second try finds out what became of the first one when its answer was lost: the file has an id of its own, so one that
   * is there with the same text is this one.
   *
   * @param file - the file.
   * @throws {PublishFailedException} when the store fails twice. The file may be there all the same.
   */
  async recordFile(file: EmergencyFile): Promise<void> {
    const key = toEmergencyKey(file.id);
    const text = `${JSON.stringify(file)}\n`;
    const write = (): Promise<string | null> =>
      this.target.write(key, new TextEncoder().encode(text), {
        ...resolvePublishHeaders(key),
        ifNoneMatch: '*',
      });
    try {
      const entityTag = await write().catch(write);
      if (entityTag !== null || (await this.target.read(key))?.text === text) return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new PublishFailedException(
        `write "${key}"`,
        `${reason} The change may be on record all the same. Before you make it again, publish without the admin once, and look at the page.`,
      );
    }
    throw new PublishFailedException(`write "${key}"`, 'another file has its name.');
  }

  /**
   * Leaves the record of a drill in the store. That it can be written also shows that the key may write.
   *
   * @param nowMs - the present moment.
   * @returns the record.
   * @throws {DrillFailedException} when the store refuses it, or fails.
   */
  async recordDrill(nowMs: number): Promise<IDrillRecord> {
    const record = { at: new Date(nowMs).toISOString(), generator: this.generator };
    const body = new TextEncoder().encode(`${JSON.stringify(record)}\n`);
    try {
      await this.target.write(drillRecordKey, body, resolvePublishHeaders(drillRecordKey));
    } catch (error) {
      throw new DrillFailedException(error instanceof Error ? error.message : String(error));
    }
    return record;
  }

  /**
   * Reads the files that are not known yet.
   *
   * @param ids - the ids of the files in the store.
   * @param known - those that were read before. The others are added: `null` for one that is gone, or that does not count.
   * @param context - the page, and what the store holds.
   * @throws {PublishFailedException} when the store fails.
   */
  async readFiles(
    ids: readonly string[],
    known: KnownEmergencyFiles,
    context: IEmergencyFileContext,
  ): Promise<void> {
    const newIds = ids.filter((id) => !known.has(id));
    for (let start = 0; start < newIds.length; start += batchSize) {
      const batch = newIds.slice(start, start + batchSize);
      const documents = await Promise.all(batch.map((id) => this.readDocument(id, context)));
      batch.forEach((id, place) => known.set(id, documents[place]?.file ?? null));
    }
  }

  /**
   * Reads one file with its text.
   *
   * @param id - its id.
   * @param context - the page, and what the store holds.
   * @returns the file; `null` when it is gone, which is not the same as one that does not count.
   * @throws {PublishFailedException} when the store fails.
   */
  async readDocument(
    id: string,
    { files, pageId }: IEmergencyFileContext,
  ): Promise<IEmergencyDocument | null> {
    const key = toEmergencyKey(id);
    if (isTooLarge(files.get(key))) {
      return { id, text: '', file: null, fault: emergencyFaults.tooLarge };
    }
    const stored = await callPublishStore(`read "${key}"`, () => this.target.read(key));
    if (stored === null) return null;
    const { text } = stored;
    const document = parseJson(text);
    const isReadable =
      this.isEmergencyFile(document) && document.id === id && listTimes(document).every(isTime);
    if (!isReadable) return { id, text, file: null, fault: emergencyFaults.unreadable };
    const fault = this.findFault(document, pageId, files.get(key)?.modifiedAt);
    return { id, text, file: fault === '' ? document : null, fault };
  }

  /**
   * Tells whether a file is dated more than a day after the store got it: then the clock of this machine is far ahead. Only now
   * can that be found out, since nothing a command reads before has the time.
   *
   * @param file - a file that was just recorded.
   * @returns whether nobody will count it. Not when the store does not say when it got the file.
   */
  async isDatedAhead(file: EmergencyFile): Promise<boolean> {
    const key = toEmergencyKey(file.id);
    const files = await this.target.list('emergency/').catch(() => []);
    const stored = files.find((one) => one.key === key);
    return stored !== undefined && isFarAhead(readFileTime(file), stored.modifiedAt.getTime());
  }

  /**
   * Deletes a file that its own writer has just recorded, and that nobody counts.
   *
   * @param file - the file.
   * @throws {PublishFailedException} when the store fails.
   */
  async withdrawFile(file: EmergencyFile): Promise<void> {
    const key = toEmergencyKey(file.id);
    await callPublishStore(`delete "${key}"`, () => this.target.delete(key));
  }

  /**
   * @returns why a file that can be read does not count; empty when it does. One dated more than a day after the store got it
   *   never does, also when that day has come: a change nobody saw must not get on the page days later by itself.
   */
  private findFault(file: EmergencyFile, pageId: string, storedAt?: Date): string {
    if (file.pageId !== pageId) return emergencyFaults.otherPage;
    const nowMs = this.parts.clock.now().getTime();
    const knownMs = Math.min(nowMs, storedAt?.getTime() ?? nowMs);
    return isFarAhead(readFileTime(file), knownMs) ? emergencyFaults.tooFarAhead : '';
  }

  /** Refuses what is not a file, and names the field that has no place in it. */
  private assertAllowed(file: unknown, action: EmergencyAction): asserts file is EmergencyFile {
    if (this.isEmergencyFile(file)) {
      if (listTimes(file).every(isTime)) return;
      throw new Error('The change names a time that does not exist.');
    }
    const faults = this.isEmergencyFile.errors ?? [];
    const [refused] = faults.flatMap(({ params }) =>
      'additionalProperty' in params ? [String(params.additionalProperty)] : [],
    );
    if (refused !== undefined) throw new EmergencyFieldRefusedException(action, refused);
    const reasons = faults.map(({ instancePath, message }) => `"${instancePath}" ${message ?? ''}`);
    throw new Error(`The change has the wrong form: ${reasons.join(', ')}.`);
  }
}

/** @returns whether a file is not even read. */
function isTooLarge(file: IListedFile | undefined): boolean {
  return file !== undefined && file.sizeBytes > emergencyLimits.maximumBytes;
}

/**
 * Chooses the time of a new file: now, but later than the last change of the page, than every file its writer has seen, and
 * than the last update of its incident. If not, a laptop whose clock is five minutes behind would put its "resolved" before
 * the update it answers, and the incident would stay open.
 *
 * What is dated more than a day ahead is passed over, or one wrong clock would push the time of everything after it. Only the
 * incident's own updates cannot be.
 *
 * @param view - what the writer has read.
 * @param incidentId - the incident or downtime it is about, if there is one.
 * @param nowMs - the present moment.
 * @returns the time, in milliseconds since 1970.
 */
export function resolveFileTime(
  { files, model }: IEmergencyView,
  incidentId: string | null,
  nowMs: number,
): number {
  const event = model.events.find(({ id }) => id === incidentId);
  const seenMs = [model.changedAtMs, ...files.map(readFileTime)].filter(
    (atMs) => !isFarAhead(atMs, nowMs),
  );
  const ownMs = event?.updates.map(({ displayAtMs }) => displayAtMs) ?? [];
  const fileMs = Math.max(nowMs, ...[...seenMs, ...ownMs].map((atMs) => atMs + 1));
  if (isFarAhead(fileMs, nowMs)) throw new ChangeRefusedException(ChangeRefusal.clockBehind);
  return fileMs;
}

/** @returns every time a file names. */
function listTimes({ at, fields }: EmergencyFile): string[] {
  const times = [
    at,
    'startedAt' in fields ? fields.startedAt : undefined,
    'scheduledFor' in fields ? fields.scheduledFor : undefined,
    'scheduledUntil' in fields ? fields.scheduledUntil : undefined,
  ];
  return times.filter((time) => time !== undefined);
}

/** @returns whether a text is a moment there is, and not the 31st of February. */
function isTime(text: string): boolean {
  const atMs = Date.parse(text);
  return Number.isFinite(atMs) && new Date(atMs).toISOString() === text;
}

/** @returns what a text holds; `null` when it is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
