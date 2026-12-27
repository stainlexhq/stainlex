import type { ISdkModel } from '@stainlex/sdk-model';
import type { IGoNamingContext } from '@stainlex/target-go/naming';

import type { ICliCommandTree } from './i-cli-command-tree.js';
import type { ICliModuleIdentity } from './i-cli-module-identity.js';

/** What every file of one generated CLI is written from. */
export interface ICliWriteContext {
  /** The SDK model, as the Go target names it. */
  model: ISdkModel;
  /** The commands. */
  tree: ICliCommandTree;
  /** The CLI's Go module and the SDK's. */
  identity: ICliModuleIdentity;
  /** The casing, and the Go surface the SDK is written with. */
  namingContext: IGoNamingContext;
  /** The generated-file header of each Go file (`buildSourceFileHeader`). */
  header: string;
}
