import type { IDocumentValidator, ITimer } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import { PageNotFoundAnywhereException } from '../exceptions/page-not-found-anywhere.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IPageCopy } from '../interfaces/i-page-copies.js';
import type { IPageMoveOutcome, IPageMoveRequest } from '../interfaces/i-page-move.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishedState } from '../interfaces/i-published-state.js';
import type { IReadPageFiles } from '../interfaces/i-read-page-files.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { toShellLine } from './npx-line.function.js';
import { isNamedByHash } from './old-page-copy.service.js';
import { parseSiteModelText } from './site-model-text.function.js';
import { PageCopiesService } from './page-copies.service.js';
import { isOldFileKey } from './publish-key.function.js';
import { PublishManifestService } from './publish-manifest.service.js';
import { PublishWriteService } from './publish-write.service.js';
import { readPageFiles } from './read-page-files.function.js';
import { buildMissingWarning } from './store-publish.service.js';

/** What was copied. */
interface ICopiedFiles {
  copiedCount: number;
  unreadKeys: readonly string[];
}

const nothingCopied: ICopiedFiles = { copiedCount: 0, unreadKeys: [] };

/** What `publish.json` does not list with a hash. */
interface IOtherKeys {
  imageKeys: readonly string[];
  changeKeys: readonly string[];
}

/**
 * Moves a page to another store without the admin and its database (F50, design appendix §C, `publish --to` with
 * `--without-admin`): it copies the published files from the old store or from the public address,
 * whichever answers.
 *
 * @remarks
 * The changes in `emergency/` are copied too, also those the page lacks. The admin takes them in from the new store when it is back;
 * without them they would leave the page with its next pass.
 *
 * Run a second time, it copies only what the first run could not read. **It never replaces a file of the new store,** where
 * somebody may have published since.
 */
export class PageMoveService {
  private readonly pageCopies: PageCopiesService;

  /**
   * @param isSiteModel - the compiled `siteModelSchema`.
   * @param clock - the only source of now.
   * @param timer - waits for a CDN to give the present list of the page.
   */
  constructor(
    private readonly isSiteModel: IDocumentValidator<ISiteModel>,
    private readonly clock: IClock,
    timer: ITimer,
  ) {
    this.pageCopies = new PageCopiesService(isSiteModel, timer);
  }

  /**
   * Copies the page, and publishes it from the new store. Only the new store decides whether that works.
   *
   * @param request - from where and to where.
   * @returns how it ended, with the old pages and images that are missing, and what could not be checked.
   * @throws {PageNotFoundAnywhereException} when no place gives the page, the new store included.
   * @throws {PublishFailedException} when the new store fails or holds another page.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async move(request: IPageMoveRequest): Promise<IPageMoveOutcome> {
    const { publisher, target, targetAddress } = request;
    const manifests = new PublishManifestService(target, this.clock);
    const { copies, diagnostics: warnings, faults } = await this.pageCopies.findCopies(request);
    const [newest] = copies;
    if (newest === undefined && (await manifests.readState()).manifest === null) {
      const words = ['status', 'publish', '--to', targetAddress, '--state', 'status.sqlite'];
      throw new PageNotFoundAnywhereException(faults, toShellLine('stainlex', ...words));
    }
    const { copiedCount, unreadKeys } =
      newest === undefined ? nothingCopied : await this.copyFiles(target, newest, copies);
    const publication = await publisher.publish();
    const { manifest } = await manifests.readState();
    // What the page needs now was drawn from the model.
    const missingKeys = unreadKeys.filter((key) => !(key in (manifest?.files ?? {}))).sort();
    const copiedFrom = newest?.source.address ?? null;
    const diagnostics = [
      ...warnings,
      // A file that could not be copied looks as if somebody had deleted it.
      ...publication.diagnostics.filter(({ code }) => code !== 'Status/ForeignFile'),
      ...buildMissingWarning(missingKeys, true, copiedFrom ?? ''),
    ];
    return { ...publication, diagnostics, copiedCount, copiedFrom, missingKeys };
  }

  /** Copies what the new store lacks, and lists it as published there. */
  private async copyFiles(
    target: IPublishTarget,
    published: IPageCopy,
    copies: readonly IPageCopy[],
  ): Promise<ICopiedFiles> {
    const source = joinSources(copies);
    const writes = new PublishWriteService(target);
    const state = await new PublishManifestService(target, this.clock).readState();
    if (state.manifest !== null) {
      await this.assertSamePage(target, state.manifest, published.model);
    }
    const storedKeys = new Set((await writes.listStore()).files.keys());
    const pages = await this.readPages(source, published.manifest, state.manifest);
    const changeKeys = new Set(copies.flatMap((copy) => copy.changeKeys));
    const otherKeys = { imageKeys: published.manifest.images, changeKeys: [...changeKeys] };
    const others = await this.readOtherFiles(source, otherKeys, storedKeys);

    const copied = [...others.files, ...pages.files];
    const entityTags = await writes.writeFiles(copied, null);
    if (state.manifest === null || pages.files.length > 0) {
      await this.commitList(target, state, published.manifest, listFiles(pages, entityTags));
    }
    return {
      copiedCount: copied.length,
      unreadKeys: [...others.unreadKeys, ...pages.unreadKeys],
    };
  }

