import type { IBuildRequest } from './i-build-request.js';

/** What a build request says about how its targets are integrated, pushed and resumed (F37). */
export type IIntegrationFlags = Pick<
  IBuildRequest,
  | 'isPushing'
  | 'isResuming'
  | 'reviewHost'
  | 'commitMessageSource'
  | 'configBranch'
  | 'isPushingConfigBranch'
  | 'mergedConfigBranch'
>;
