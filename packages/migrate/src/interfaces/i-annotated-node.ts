import type { IJsonObject } from '@stainlex/config';

import type { AnnotationPlacement } from '../enums/annotation-placement.enum.js';

/**
 * One spec object the annotation engine's walk visits (M19 design §4.2).
 */
export interface IAnnotatedNode {
  /** The kind of object it is. */
  placement: AnnotationPlacement;
  /** Its JSON pointer, such as `/paths/~1pets/get`. */
  pointer: string;
  /** The object, whose extensions the rules read. */
  node: IJsonObject;
  /** An operation's endpoint, `"<verb> <path>"`, as config binds it; `null` for any other node. */
  endpoint: string | null;
}