  /** Reads the published files. For a page that is there already, which may be newer, only the old pages it lacks. */
  private readPages(
    source: Pick<IPageFileSource, 'readBytes'>,
    { files }: IPublishManifest,
    present: IPublishManifest | null,
  ): Promise<IReadPageFiles> {
    const keys = Object.keys(files).filter(
      (key) => present === null || (isOldFileKey(key) && !(key in present.files)),
    );
    return readPageFiles(source, keys, ({ key, sha256 }) => files[key]?.sha256 === sha256);
  }

  /** Reads what `publish.json` does not list with a hash: the team's images, and the changes the page holds. */
  private async readOtherFiles(
    source: Pick<IPageFileSource, 'readBytes'>,
    { changeKeys, imageKeys }: IOtherKeys,
    storedKeys: ReadonlySet<string>,
  ): Promise<IReadPageFiles> {
    const isLacking = (key: string): boolean => !storedKeys.has(key);
    const images = await readPageFiles(source, imageKeys.filter(isLacking), isNamedByHash);
    const changes = await readPageFiles(source, changeKeys.filter(isLacking), () => true);
    return {
      files: [...changes.files, ...images.files],
      unreadKeys: [...changes.unreadKeys, ...images.unreadKeys],
    };
  }

  /** Writes the `publish.json` of the new store: the one of the page, or its own with more files. */
  private async commitList(
    target: IPublishTarget,
    { entityTag, manifest: present }: IPublishedState,
    published: IPublishManifest,
    files: IPublishManifest['files'],
  ): Promise<void> {
    const manifests = new PublishManifestService(target, this.clock);
    const { schemaVersion: _version, writtenAt: _time, ...content } = present ?? published;
    const manifest = manifests.createManifest({
      ...content,
      files: { ...files, ...present?.files },
      dropped: present?.dropped ?? {},
    });
    if (await manifests.commit(manifest, entityTag)) return;
    throw new PublishFailedException(
      'write "publish.json"',
      'somebody else published there at the same moment. Run the command again.',
    );
  }

  /** Refuses a store in which another page is published. */
  private async assertSamePage(
    target: IPublishTarget,
    present: IPublishManifest,
    model: ISiteModel,
  ): Promise<void> {
    const file = await target.read(`site/${present.site}.json`);
    const stored = file === null ? null : parseSiteModelText(file.text, this.isSiteModel);
    if (stored?.page.id !== model.page.id) {
      throw new PublishFailedException(
        'copy the page',
        'it holds another status page. Name an empty store.',
      );
    }
  }
}

/**
 * Lists the files that were read. What could not be read and can be drawn stays listed without its tag, and is drawn anew; an old
 * page cannot be drawn, so it is left out.
 */
function listFiles(
  { files, unreadKeys }: IReadPageFiles,
  entityTags: ReadonlyMap<string, string>,
): IPublishManifest['files'] {
  const copied = files.map(
    ({ key, sha256 }) => [key, { sha256, entityTag: entityTags.get(key) ?? '' }] as const,
  );
  const drawn = unreadKeys
    .filter((key) => !isOldFileKey(key))
    .map((key) => [key, { sha256: '', entityTag: '' }] as const);
  return Object.fromEntries([...copied, ...drawn]);
}

/** @returns a source that reads each file from the first copy that has it. */
function joinSources(copies: readonly IPageCopy[]): Pick<IPageFileSource, 'readBytes'> {
  return {
    readBytes: async (key): Promise<Uint8Array<ArrayBuffer> | null> => {
      for (const { source } of copies) {
        const bytes = await source.readBytes(key).catch(() => null);
        if (bytes !== null) return bytes;
      }
      return null;
    },
  };
}
