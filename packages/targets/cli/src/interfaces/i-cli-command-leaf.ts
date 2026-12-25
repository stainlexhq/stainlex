import type { IMethodModel } from '@stainlex/sdk-model';

import type { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import type { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';

/** One command: a method of the SDK the user can run (M10 design §3.1). */
export interface ICliCommandLeaf {
  /** The command's name, the method's in kebab case: `list-members`. */
  name: string;
  /** The Go variable that holds its `cli.Command`, unique in `pkg/cmd`: `accountsListMembers`. */
  goVariable: string;
  /** How its handler calls the SDK and shows the result. */
  handlerKind: CliHandlerKind;
  /** The method it calls. */
  method: IMethodModel;
  /**
   * The Go fields that reach its service from the client, `['Accounts', 'CardPrograms']`; empty for a
   * `$client` method, which the client itself has.
   */
  serviceChain: readonly string[];
  /** How it sends the request body. */
  bodyKind: CliBodyKind;
}
