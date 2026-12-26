import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareOrdinal } from '@stainlex/sdk-model';
import { type GoSourceService, UnfilledTemplateSlotException } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';

import { listRuntimeSlots, unfilledSlotPattern } from '../constants/cli-runtime-slot.constant.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import type { CliClientOptionsService } from './cli-client-options.service.js';

/** `runtime/`, resolved the same way from `src/services/` and `dist/services/`. */
const defaultRuntimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/**
 * Writes the fixed runtime under this package's `runtime/` into a CLI, with the one file that tells it of
 * the API's client, `pkg/cmd/clientoptions.go` (F30, M10 task 803; design §2).
 *
 * @remarks
 * - Each file keeps its path. Its slots (`listRuntimeSlots`) become the CLI's own names, and its import
 *   groups are sorted again, since the CLI's and the SDK's module paths may sort the other way round.
 * - A Go test file is the runtime's own and never ships, as in the Go target.
 * - Each file's evidence is its entry in `cliRuntimeProvenance`; a shipped file names no source (R37).
 * - Files are listed by path and normalised to LF, so the output is the same bytes everywhere (P3).
 */
export class CliRuntimeFilesService {
  /**
   * @param goSourceService - sorts the import groups.
   * @param cliClientOptionsService - writes `pkg/cmd/clientoptions.go`, which the runtime calls.
   * @param runtimeDirectory - the runtime tree; this package's `runtime/` by default.
   */
  constructor(
    private readonly goSourceService: GoSourceService,
    private readonly cliClientOptionsService: CliClientOptionsService,
    private readonly runtimeDirectory: string = defaultRuntimeDirectory,
  ) {}

  /**
   * Lists the files.
   *
   * @param context - what the CLI is written from.
   * @returns every runtime file and `pkg/cmd/clientoptions.go`, sorted by path.
   * @throws UnfilledTemplateSlotException when a file names a slot that has no text.
   */
  listFiles(context: ICliWriteContext): IOutputFile[] {
    const slots = listRuntimeSlots(context.identity, context.model.multipartSettings.arrayFormat);
    const runtimeFiles = this.listRuntimePaths().map((path) => {
      const template = readFileSync(join(this.runtimeDirectory, path), 'utf8');
      const content = this.fillSlots(template.replaceAll('\r\n', '\n'), slots);
      return {
        path,
        content: path.endsWith('.go') ? this.goSourceService.sortImportGroups(content) : content,
      };
    });
    return [...runtimeFiles, this.cliClientOptionsService.buildFile(context)].sort((left, right) =>
      compareOrdinal(left.path, right.path),
    );
  }

  /** The POSIX path of each shipped runtime file. */
  private listRuntimePaths(): string[] {
    return readdirSync(this.runtimeDirectory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('_test.go'))
      .map((entry) =>
        relative(this.runtimeDirectory, join(entry.parentPath, entry.name)).split(sep).join('/'),
      );
  }

  /** Fills one file's slots, and refuses one that is left. */
  private fillSlots(template: string, slots: ReadonlyMap<string, string>): string {
    const unfilled = unfilledSlotPattern.exec(
      [...slots.keys()].reduce((text, slot) => text.replaceAll(slot, ''), template),
    );
    if (unfilled !== null) {
      throw new UnfilledTemplateSlotException(unfilled[1] ?? unfilled[2] ?? '');
    }
    return [...slots].reduce((text, [slot, value]) => text.replaceAll(slot, () => value), template);
  }
}
