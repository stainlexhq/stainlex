import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IDocumentValidator } from '@stainlex/monitor';

import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPageCopies, IPageCopy } from '../interfaces/i-page-copies.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IOldPageStore, IPageMoveRequest } from '../interfaces/i-page-move.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { toShellLine } from './npx-line.function.js';
import { isRecordedChange } from './publish-key.function.js';
import { parseManifest } from './publish-manifest.service.js';
import { parseSiteModelText } from './site-model-text.function.js';

const noPlace: IPageCopies = { copies: [], faults: [], diagnostics: [] };

/**
 * Finds the copies of a page that moves without the admin (F50, design appendix §C, `publish --to`): in its old store and at
 * its public address. The page moves because something is down, so either may fail, and one is enough.
 */
export class PageCopiesService {
  /** @param isSiteModel - the compiled `siteModelSchema`. */
  constructor(private readonly isSiteModel: IDocumentValidator<ISiteModel>) {}

  /**
   * Reads both places at once.
   *
   * @param places - the old store and the public address.
   * @returns the copies, the newest first, and a warning for each place that failed.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async findCopies({
    oldStore,
    publicSource,
  }: Pick<IPageMoveRequest, 'oldStore' | 'publicSource'>): Promise<IPageCopies> {
    const readings = await Promise.all([
      oldStore === null ? noPlace : this.readOldStore(oldStore),
      publicSource === null ? noPlace : this.readPublicAddress(publicSource),
    ]);
    return {
      // Of two that are the same the old store is the first.
      copies: readings
        .flatMap(({ copies }) => copies)
        .sort((one, other) => other.manifest.serial - one.manifest.serial),
      faults: readings.flatMap(({ faults }) => faults),
      diagnostics: readings.flatMap(({ diagnostics }) => diagnostics),
    };
  }

  /** Reads the old store, which knows more than readers do: changes that are on record and not published yet. */
  private readOldStore(store: IOldPageStore): Promise<IPageCopies> {
    const line = toShellLine(
      ...['stainlex', 'status', 'publish', '--without-admin', '--store', store.address],
    );
    return readPlace(
      async () => {
        const copy = await this.readCopy(store);
        const stored = await store.list('emergency/');
        const recordedKeys = stored.filter(isRecordedChange).map(({ key }) => key);
        return { ...copy, changeKeys: [...copy.changeKeys, ...recordedKeys] };
      },
      (reason) => `The old store ${store.address} could not be read: ${reason}`,
      `Changes that are on record there and that readers do not see yet were not taken along. When it can be read again, run "${line}" with the key of that store, then this command once more.`,
    );
  }

  /** Reads the public address, which may show another, newer store already. */
  private readPublicAddress(source: IPageFileSource): Promise<IPageCopies> {
    return readPlace(
      () => this.readCopy(source),
      (reason) => `${source.address} did not give the page: ${reason}`,
      'So it was not checked whether readers have a newer page than the old store.',
    );
  }

  /** Reads what is published at a place. */
  private async readCopy(source: IPageFileSource): Promise<IPageCopy> {
    const manifest = parseManifest(await readText(source, 'publish.json'));
    if (manifest === null) throw new Error('its publish.json is not the list of a page');
    const text = await readText(source, `site/${manifest.site}.json`);
    const model = parseSiteModelText(text, this.isSiteModel);
    const changeKeys = model.emergencyIds.map((id) => `emergency/${id}.json`);
    return { source, manifest, model, changeKeys };
  }
}

/** Reads a place; a failure becomes a warning, but for a page of a newer stainlex, which nothing here can move. */
async function readPlace(
  read: () => Promise<IPageCopy>,
  describe: (reason: string) => string,
  consequence: string,
): Promise<IPageCopies> {
  try {
    return { ...noPlace, copies: [await read()] };
  } catch (error) {
    if (error instanceof ModelTooNewException) throw error;
    const fault = describe(readReason(error));
    return { copies: [], faults: [fault], diagnostics: [toWarning(`${fault} ${consequence}`)] };
  }
}

/** @returns why something failed, as the end of a sentence. */
function readReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const reason = error instanceof PublishFailedException ? error.reason : message;
  return reason.endsWith('.') ? reason : `${reason}.`;
}

/** @returns the warning of a place that failed. */
function toWarning(message: string): IDiagnostic {
  return {
    ...{ code: 'Status/OldPagesMissing', severity: DiagnosticSeverity.warning, message },
    location: { spec: null, config: null, surface: null },
    ...{ target: null, fix: null },
  };
}

/** Reads a file as text. */
async function readText(source: IPageFileSource, key: string): Promise<string> {
  const bytes = await source.readBytes(key);
  if (bytes === null) throw new Error(`there is no ${key}`);
  return new TextDecoder().decode(bytes);
}
