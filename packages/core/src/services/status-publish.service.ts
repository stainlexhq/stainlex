import { readdir } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import type { IDiagnostic } from '@stainlex/diagnostics';
import {
  type IOldStore,
  type IPageFileSource,
  type IPublishTarget,
  type IStatusStore,
  type IStorePublishOutcome,
  LeaseName,
  leaseTimes,
  PublicPageSourceService,
} from '@stainlex/status';
import { FolderPublishTarget, parseStoreAddress } from '@stainlex/status-runners';

import { PageRestoredException } from '../exceptions/page-restored.exception.js';
import { PreviewFolderRefusedException } from '../exceptions/preview-folder-refused.exception.js';
import { PublishLeaseHeldException } from '../exceptions/publish-lease-held.exception.js';
import type { IStatusPreviewRequest } from '../interfaces/i-status-preview-request.js';
import type { IStatusPublishParts } from '../interfaces/i-status-publish-parts.js';
import type { IStatusPublishRequest } from '../interfaces/i-status-publish-request.js';

/** The row of the lease somebody else holds. */
interface ILeaseRow {
  holder: string;
  expiresAt: number;
}

/** Publishes the page once from a database file, or writes it to a folder to look at (F50, design appendix §C). */
export class StatusPublishService {
  /** @param parts - the publisher and the adapters. */
  constructor(private readonly parts: IStatusPublishParts) {}

  /**
   * Publishes the page.
   *
   * @remarks
   * It takes the lease of the server's own publishing, so the two never run at once. A dry run writes nothing at all, so it
   * takes none.
   *
   * @param request - which page, and where to.
   * @returns how it ended.
   * @throws {PublishLeaseHeldException} when somebody else publishes right now.
   * @throws {StatusStoreRefusedException} when the store cannot be used.
   * @throws {StatusPageMissingException} before the set-up.
   * @throws {PageRestoredException} until an owner has looked at a restored page.
   * @throws {DatabaseBehindException} when the page has changes that are not in this database.
   */
  async publish(request: IStatusPublishRequest): Promise<IStorePublishOutcome> {
    const { directory, isDryRun, isOtherStore, isPlain, publicUrl, storeAddress } = request;
    const { generator, httpRequester, isEmergencyFile, pageStoreService } = this.parts;
    const notes: IDiagnostic[] = [];
    const target = pageStoreService.open(storeAddress, directory, (note) => notes.push(note));
    const source = isOtherStore ? new PublicPageSourceService(publicUrl, httpRequester) : null;
    const run = async (store: IStatusStore): Promise<IStorePublishOutcome> => {
      // Wherever it goes: what a restore lacks is taken back by the server alone.
      if (!isDryRun) await this.assertNotRestored(store);
      if (!isDryRun && isOtherStore) await pageStoreService.assertFits(target, storeAddress);
      if (!isDryRun && !isOtherStore) {
        await pageStoreService.assertFirstStoreFits(store, target, storeAddress);
      }
      return this.parts.statusModule.createStorePublish().publish({
        ...{ store, target, source, isDryRun, isEmergencyFile },
        oldStore: isOtherStore ? this.openOldStore(request) : null,
        settings: { publicUrl, generator, isPlain },
      });
    };
    const outcome = await this.withStore(request.databasePath, (store) =>
      isDryRun ? run(store) : this.runUnderLease(store, () => run(store)),
    );
    return { ...outcome, diagnostics: [...notes, ...outcome.diagnostics] };
  }

  /**
   * Writes the whole page to a folder, as it would be published now. Nothing else is written, the database included.
   *
   * @param request - which page, and the folder.
   * @returns how it ended.
   * @throws {PreviewFolderRefusedException} when the folder is the page's own store, or holds something else.
   * @throws {StatusPageMissingException} before the set-up.
   */
  async preview(request: IStatusPreviewRequest): Promise<IStorePublishOutcome> {
    const { databasePath, folder, publicUrl } = request;
    await this.assertPreviewFolder(request);
    return this.withStore(databasePath, (store) =>
      this.parts.statusModule.createStorePublish().publish({
        store,
        target: new FolderPublishTarget(folder),
        settings: { publicUrl, generator: this.parts.generator },
        source: this.openOwnStore(request),
        oldStore: null,
        isDryRun: false,
        isEmergencyFile: null,
      }),
    );
  }

