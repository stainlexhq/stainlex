import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  createStatusId,
  type IPublishTarget,
  StatusConfigPart,
  type StoreConditionCheckService,
} from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IDoctorStore } from '../interfaces/i-doctor-store.js';
import { toCredentialFindings } from './doctor-credentials.function.js';

const { error, warning } = DiagnosticSeverity;

/**
 * The checks of `status doctor` about the two stores that the server writes to, each opened with its own key (F50, X-1). The
 * monitor's own store is only read, by `DoctorFeedService`.
 */
export class DoctorStoreService implements IDoctorPart {
  /**
   * @param options - the stores.
   * @param conditionCheckService - tests that the public store keeps the conditions of a write.
   * @param random - names the test file.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly conditionCheckService: Pick<StoreConditionCheckService, 'check'>,
    private readonly random: IRandom,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { page } = this.options.stores;
    const { name, nextStep } = doctorWords.pageStore;
    return [
      ...(page === null
        ? []
        : [
            {
              name: name(page.address),
              failure: { code: 'Status/PublishFailed', severity: error, nextStep },
              run: (): Promise<IDoctorFinding[]> =>
                this.checkStore(page, (target) => this.tryPageStore(target, page.address)),
            },
          ]),
      ...this.listBackupChecks(),
    ];
  }

  private listBackupChecks(): IDoctorCheck[] {
    const { offParts, stores } = this.options;
    const { missing, name, noName, nextStep } = doctorWords.backupStore;
    const failure = { code: 'Status/BackupMissing', severity: warning, nextStep };
    const { backup } = stores;
    if (backup !== null) {
      return [
        {
          ...{ name: name(backup.address), failure },
          run: () => this.checkStore(backup, (target) => this.tryBackupStore(target)),
        },
      ];
    }
    // A backupTo that is wrong is a fault of status.yml, which says it better.
    return offParts.includes(StatusConfigPart.backup)
      ? []
      : [
          {
            ...{ name: noName, failure },
            run: () =>
              Promise.resolve([{ code: 'Status/BackupMissing', severity: warning, ...missing }]),
          },
        ];
  }

  /** Looks at the key first. With half a key every call would fail, for a reason that is known already. */
  private async checkStore(
    store: IDoctorStore,
    tryStore: (target: IPublishTarget) => Promise<IDoctorFinding[]>,
  ): Promise<IDoctorFinding[]> {
    const { findings, isUsable } = toCredentialFindings(store.checkCredentials());
    return isUsable ? [...findings, ...(await tryStore(store.open()))] : findings;
  }

  /** Writes, reads, replaces, deletes and lists, as a publishing pass does. */
  private async tryPageStore(target: IPublishTarget, address: string): Promise<IDoctorFinding[]> {
    const fault: IDiagnostic | null = await this.conditionCheckService.check(target, address);
    await target.list('emergency/');
    return fault === null
      ? []
      : [
          {
            ...{ code: fault.code, severity: fault.severity, problem: fault.message },
            nextStep: doctorWords.pageStore.noConditions,
          },
        ];
  }

  /** Writes a file, reads and lists it, and deletes it again. */
  private async tryBackupStore(target: IPublishTarget): Promise<IDoctorFinding[]> {
    const key = `doctor-test-${createStatusId(this.random)}.txt`;
    const text = 'stainlex status doctor';
    const { nextStep, otherText: problem } = doctorWords.backupStore;
    const options = { contentType: 'text/plain', cacheControl: 'no-store' };
    let isSame: boolean;
    try {
      await target.write(key, new TextEncoder().encode(text), options);
      const [file] = await Promise.all([target.read(key), target.list(key)]);
      isSame = file?.text === text;
    } catch (failure) {
      // The write may have happened although its answer was lost. The first cause is the one to report.
      await target.delete(key).catch(() => undefined);
      throw failure;
    }
    await target.delete(key);
    return isSame ? [] : [{ code: 'Status/BackupMissing', severity: warning, problem, nextStep }];
  }
}
