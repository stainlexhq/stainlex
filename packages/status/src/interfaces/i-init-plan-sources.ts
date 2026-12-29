import type { CheckFileWriterService } from '@stainlex/monitor';

import type { IHostUser } from './i-host-user.js';
import type { IStatusStoreKeyVariables } from './i-status-store-key-variables.js';

/** What the files of `status init` are made from, the same for every run of one version (F50, design part 1 §0.1). */
export interface IInitPlanSources {
  /** The text of `templates/compose.yml`, which core reads, since this package opens no file. */
  composeTemplate: string;
  /** The version of the running stainlex, such as `0.5.1`. */
  stainlexVersion: string;
  /** The variables of the three stores. */
  storeKeyVariables: IStatusStoreKeyVariables;
  /** The standard AWS variable of the region, for the stores without one of their own. */
  regionVariable: string;
  /** Who runs `init`, and so owns a folder it makes; `null` where a container may write to the folders of any user. */
  hostUser: IHostUser | null;
  /** Turns the monitor check into YAML, as `monitor generate` does. */
  checkRenderer: Pick<CheckFileWriterService, 'toYaml'>;
}
