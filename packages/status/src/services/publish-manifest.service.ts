import type { IClock } from '@stainlex/writer-kit';

import { publishManifestVersion } from '../constants/publish-manifest-version.constant.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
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
   * Commits a pass: from here on its files are the page.
   *
   * @param manifest - what is live now.
   * @param replacedTag - the entity tag of the `publish.json` the pass began with; `null` when there was none.
   * @returns false when somebody else has written it since, and nothing was committed.
   * @throws {PublishFailedException} when the store fails.
   */
  async commit(
    manifest: Omit<IPublishManifest, 'schemaVersion' | 'writtenAt'>,
    replacedTag: string | null,
  ): Promise<boolean> {
    const document: IPublishManifest = {
      schemaVersion: publishManifestVersion,
      writtenAt: this.clock.now().toISOString(),
      ...manifest,
    };
    const condition =
      replacedTag === null ? ({ ifNoneMatch: '*' } as const) : { ifMatch: replacedTag };
    const entityTag = await callPublishStore(`write "${manifestKey}"`, () =>
      this.target.write(manifestKey, toBody(document), {
        ...resolvePublishHeaders(manifestKey),
        ...condition,
      }),
    );
    return entityTag !== null;
  }

  /**
   * Tells the open pages which serial number is live, and that somebody still looks after the page.
   *
   * @param serial - the committed serial number.
   * @param writer - who confirms it.
   * @throws {PublishFailedException} when the store fails.
   */
  async confirm(serial: number, writer: ILiveDocument['writer']): Promise<void> {
    const document: ILiveDocument = { serial, checkedAt: this.clock.now().toISOString(), writer };
    await callPublishStore(`write "${liveKey}"`, () =>
      this.target.write(liveKey, toBody(document), resolvePublishHeaders(liveKey)),
    );
  }
}

/** @returns a document as the bytes of its file. */
function toBody(document: IPublishManifest | ILiveDocument): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${JSON.stringify(document)}\n`);
}

/** @returns the document; `null` when the text is not a `publish.json`. */
function parseManifest(text: string): IPublishManifest | null {
  const document = parseJson(text);
  if (typeof document !== 'object' || document === null) return null;
  if (!('schemaVersion' in document) || typeof document.schemaVersion !== 'number') return null;
  if (document.schemaVersion > publishManifestVersion) {
    throw new ModelTooNewException(document.schemaVersion, publishManifestVersion);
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
    'files' in document &&
    typeof document.files === 'object' &&
    document.files !== null
  );
}
