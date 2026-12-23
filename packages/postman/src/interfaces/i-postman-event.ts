import type { IPostmanScript } from './i-postman-script.js';

/** One event of a collection, folder or request (v2.1 schema, `event`): a script run before or after a request. */
export interface IPostmanEvent {
  /** The event's ID. */
  id?: string;
  /** When it runs: `prerequest` or `test`. */
  listen: string;
  /** What it runs. */
  script?: IPostmanScript;
  /** Whether it is switched off. */
  disabled?: boolean;
}