  /**
   * Opens the page's own store beside the new one. The key in the variables is that of the new store, so it often does not open:
   * the first read says so.
   */
  private openOldStore({ ownStore }: IStatusPublishRequest): IOldStore | null {
    if (ownStore === null) return null;
    const { address, directory } = ownStore;
    const open = (): IPublishTarget =>
      this.parts.pageStoreService.open(address, directory, () => undefined);
    return {
      address,
      list: async (prefix) => open().list(prefix),
      readBytes: async (key) => open().readBytes(key),
    };
  }

  /** Refuses a restored page, which only the server catches up with the public one. */
  private async assertNotRestored({ reader }: IStatusStore): Promise<void> {
    const restored = await reader.readAll({
      sql: 'SELECT 1 FROM publication WHERE restoredAt IS NOT NULL',
      values: [],
    });
    if (restored.length > 0) throw new PageRestoredException();
  }

  /** Reads the page's own store. It is opened by the first read, so that a wrong key only leaves out what it holds. */
  private openOwnStore({ configDirectory, publishTo }: IStatusPreviewRequest): IPageFileSource {
    return {
      address: publishTo,
      readBytes: async (key) =>
        this.parts.pageStoreService
          .open(publishTo, configDirectory, () => undefined)
          .readBytes(key),
    };
  }

  /** Refuses a folder in which a preview would change what readers get, or write among somebody's own files. */
  private async assertPreviewFolder({
    configDirectory,
    folder,
    publishTo,
  }: IStatusPreviewRequest): Promise<void> {
    if (parseStoreAddress(publishTo) === null) {
      const pageFolder = resolve(configDirectory, publishTo);
      if (isInside(folder, pageFolder) || isInside(pageFolder, folder)) {
        throw new PreviewFolderRefusedException(folder, 'Readers get the page from there.');
      }
    }
    const names = await readdir(folder).catch((error: NodeJS.ErrnoException): string[] => {
      if (error.code === 'ENOENT') return [];
      throw new PreviewFolderRefusedException(folder, 'It is not a folder that can be read.');
    });
    // An earlier preview has a publish.json, and is brought up to date.
    if (names.length > 0 && !names.includes('publish.json')) {
      throw new PreviewFolderRefusedException(folder, 'There are other files in it.');
    }
  }

  /** Opens the database for as long as some work takes. */
  private async withStore<T>(
    databasePath: string,
    work: (store: IStatusStore) => Promise<T>,
  ): Promise<T> {
    const database = await this.parts.openDatabase(databasePath);
    try {
      return await work(this.parts.statusModule.createStore(database));
    } finally {
      database.close();
    }
  }

  /** Does the work of the one publisher this database may have at a time. */
  private async runUnderLease<T>(store: IStatusStore, work: () => Promise<T>): Promise<T> {
    const lease = await store.leases.take(LeaseName.publish);
    if (lease === null) throw await this.describeHolder(store);
    // A renewal that fails lets the lease run out, and a pass is safe to run beside another.
    const renewal = setInterval(
      () => void store.leases.renew(lease).catch(() => false),
      leaseTimes.durationMs / 4,
    );
    try {
      return await work();
    } finally {
      clearInterval(renewal);
      await store.leases.giveUp(lease);
    }
  }

  /** @returns the refusal that names who has the lease. */
  private async describeHolder({ reader }: IStatusStore): Promise<PublishLeaseHeldException> {
    const [row] = await reader.readAll<ILeaseRow>({
      sql: 'SELECT holder, expiresAt FROM lease WHERE id = ?1',
      values: [LeaseName.publish],
    });
    const heldUntil = row === undefined ? this.parts.clock.now() : new Date(row.expiresAt);
    return new PublishLeaseHeldException(row?.holder ?? 'given up just now', heldUntil);
  }
}

/** Whether a folder is another one, or somewhere in it. */
function isInside(folder: string, outerFolder: string): boolean {
  const path = relative(outerFolder, folder);
  return path.split(sep)[0] !== '..' && !isAbsolute(path);
}
