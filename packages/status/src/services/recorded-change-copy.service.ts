import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { emergencyLimits } from '../constants/emergency-limits.constant.js';
import type { IOldStore } from '../interfaces/i-old-store.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { readEmergencyId } from './publish-key.function.js';

/** What came of looking for the changes in the old store. */
interface IRecordedChangeCopy {
  copiedCount: number;
  /** Says that nobody could look, and where a person should. */
  diagnostics: readonly IDiagnostic[];
}

/**
 * Takes the changes made without the admin along when the page moves to another store (F50, design part 1 §5.4): also one whose
 * command died right after it was on record, which no page shows yet. Only the store's key can find it.
 */
export class RecordedChangeCopyService {
  /**
   * Copies the files the new store lacks.
   *
   * @param oldStore - the page's own store.
   * @param target - the new store.
   * @returns how many were copied. An old store that does not answer stops nothing, since that is why most pages move.
   * @throws {PublishFailedException} when the new store fails.
   */
  async copy(oldStore: IOldStore, target: IPublishTarget): Promise<IRecordedChangeCopy> {
    const files = await this.readFiles(oldStore).catch(() => null);
    if (files === null) return { copiedCount: 0, diagnostics: [buildNotLooked(oldStore.address)] };
    let copiedCount = 0;
    for (const [key, bytes] of files) {
      const options = { ...resolvePublishHeaders(key), ifNoneMatch: '*' } as const;
      const entityTag = await callPublishStore(`write "${key}"`, () =>
        target.write(key, bytes, options),
      );
      if (entityTag !== null) copiedCount += 1;
    }
    return { copiedCount, diagnostics: [] };
  }

  /** Reads every change that is on record in the old store. */
  private async readFiles(oldStore: IOldStore): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
    const files = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const { key, sizeBytes } of await oldStore.list('emergency/')) {
      if (readEmergencyId(key) === null || sizeBytes > emergencyLimits.maximumBytes) continue;
      const bytes = await oldStore.readBytes(key);
      if (bytes !== null) files.set(key, new Uint8Array(bytes));
    }
    return files;
  }
}

/** @returns the one line that says to look into the old store. */
function buildNotLooked(address: string): IDiagnostic {
  return {
    code: 'Status/OldPagesMissing',
    severity: DiagnosticSeverity.warning,
    message: `${address} could not be opened, so a change made without the admin may be on record there and nowhere else. When it answers again, look into its folder emergency/ and copy the files you find to the new store.`,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix: null,
  };
}
