import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { IHttpRequester } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import type { ChildProcessService } from '../services/child-process.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';
import type { ICheckEnvironmentListener } from './i-check-environment-listener.js';

/** What every part of the core may use, made for every command, so nothing here is slow to make. */
export interface ICommonParts {
  /** Collects and formats the diagnostics. */
  diagnosticsModule: IDiagnosticsModule;
  /** Runs every check command and child process, so `stop` can kill them. */
  childProcessService: ChildProcessService;
  /** Builds each run's path scope; shared with the workspace commands. */
  workspaceRelativePathService: WorkspaceRelativePathService;
  /** The stainlex version stamped into the output. */
  generatorVersion: string;
  /** The only source of time; `adopt` ages release PRs by it. */
  clock: IClock;
  /** The one `NodeHttpRequester`, shared by the monitor and `postman push`. */
  httpRequester: IHttpRequester;
  /** Hears a Python check environment's wait for another build's lock: the front end's, else a silent one. */
  checkEnvironmentListener: ICheckEnvironmentListener;
}
