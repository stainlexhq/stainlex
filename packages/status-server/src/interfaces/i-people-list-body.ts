import type { SafeHtml } from '../services/safe-html.function.js';
import type { IScreenBody } from './i-screen-body.js';

/** What is different each time the list of the people and the keys is drawn. */
export interface IPeopleListBody extends Omit<IScreenBody, 'content'> {
  /** The key that was just made, before everything else; left out when none was. */
  newKey?: SafeHtml;
  /** Whether the person asked for the form that makes a key. */
  isMakingKey?: boolean;
}
