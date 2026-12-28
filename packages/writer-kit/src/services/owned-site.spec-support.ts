import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import { NodeFileSystem } from './node.file-system.js';
import { OutputFileWriterService } from './output-file-writer.service.js';

/** The prefix the fixture's target owns, as the docs site's does. */
export const ownedPrefix = 'src/stainlex/';

/** The record of the owned files, under the prefix. */
export const recordPath = `${ownedPrefix}stainlex-files.json`;

/**
 * A user's site in a temporary directory, with a folder outside it, and a writer whose target owns
 * only `src/stainlex/`.
 */
export class OwnedSiteFixture {
  readonly fileSystem = new NodeFileSystem();

  readonly writer = new OutputFileWriterService(this.fileSystem, { nextFloat: (): number => 0.5 });

  /** The site's root, which does not exist until something is written. */
  readonly sitePath: string;

  /** A folder beside the site, which no build may touch. */
  readonly outsidePath: string;

  private constructor(readonly workDirectory: string) {
    this.sitePath = join(workDirectory, 'docs');
    this.outsidePath = join(workDirectory, 'outside');
  }

  /** Creates the fixture's directories. */
  static async create(): Promise<OwnedSiteFixture> {
    const site = new OwnedSiteFixture(await mkdtemp(join(tmpdir(), 'stainlex-owned-site-')));
    await mkdir(site.outsidePath);
    return site;
  }

  /** Deletes everything the fixture created. */
  async dispose(): Promise<void> {
    await rm(this.workDirectory, { recursive: true, force: true });
  }

  /** The operating-system path of a file of the site. */
  resolve(path: string): string {
    return join(this.sitePath, ...path.split('/'));
  }

  /** Writes a file into the site, as the user would. */
  async plant(path: string, content: string): Promise<void> {
    await mkdir(dirname(this.resolve(path)), { recursive: true });
    await writeFile(this.resolve(path), content);
  }

  /** Reads a file of the site. */
  async read(path: string): Promise<string> {
    return readFile(this.resolve(path), 'utf8');
  }

  /** Whether anything, a dangling link included, is at a path of the site. */
  async holds(path: string): Promise<boolean> {
    return lstat(this.resolve(path)).then(
      () => true,
      () => false,
    );
  }

  /** Stages files for the owned prefix. */
  async prepare(files: readonly IOutputFile[]): Promise<IPreparedOutput> {
    return this.writer.prepare(this.sitePath, files, [ownedPrefix]);
  }

  /** Stages and commits files for the owned prefix. */
  async build(files: readonly IOutputFile[]): Promise<IPreparedOutput> {
    const prepared = await this.prepare(files);
    await this.writer.commit(prepared);
    return prepared;
  }
}

/** One owned file, named relative to the prefix. */
export function owned(path: string, content: string): IOutputFile {
  return { path: `${ownedPrefix}${path}`, content };
}

/** The hash the record holds for a text, which has LF line endings. */
export function hashOf(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}
