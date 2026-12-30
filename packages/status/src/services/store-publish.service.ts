import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { PageUnreadableException } from '../exceptions/page-unreadable.exception.js';
import { StatusPageMissingException } from '../exceptions/status-page-missing.exception.js';
import type { IOldPageCopy } from '../interfaces/i-old-page-copy.js';
import type { IOldPageStore } from '../interfaces/i-page-move.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPassParts } from '../interfaces/i-publish-pass-parts.js';
import type { IStorePublishOutcome } from '../interfaces/i-store-publish-outcome.js';
import type { IStorePublishRequest } from '../interfaces/i-store-publish-request.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { DryRunPublishTarget } from './dry-run.publish-target.js';
import { DatabaseStandingService } from './database-standing.service.js';
import type { OldPageCopyService } from './old-page-copy.service.js';
import { parseManifest, PublishManifestService } from './publish-manifest.service.js';
import type { PublishPassService } from './publish-pass.service.js';
import { RecordedChangeCopyService } from './recorded-change-copy.service.js';

/** The code of the warning that files could not be copied. */
const missingCode = 'Status/OldPagesMissing';

/** How many files the warning names. */
const namedFileCount = 5;

/** What decides whether a page may move. */
type MoveGuard = Pick<IStorePublishRequest, 'isDryRun' | 'isOlderAllowed' | 'oldStore' | 'store'>;

/** The page of the database. */
interface IPageIdRow {
  id: string;
}

/**
 * Publishes the page once for a command on the host (F50, design appendix §C): to its own store, to another one, to a folder
 * to look at, or nowhere.
 *
 * @remarks
 * It is the pass of the server with another store, so a page looks the same whoever publishes it. Only a pass to the page's
 * own store is noted in the database: the notes say what is public there, and the server trusts them.
 *
 * **Changes made without the admin are taken in wherever the page goes** (F50, design part 1 §5.4), or it would lose them: those
 * in the store it goes to, and those the public page holds. A preview and a dry run write nothing, so they leave them out.
 */
export class StorePublishService {
  /**
   * @param createPass - makes the publisher of a page.
   * @param copies - copies what the database cannot draw.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly createPass: (parts: IPublishPassParts) => Pick<PublishPassService, 'publish'>,
    private readonly copies: OldPageCopyService,
    private readonly clock: IClock,
  ) {}

  /**
   * Publishes the page.
   *
   * @param request - from where and to where.
   * @returns how it ended.
   * @throws {StatusPageMissingException} before the set-up.
   * @throws {PublishFailedException} when the store failed.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   * @throws {DatabaseBehindException} when the page has changes that are not in this database.
   * @throws {PageUnreadableException} when nobody can tell, and nobody has allowed it.
   */
  async publish(request: IStorePublishRequest): Promise<IStorePublishOutcome> {
    const pageId = await this.requirePageId(request.store.reader);
    if (!request.isDryRun) {
      return { ...(await this.publishTo(request, pageId, request.target)), plannedChanges: null };
    }
    const target = new DryRunPublishTarget(request.target, this.clock);
    const outcome = await this.publishTo(request, pageId, target);
    return {
      ...outcome,
      // The others say what a pass did, and nothing was done.
      diagnostics: outcome.diagnostics.filter(({ code }) => code === missingCode),
      plannedChanges: await target.listChanges(),
    };
  }

  /** Copies what the database cannot draw, when the page moves, and runs the pass. */
  private async publishTo(
    { oldStore, settings, source, store, ...request }: IStorePublishRequest,
    pageId: string,
    target: IPublishTarget,
  ): Promise<Omit<IStorePublishOutcome, 'plannedChanges'>> {
    const isEmergencyFile = request.isDryRun ? null : request.isEmergencyFile;
    const parts = { store, target, isEmergencyFile, settings: { ...settings, pageId } };
    if (source === null) {
      const outcome = await this.createPass({ ...parts, isNoted: !request.isDryRun }).publish();
      return { ...outcome, copiedCount: 0, missingKeys: [] };
    }
    // A preview shows what is in the database, whatever that is.
    if (request.isEmergencyFile !== null) {
      await this.assertNotBehind({ ...request, oldStore, store }, pageId, source);
    }
    const recorded = await this.copyRecorded(oldStore, target);
    const isTakingIn = isEmergencyFile !== null;
    const copy = await this.copies.copyMissing({
      pageId,
      reader: store.reader,
      source,
      target,
      isTakingIn,
    });
    const { carriedFiles, copiedCount, isListRead } = copy;
    const outcome = await this.createPass({ ...parts, isNoted: false, carriedFiles }).publish();
    const missingKeys = await this.listMissingKeys(copy, target);
    const diagnostics = [
      ...outcome.diagnostics,
      ...recorded.diagnostics,
      ...buildMissingWarning(missingKeys, isListRead, source.address),
    ];
    return {
      ...{ ...outcome, diagnostics, missingKeys },
      copiedCount: copiedCount + recorded.copiedCount,
    };
  }

