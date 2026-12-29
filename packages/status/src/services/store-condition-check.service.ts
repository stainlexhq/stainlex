import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IRandom } from '@stainlex/writer-kit';

import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';

/** The headers of the probe file, which nobody should ever be served. */
const probeOptions: IPublishOptions = { contentType: 'text/plain', cacheControl: 'no-store' };

/** How many values one part of the probe file's name can have: eight hexadecimal digits. */
const nameRange = 2 ** 32;

/**
 * Tests that a public store keeps the conditions of a write, with a probe file (F50, design part 1 §5.1).
 *
 * @remarks
 * Two publishers rely on these conditions, and a store that ignores them loses updates without a word. So `init`,
 * `doctor` and the first start call this and refuse a store it gives a diagnostic for. The replace is tested with the
 * tag of a read, as a publishing pass commits: some gateways give a read another tag than they compare with.
 */
export class StoreConditionCheckService {
  /** @param random - names the probe file, so that two checks of one store do not meet. */
  constructor(private readonly random: IRandom) {}

  /**
   * Tests one store, and deletes the probe file whatever happens.
   *
   * @param target - the store.
   * @param address - the store's address as the user wrote it, for the message.
   * @returns `null` when both conditions are kept, else a `Status/StoreWithoutConditions` Error that names the condition;
   *   rejects with the store's own cause when a call fails, the delete of the probe file included.
   */
  async check(target: IPublishTarget, address: string): Promise<IDiagnostic | null> {
    const key = `condition-probe-${this.drawNamePart()}${this.drawNamePart()}.txt`;
    let problem: string | null;
    try {
      problem = await this.findProblem(target, key);
    } catch (error) {
      // The write may have happened although its answer was lost. The first cause is the one to report.
      await target.delete(key).catch(() => undefined);
      throw error;
    }
    await target.delete(key);
    return problem === null ? null : this.buildDiagnostic(address, problem);
  }

  /** Writes the probe file four times, two of which the store must refuse; gives the first thing it did wrong. */
  private async findProblem(target: IPublishTarget, key: string): Promise<string | null> {
    const write = (text: string, condition: Partial<IPublishOptions>): Promise<string | null> =>
      target.write(key, new TextEncoder().encode(text), { ...probeOptions, ...condition });

    if ((await write('created', { ifNoneMatch: '*' })) === null) {
      return 'it refused to create a file that was not there (If-None-Match)';
    }
    if ((await write('created twice', { ifNoneMatch: '*' })) !== null) {
      return 'it wrote over a file that was only to be created (If-None-Match)';
    }
    const ifMatch = (await target.read(key))?.entityTag ?? '';
    if ((await write('replaced', { ifMatch })) === null) {
      return 'it refused to replace a file under the entity tag it had just given (If-Match)';
    }
    if ((await write('replaced late', { ifMatch })) !== null) {
      return 'it replaced a file that had changed since it was read (If-Match)';
    }
    return null;
  }

  /** @returns eight random hexadecimal digits. */
  private drawNamePart(): string {
    return Math.floor(this.random.nextFloat() * nameRange)
      .toString(16)
      .padStart(8, '0');
  }

  private buildDiagnostic(address: string, problem: string): IDiagnostic {
    return {
      code: 'Status/StoreWithoutConditions',
      severity: DiagnosticSeverity.error,
      message: `The store ${address} does not keep the conditions of a write: ${problem}. Two people who publish at once would undo each other, so nothing is published there. Use a store that supports conditional writes.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }
}
