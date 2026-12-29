import type { IDocumentValidator } from '@stainlex/monitor';
import type { IRandom } from '@stainlex/writer-kit';

import { drillRecordKey } from '../constants/drill-record-key.constant.js';
import { emergencyFileVersion } from '../constants/emergency-file-version.constant.js';
import type { EmergencyAction } from '../enums/emergency-action.enum.js';
import { DrillFailedException } from '../exceptions/drill-failed.exception.js';
import { EmergencyFieldRefusedException } from '../exceptions/emergency-field-refused.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IDrillRecord } from '../interfaces/i-drill-record.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { IEmergencyView } from '../interfaces/i-emergency-view.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { isOpeningAction, readFileTime } from './emergency-fields.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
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
   * @param random - for the ids.
   * @param generator - the version of stainlex.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly isEmergencyFile: IDocumentValidator<EmergencyFile>,
    private readonly random: IRandom,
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
   * @throws Error when a field has the wrong form.
   */
  createFile(
    { change, incidentId }: IEmergencyRequest,
    view: IEmergencyView,
    nowMs: number,
  ): EmergencyFile {
    const id = createStatusId(this.random);
    const document = {
      ...{ schemaVersion: emergencyFileVersion, id },
      at: new Date(resolveFileTime(view, incidentId, nowMs)).toISOString(),
      ...{ generator: this.generator, seen: view.files.map((file) => file.id) },
      incidentId: isOpeningAction(change.action) ? createStatusId(this.random) : incidentId,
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
    const key = toFileKey(file.id);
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
   * @param known - those that were read before. The others are added: `null` for one that is gone, or that this version
   *   cannot read.
   * @throws {PublishFailedException} when the store fails.
   */
  async readFiles(ids: readonly string[], known: KnownEmergencyFiles): Promise<void> {
    const newIds = ids.filter((id) => !known.has(id));
    for (let start = 0; start < newIds.length; start += batchSize) {
      const batch = newIds.slice(start, start + batchSize);
      const files = await Promise.all(batch.map((id) => this.readFile(id)));
      batch.forEach((id, place) => known.set(id, files[place] ?? null));
    }
  }

  /** Reads one file. */
  private async readFile(id: string): Promise<EmergencyFile | null> {
    const key = toFileKey(id);
    const stored = await callPublishStore(`read "${key}"`, () => this.target.read(key));
    const document = parseJson(stored?.text ?? '');
    const isReadable =
      this.isEmergencyFile(document) && document.id === id && listTimes(document).every(isTime);
    return isReadable ? document : null;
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

/** @returns the key of a file. */
function toFileKey(id: string): string {
  return `emergency/${id}.json`;
}

/**
 * Chooses the time of a new file: now, but later than the last change of the page, than every file its writer has seen, and
 * than the last update of its incident. If not, a laptop whose clock is five minutes behind would put its "resolved" before
 * the update it answers, and the incident would stay open.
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
  const seenMs = [
    model.changedAtMs,
    ...files.map(readFileTime),
    ...(event?.updates.map(({ displayAtMs }) => displayAtMs) ?? []),
  ];
  return Math.max(nowMs, ...seenMs.map((atMs) => atMs + 1));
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
