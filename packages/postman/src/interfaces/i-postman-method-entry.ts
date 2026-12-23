import type { ILocatedMethod } from '@stainlex/sdk-model';

/**
 * One SDK method that appears in the collection: the SDK's located method with its match key and the folders it sits
 * in (F49 design §3.2).
 */
export interface IPostmanMethodEntry extends ILocatedMethod {
  /** The match key, `<VERB> <path template>`, for example `GET /cards/{card_id}` (`toMethodKey`). */
  key: string;
  /** The resource names from the outermost, for example `['accounts', 'cards']`; empty for a client method. */
  folderPath: readonly string[];
}
