import type { ParameterLocation } from '@stainlex/sdk-model';

/**
 * One value a snippet derives for a call, held by where it travels as well as its wire name, because
 * a path parameter and a body field may share one name and not one type (F36).
 */
export interface IDerivedCallValue {
  /** Where the parameter travels; a spread body's field travels in the body. */
  location: ParameterLocation;
  /** The parameter's wire name. */
  wireName: string;
  /** The value, as source text. */
  source: string;
}
