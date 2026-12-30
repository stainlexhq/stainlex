import type { IClock } from '@stainlex/writer-kit';

import { publishManifestVersion } from '../constants/publish-manifest-version.constant.js';
import { publishTimes } from '../constants/publish-times.constant.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishedState } from '../interfaces/i-published-state.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';

const manifestKey = 'publish.json';
const liveKey = 'live.json';

/**
 * Reads and writes the two files that say what is live (F50, design part 1 §5.1, steps 1, 5 and 7): `publish.json` for
 * whoever publishes, and `live.json` for the open pages.
 */
export class PublishManifestService {
  /**
   * @param target - the public store.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly clock: IClock,
  ) {}

  /**
   * Reads what is live.
   *
   * @returns the state. A `publish.json` that is damaged counts as none, but keeps its entity tag: the pass then writes
   *   every file, and mends it with its commit, instead of leaving the page as it is until a person looks.
   * @throws {ModelTooNewException} when a newer stainlex wrote it.
   * @throws {PublishFailedException} when the store cannot be read.
   */
  async readState(): Promise<IPublishedState> {
    const file = await callPublishStore(`read "${manifestKey}"`, () =>
      this.target.read(manifestKey),
    );
    if (file === null) return { manifest: null, entityTag: null };
    return { manifest: parseManifest(file.text), entityTag: file.entityTag };
  }

  /**
   * Completes a `publish.json`.
   *
   * @param content - what is live.
   * @returns the document, dated now.
   */
  createManifest(content: Omit<IPublishManifest, 'schemaVersion' | 'writtenAt'>): IPublishManifest {
    return {
      schemaVersion: publishManifestVersion,
      writtenAt: this.clock.now().toISOString(),
      ...content,
    };
  }

  /**
   * Commits a pass: from here on its files are the page.
   *
   * @param manifest - what is live now.
   * @param replacedTag - the entity tag of the `publish.json` the pass began with; `null` when there was none.
   * @returns false when somebody else has written it since, and nothing was committed.
   * @throws {PublishFailedException} when the store fails.
   */
  async commit(manifest: IPublishManifest, replacedTag: string | null): Promise<boolean> {
    const entityTag = await callPublishStore(`write "${manifestKey}"`, () =>
      this.target.write(manifestKey, toBody(manifest), {
        ...resolvePublishHeaders(manifestKey),
        ...toCondition(replacedTag),
      }),
    );
    return entityTag !== null;
  }

  /**
   * Tells the open pages which serial number is live, and that somebody still looks after the page.
   *
   * @remarks
   * A writer that was held up, or that knows only an older page, must not take back what another has said since. So the file is
   * read first, and replaced only as it was read, and never when it names a higher number.
   *
   * @param serial - the committed serial number.
   * @param writer - who confirms it.
   * @throws {PublishFailedException} when the store fails.
   */
  async confirm(serial: number, writer: ILiveDocument['writer']): Promise<void> {
    const document: ILiveDocument = { serial, checkedAt: this.clock.now().toISOString(), writer };
    for (let tries = 0; tries < publishTimes.maximumRounds; tries += 1) {
      const live = await this.readLive();
      const isSaidSince = tries > 0 && live.serial === serial;
      if (live.serial > serial || isSaidSince) return;
      const options = { ...resolvePublishHeaders(liveKey), ...toCondition(live.entityTag) };
      const entityTag = await callPublishStore(`write "${liveKey}"`, () =>
        this.target.write(liveKey, toBody(document), options),
      );
      if (entityTag !== null) return;
    }
  }

  /**
   * Reads when the admin last confirmed the page.
   *
   * @returns the time, in milliseconds since 1970; `null` when `live.json` is missing or damaged, or somebody else wrote it
   *   last.
   * @throws {PublishFailedException} when the store cannot be read.
   */
  async readAdminCheck(): Promise<number | null> {
    const stored = await callPublishStore(`read "${liveKey}"`, () => this.target.read(liveKey));
    const document = stored === null ? null : parseJson(stored.text);
    if (typeof document !== 'object' || document === null) return null;
    if (!('writer' in document) || document.writer !== 'admin') return null;
    const checkedAtMs = 'checkedAt' in document ? Date.parse(String(document.checkedAt)) : NaN;
    return Number.isNaN(checkedAtMs) ? null : checkedAtMs;
  }

  /** Reads which serial number the open pages are told. */
  private async readLive(): Promise<ILiveStanding> {
    const stored = await callPublishStore(`read "${liveKey}"`, () => this.target.read(liveKey));
    return stored === null
      ? { serial: -1, entityTag: null }
      : { serial: readSerial(stored.text), entityTag: stored.entityTag };
  }
}

/** What `live.json` says now. */
interface ILiveStanding {
  /** -1 when there is no such file, or nobody can read it. */
  serial: number;
  entityTag: string | null;
}

/** @returns the condition of a write that replaces the version with that tag, or creates the file when there was none. */
function toCondition(replacedTag: string | null): Pick<IPublishOptions, 'ifMatch' | 'ifNoneMatch'> {
  return replacedTag === null ? { ifNoneMatch: '*' } : { ifMatch: replacedTag };
}

/** @returns the serial number a `live.json` names; -1 when it cannot be read. */
function readSerial(text: string): number {
  const document = parseJson(text);
  const isNumbered = typeof document === 'object' && document !== null && 'serial' in document;
  return isNumbered && Number.isSafeInteger(document.serial) ? Number(document.serial) : -1;
}

/** @returns a document as the bytes of its file. */
function toBody(document: IPublishManifest | ILiveDocument): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${JSON.stringify(document)}\n`);
}

/**
 * Reads a `publish.json`.
 *
 * @param text - the file's text.
 * @returns the document; `null` when the text is not one.
 * @throws {ModelTooNewException} when a newer stainlex wrote it.
 */
export function parseManifest(text: string): IPublishManifest | null {
  const document = parseJson(text);
  if (typeof document !== 'object' || document === null) return null;
  if (!('schemaVersion' in document) || typeof document.schemaVersion !== 'number') return null;
  if (document.schemaVersion > publishManifestVersion) {
    const generator = 'generator' in document ? String(document.generator) : null;
    throw new ModelTooNewException(document.schemaVersion, publishManifestVersion, generator);
  }
  return isManifest(document) ? document : null;
}

/** @returns what a text holds; `null` when it is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Tells whether an object has what a pass takes from a `publish.json`. */
function isManifest(document: object): document is IPublishManifest {
  return (
    'serial' in document &&
    Number.isSafeInteger(document.serial) &&
    'changedAtMs' in document &&
    Number.isSafeInteger(document.changedAtMs) &&
    hasFileLists(document)
  );
}

/** Tells whether an object says which files are published, and which not any more. */
function hasFileLists(document: object): boolean {
  return (
    'files' in document &&
    isObject(document.files) &&
    'dropped' in document &&
    isObject(document.dropped) &&
    'images' in document &&
    Array.isArray(document.images)
  );
}

/** Tells whether a value is an object. */
function isObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}
