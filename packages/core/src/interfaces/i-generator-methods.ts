import type { IModelInspector } from './i-model-inspector.js';
import type { IStainlexCore } from './i-stainlex-core.js';

/** The generator half of the core: every pipeline method that needs the target writers, and the model inspector. */
export interface IGeneratorMethods
  extends
    IModelInspector,
    Omit<
      IStainlexCore,
      | 'version'
      | 'configSchema'
      | 'monitor'
      | 'postman'
      | 'loadStatus'
      | 'initWorkspace'
      | 'describeWorkspace'
      | 'describeConfigKey'
      | 'stop'
      | 'kill'
    > {}
