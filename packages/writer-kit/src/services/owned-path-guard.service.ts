import { isAbsolute, join, relative, sep } from 'node:path';

import { FileSystemEntryKind } from '../enums/file-system-entry-kind.enum.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import type { IOutputLocation } from '../interfaces/i-output-location.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/** What the user can do about a link where stainlex writes. */
const linkAdvice =
  "stainlex never writes or deletes through a link. Replace it with a real file or folder, or point the target's output_path at the folder itself.";

/**
 * Keeps a build with owned paths from writing or deleting through a link, outside the user's site
 * (P5, M20 D222).
 *
 * @remarks
 * A link is a symbolic link or a Windows junction. None is allowed at an owned prefix or under it. A
 * directory above the prefix may be a link while it resolves inside the output path, so a site may
 * link its own `src`; the output path itself may be reached through one.
 */
export class OwnedPathGuardService {
  /**
   * @param fileSystem - the file system to inspect.
   */
  constructor(private readonly fileSystem: IFileSystem) {}

  /**
   * Refuses an owned prefix that is a link, or that a link above it takes outside the output path.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix, ending in `/`. It need not exist.
   * @throws {OutputPathNotOwnedException} naming the prefix.
   */
  async assertPrefixReachable(location: IOutputLocation, ownedPath: string): Promise<void> {
    const prefix = ownedPath.slice(0, -1);
    if (await this.isLink(location, prefix)) {
      throw this.refuseLink(location, ownedPath);
    }
    if (!(await this.isInsideOutput(location, prefix))) {
      throw new OutputPathNotOwnedException(
        location.outputPath,
        `'${ownedPath}', which a link takes outside the output path`,
        linkAdvice,
      );
    }
  }

  /**
   * Refuses an owned file that is a link or is reached through one. Called just before each write
   * and delete, so a link that appears during a sync is refused too.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix the file is under.
   * @param path - the file's POSIX path, relative to the output root. It need not exist.
   * @throws {OutputPathNotOwnedException} naming the link.
   */
  async assertNoLinkTo(location: IOutputLocation, ownedPath: string, path: string): Promise<void> {
    await this.assertPrefixReachable(location, ownedPath);
    const segments = path.slice(ownedPath.length).split('/');
    for (const index of segments.keys()) {
      const reachedPath = `${ownedPath}${segments.slice(0, index + 1).join('/')}`;
      if (await this.isLink(location, reachedPath)) {
        throw this.refuseLink(location, reachedPath);
      }
    }
  }

  /**
   * Builds the refusal of a link.
   *
   * @param location - the output path.
   * @param path - the link's POSIX path, relative to the output root.
   * @returns the exception to throw.
   */
  refuseLink(location: IOutputLocation, path: string): OutputPathNotOwnedException {
    return new OutputPathNotOwnedException(location.outputPath, `'${path}', a link`, linkAdvice);
  }

  /**
   * Tells whether a path, or the nearest directory above it that exists, resolves inside the output
   * path.
   *
   * @param location - the output path.
   * @param path - a POSIX path relative to the output root. It need not exist.
   * @returns `false` when a link takes it outside, or when a link on the way is dangling.
   */
  async isInsideOutput({ rootPath }: IOutputLocation, path: string): Promise<boolean> {
    if ((await this.fileSystem.readEntryKind(rootPath)) === null) {
      return true;
    }
    const realRootPath = await this.resolveOrNull(rootPath);
    const realPath = await this.resolveOrNull(await this.findNearestExisting(rootPath, path));
    if (realRootPath === null || realPath === null) {
      return false;
    }
    const relativePath = relative(realRootPath, realPath);
    const isAbove = relativePath === '..' || relativePath.startsWith(`..${sep}`);
    return !isAbove && !isAbsolute(relativePath);
  }

  /** Finds the longest leading part of a path at which something, a link included, exists. */
  private async findNearestExisting(rootPath: string, path: string): Promise<string> {
    const segments = path.split('/');
    for (let count = segments.length; count > 0; count -= 1) {
      const candidate = join(rootPath, ...segments.slice(0, count));
      if ((await this.fileSystem.readEntryKind(candidate)) !== null) {
        return candidate;
      }
    }
    return rootPath;
  }

  private async isLink({ rootPath }: IOutputLocation, path: string): Promise<boolean> {
    const kind = await this.fileSystem.readEntryKind(join(rootPath, ...path.split('/')));
    return kind === FileSystemEntryKind.link;
  }

  /** Resolves every link of an existing path; `null` for a dangling one. */
  private async resolveOrNull(path: string): Promise<string | null> {
    return this.fileSystem.resolveRealPath(path).catch(() => null);
  }
}
