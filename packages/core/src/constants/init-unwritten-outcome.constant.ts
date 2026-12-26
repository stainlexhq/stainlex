import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import { noTargetsOutcome } from './no-targets-outcome.constant.js';

/** What an `init` that wrote and imported nothing reports, before its findings and its verdict. */
export const unwrittenOutcome: Omit<IInitOutcome, 'diagnostics' | 'isFailing'> = {
  ...noTargetsOutcome,
  configPath: null,
  workspaceFilePath: null,
  existingConfigPath: null,
  unnamedConfigPaths: [],
  import: null,
};
