import type { IPostmanEnvironmentValue } from './i-postman-environment-value.js';

/** A Postman environment file (`*.postman_environment.json`). */
export interface IPostmanEnvironment {
  /** The environment's ID. */
  id?: string;
  /** The environment's name. */
  name: string;
  /** Its variables. */
  values: IPostmanEnvironmentValue[];
  /** `environment`, or `globals` for a globals file. */
  _postman_variable_scope?: 'environment' | 'globals';
  /** When the file was exported. */
  _postman_exported_at?: string;
  /** What exported it. */
  _postman_exported_using?: string;
}
