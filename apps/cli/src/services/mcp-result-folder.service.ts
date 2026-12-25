import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What the folder's random name starts with, under the system's temporary directory. */
const folderPrefix = 'stainlex-mcp-';

/**
 * Keeps the results too long to answer with in a private folder of one `stainlex mcp` run (M11 ruling R43).
 *
 * @remarks
 * - `mkdtemp` makes the folder: its name is random and, on POSIX, only its owner may open it, so nobody else on a
 *   shared machine can read a result, plant one, or block another user's.
 * - The folder is made by the first long result, and lasts as long as the server, so the client can read what a result
 *   names. A server that is killed outright leaves it behind.
 * - A file is named by its content's hash, so a repeated result adds nothing.
 */
export class McpResultFolderService {
  private folder: string | null = null;

  private isClosed = false;

  /**
   * Writes a document to its file, unless it is there already.
   *
   * @param text - the document, or a command's error output.
   * @param extension - the file's extension.
   * @returns the file's absolute path, or `null` once the run has closed the folder: nobody is left to read it.
   */
  write(text: string, extension: 'json' | 'txt' = 'json'): string | null {
    if (this.isClosed) {
      return null;
    }
    const file = join(
      this.openFolder(),
      `${createHash('sha256').update(text).digest('hex')}.${extension}`,
    );
    if (lstatSync(file, { throwIfNoEntry: false })?.isFile() !== true) {
      rmSync(file, { force: true });
      this.create(file, text);
    }
    return file;
  }

  /**
   * Removes the folder and everything in it, and refuses every later write.
   *
   * @remarks
   * Never throws: it runs while the process is ending, and a file the client still holds open on Windows cannot be
   * removed.
   */
  close(): void {
    this.isClosed = true;
    if (this.folder === null) {
      return;
    }
    try {
      rmSync(this.folder, { recursive: true, force: true });
    } catch {
      // Left for the system's own cleaning of its temporary directory.
    }
  }

  /**
   * The run's folder, made anew when there is none or a cleaner of the temporary directory removed it.
   */
  private openFolder(): string {
    if (this.folder === null || !existsSync(this.folder)) {
      this.folder = mkdtempSync(join(tmpdir(), folderPrefix));
    }
    return this.folder;
  }

  /**
   * Creates a file that must not exist (`wx`), so it never writes through a link; one half written is removed.
   */
  private create(file: string, text: string): void {
    try {
      writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      rmSync(file, { force: true });
      throw error;
    }
  }
}
