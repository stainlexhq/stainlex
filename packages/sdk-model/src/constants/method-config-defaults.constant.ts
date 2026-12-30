import type { IMethodModel } from '../interfaces/i-method-model.js';

/** What a freshly bound method has before its config's attributes are read over it (F6, F30, F34, F35). */
export const configAttributeDefaults: Pick<
  IMethodModel,
  | 'excludedTargets'
  | 'isDocumented'
  | 'skipTestReason'
  | 'pythonSkipTestReason'
  | 'goSkipTestReason'
  | 'cliSkipTestReason'
  | 'docsResponseProperty'
  | 'cli'
  | 'mcp'
> = {
  excludedTargets: [],
  isDocumented: true,
  skipTestReason: null,
  pythonSkipTestReason: null,
  goSkipTestReason: null,
  cliSkipTestReason: null,
  docsResponseProperty: null,
  cli: { isEnabled: true },
  mcp: { isExposed: true, tags: [], toolName: null, description: null },
};
