import type { IPostmanCollection } from './i-postman-collection.js';
import type { IPostmanEnvironment } from './i-postman-environment.js';

/** What `PostmanIdentityService.toCollectionFiles` serialises: the collection and its environments. */
export interface IPostmanCollectionFilesInput {
  /** The collection, already carrying its stable IDs (`applyStableIds`). */
  collection: IPostmanCollection;
  /** The environments to write beside it, in the order their files are listed. */
  environments: IPostmanEnvironment[];
}
