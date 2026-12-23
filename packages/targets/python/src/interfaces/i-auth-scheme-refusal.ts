import type { IShapeRefusal } from '@stainlex/writer-kit';

import type { IShapeSubject } from './i-shape-subject.js';

/**
 * One reason the skeleton cannot write a security scheme of the client.
 */
export interface IAuthSchemeRefusal extends IShapeRefusal {
  /** The scheme, located at its spec node. */
  subject: IShapeSubject;
}