  /** Refuses to move a page that has changes this database lacks, or may have. */
  private async assertNotBehind(
    { isDryRun, isOlderAllowed, oldStore, store }: MoveGuard,
    pageId: string,
    source: IPageFileSource,
  ): Promise<void> {
    const manifest =
      (await readSourceManifest(source)) ??
      (oldStore === null ? null : await readSourceManifest(oldStore));
    if (manifest !== null || !isOlderAllowed) {
      const standings = new DatabaseStandingService(store, this.clock, !isDryRun);
      await standings.assertNotBehind(pageId, manifest);
      if (manifest === null) throw new PageUnreadableException(source.address);
    }
  }

  /** Copies the changes that are on record in the old store. */
  private copyRecorded(
    oldStore: IOldPageStore | null,
    target: IPublishTarget,
  ): ReturnType<RecordedChangeCopyService['copy']> {
    return oldStore === null
      ? Promise.resolve({ copiedCount: 0, diagnostics: [] })
      : new RecordedChangeCopyService().copy(oldStore, target);
  }

  /** Reads which page the database holds. */
  private async requirePageId(reader: IStatusReader): Promise<string> {
    const [page] = await reader.readAll<IPageIdRow>({
      sql: 'SELECT id FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    if (page === undefined) throw new StatusPageMissingException();
    return page.id;
  }

  /** Finds which of the files that could not be read the page still lacks: the database draws most months itself. */
  private async listMissingKeys(
    { unreadKeys }: IOldPageCopy,
    target: IPublishTarget,
  ): Promise<string[]> {
    const { manifest } = await new PublishManifestService(target, this.clock).readState();
    return unreadKeys.filter((key) => !(key in (manifest?.files ?? {}))).sort();
  }
}

/**
 * Builds the warning that the new store lacks files.
 *
 * @param missingKeys - the files.
 * @param isListRead - whether the list of the published files could be read, without which there may be more.
 * @param address - from where they were to be copied.
 * @returns the warning; nothing when the store has all that is known of.
 */
export function buildMissingWarning(
  missingKeys: readonly string[],
  isListRead: boolean,
  address: string,
): IDiagnostic[] {
  if (missingKeys.length === 0 && isListRead) return [];
  const count = missingKeys.length;
  const otherCount = count - namedFileCount;
  const names = missingKeys.slice(0, namedFileCount).join(', ');
  const others = otherCount > 0 ? ` and ${String(otherCount)} more` : '';
  const files =
    count === 0
      ? ''
      : `${String(count)} old ${count === 1 ? 'page or image' : 'pages or images'} could not be copied from ${address} and ${count === 1 ? 'is' : 'are'} missing: ${names}${others}. `;
  const list = isListRead
    ? ''
    : `The list of the published pages at ${address} could not be read. All pages the database knows were drawn from it, but nobody can tell whether there were others. `;
  return [
    {
      code: missingCode,
      severity: DiagnosticSeverity.warning,
      message: `${files}${list}Run the command again when ${address} answers.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    },
  ];
}

/**
 * @returns the `publish.json` of a place; `null` when it cannot be read, as when its store is down.
 */
async function readSourceManifest(source: IPageFileSource): Promise<IPublishManifest | null> {
  const bytes = await source.readBytes('publish.json').catch(() => null);
  return bytes === null ? null : parseManifest(new TextDecoder().decode(bytes));
}
