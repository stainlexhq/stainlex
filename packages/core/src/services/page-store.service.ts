import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IPublishTarget, IStatusStore, StoreConditionCheckService } from '@stainlex/status';
import type { StoreCredentialsService } from '@stainlex/status-runners';

import { StatusStoreRefusedException } from '../exceptions/status-store-refused.exception.js';

/** Opens the public store of a status page, and refuses one that nothing can be published to safely (F50, part 1 §5.1). */
export class PageStoreService {
  /**
   * @param storeCredentialsService - finds a key that cannot work.
   * @param storeConditionCheckService - tests that the store keeps the conditions of a write.
   * @param openStore - opens the store of an address; the folder is the one that a relative address is in.
   */
  constructor(
    private readonly storeCredentialsService: Pick<StoreCredentialsService, 'checkCredentials'>,
    private readonly storeConditionCheckService: Pick<StoreConditionCheckService, 'check'>,
    private readonly openStore: (address: string, directory: string) => IPublishTarget,
  ) {}

  /**
   * Opens the store. It makes no call yet.
   *
   * @param address - the store, such as `publishTo` of `status.yml`.
   * @param directory - the folder that a relative address is in.
   * @param onDiagnostic - told what a person should know of the store and what does not stop anything.
   * @returns the store.
   * @throws {StatusStoreRefusedException} when its key cannot work.
   */
  open(
    address: string,
    directory: string,
    onDiagnostic: (diagnostic: IDiagnostic) => void,
  ): IPublishTarget {
    const diagnostic = this.storeCredentialsService.checkCredentials('page', address);
    if (diagnostic?.severity === DiagnosticSeverity.error) {
      throw new StatusStoreRefusedException(diagnostic);
    }
    if (diagnostic !== null) {
      onDiagnostic(diagnostic);
    }
    return this.openStore(address, directory);
  }

  /**
   * Tests that a store keeps the conditions of a write. It writes a file and deletes it again.
   *
   * @param target - the store.
   * @param address - its address, for the message.
   * @throws {StatusStoreRefusedException} when it does not, or cannot be used.
   */
  async assertFits(target: IPublishTarget, address: string): Promise<void> {
    const diagnostic = await this.storeConditionCheckService.check(target, address);
    if (diagnostic !== null) {
      throw new StatusStoreRefusedException(diagnostic);
    }
  }

  /**
   * Tests the page's own store until something was published there once. After that a store that is down must not keep the
   * admin from starting.
   *
   * @param store - the store of the open database.
   * @param target - the public store.
   * @param address - its address, for the message.
   * @throws {StatusStoreRefusedException} when it does not fit.
   */
  async assertFirstStoreFits(
    { reader }: IStatusStore,
    target: IPublishTarget,
    address: string,
  ): Promise<void> {
    const publications = await reader.readAll({
      sql: 'SELECT 1 FROM publication WHERE publishedAt IS NOT NULL',
      values: [],
    });
    if (publications.length === 0) {
      await this.assertFits(target, address);
    }
  }
}
