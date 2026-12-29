import type { CheckFileWriterService } from '@stainlex/monitor';
import type { InitPlanService, InitStoreCheckService, IPublishTarget } from '@stainlex/status';

/** What `StatusInitService` works with (F50, design part 1 §0.1). */
export interface IStatusInitParts {
  /** Plans the files. */
  initPlanService: InitPlanService;
  /** Tries the store and the page's address. */
  initStoreCheckService: Pick<InitStoreCheckService, 'check'>;
  /** Writes the files into the start directory, never over one. */
  fileWriterService: CheckFileWriterService;
  /** The variables of the stores that are set already, `AWS_REGION` among them. */
  storeVariables: Readonly<Record<string, string>>;
  /**
   * Opens a store.
   *
   * @param address - its address.
   * @param variables - the variables it is opened with.
   * @returns the store; nothing is opened before its first call.
   */
  openStore(address: string, variables: Readonly<Record<string, string>>): IPublishTarget;
}
