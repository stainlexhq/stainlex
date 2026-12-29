import type { IDocumentValidator } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IPageMoveOutcome, IPageMoveRequest } from '../interfaces/i-page-move.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishedState } from '../interfaces/i-published-state.js';
import type { IReadPageFiles } from '../interfaces/i-read-page-files.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { isNamedByHash } from './old-page-copy.service.js';
import { parseSiteModelText } from './site-model-text.function.js';
import { isOldFileKey } from './publish-key.function.js';
import { parseManifest, PublishManifestService } from './publish-manifest.service.js';
import { PublishWriteService } from './publish-write.service.js';
import { readPageFiles } from './read-page-files.function.js';
import { buildMissingWarning } from './store-publish.service.js';

/** The page as readers get it. */
interface IPublishedPage {
  manifest: IPublishManifest;
  model: ISiteModel;
}

/** What was copied. */
interface ICopiedFiles {
  copiedCount: number;
  unreadKeys: readonly string[];
}

/**
 * Moves a page to another store without the admin and its database (F50, design appendix §C, `publish --to` with
 * `--without-admin`): it copies the published files from the public address, which needs no key.
 *
 * @remarks
 * The changes in `emergency/` that the page holds are copied too. The admin takes them in from the new store when it is back;
 * without them they would leave the page with its next pass.
 *
 * Run a second time, it copies only what the first run could not read. **It never replaces a file of the new store,** where
 * somebody may have published since.
 */
export class PageMoveService {
  /**
   * @param isSiteModel - the compiled `siteModelSchema`.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly isSiteModel: IDocumentValidator<ISiteModel>,
    private readonly clock: IClock,
  ) {}

  /**
   * Copies the page, and publishes it from the new store.
   *
   * @param request - from where and to where.
   * @returns how it ended, with the old pages and images that are missing.
   * @throws {PublishFailedException} when the page cannot be read, or the new store fails or holds another page.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async move({ publisher, source, target }: IPageMoveRequest): Promise<IPageMoveOutcome> {
    const published = await this.readPublished(source);
    const { copiedCount, unreadKeys } = await this.copyFiles(source, target, published);
    const publication = await publisher.publish();
    const { manifest } = await new PublishManifestService(target, this.clock).readState();
    // What the page needs now was drawn from the model.
    const missingKeys = unreadKeys.filter((key) => !(key in (manifest?.files ?? {}))).sort();
    const diagnostics = [
      // A file that could not be copied looks as if somebody had deleted it.
      ...publication.diagnostics.filter(({ code }) => code !== 'Status/ForeignFile'),
      ...buildMissingWarning(missingKeys, true, source.address),
    ];
    return { ...publication, diagnostics, copiedCount, missingKeys };
  }

  /** Reads what is published, without which there is nothing to move. */
  private async readPublished(source: IPageFileSource): Promise<IPublishedPage> {
    const manifest = parseManifest(await readText(source, 'publish.json'));
    if (manifest === null) {
      throw new PublishFailedException(
        `read "publish.json" at ${source.address}`,
        'it is not the list of a page. Without the admin the page can only be copied from there.',
      );
    }
    const text = await readText(source, `site/${manifest.site}.json`);
    return { manifest, model: parseSiteModelText(text, this.isSiteModel) };
  }

  /** Copies what the new store lacks, and lists it as published there. */
  private async copyFiles(
    source: IPageFileSource,
    target: IPublishTarget,
    published: IPublishedPage,
  ): Promise<ICopiedFiles> {
    const { manifest, model } = published;
    const writes = new PublishWriteService(target);
    const state = await new PublishManifestService(target, this.clock).readState();
    const present = state.manifest;
    if (present !== null) await this.assertSamePage(target, present, model);
    const { files: stored } = await writes.listStore();
    const isLacking = (key: string): boolean => !stored.has(key);

    // A page that is there already may be newer: only old pages are added to it.
    const fileKeys = Object.keys(manifest.files).filter(
      (key) => present === null || (isOldFileKey(key) && !(key in present.files)),
    );
    const isPublished = ({ key, sha256 }: IPlannedFile): boolean =>
      manifest.files[key]?.sha256 === sha256;
    const files = await readPageFiles(source, fileKeys, isPublished);
    const imageKeys = manifest.images.filter(isLacking);
    const images = await readPageFiles(source, imageKeys, isNamedByHash);
    const changeKeys = model.emergencyIds.map((id) => `emergency/${id}.json`).filter(isLacking);
    const changes = await readPageFiles(source, changeKeys, () => true);

    const copied = [...changes.files, ...images.files, ...files.files];
    const entityTags = await writes.writeFiles(copied);
    if (present === null || files.files.length > 0) {
      await this.commitList(target, state, manifest, listFiles(files, entityTags));
    }
    const unreadKeys = [images, changes, files].flatMap((read) => read.unreadKeys);
    return { copiedCount: copied.length, unreadKeys };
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

/** Reads a file as text. */
async function readText(source: IPageFileSource, key: string): Promise<string> {
  const bytes = await source.readBytes(key);
  if (bytes === null) {
    throw new PublishFailedException(`read "${key}" at ${source.address}`, 'there is no such file.');
  }
  return new TextDecoder().decode(bytes);
}
