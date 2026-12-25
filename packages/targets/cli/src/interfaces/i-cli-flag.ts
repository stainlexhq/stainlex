import type { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import type { ICliInnerFlag } from './i-cli-inner-flag.js';

/** One request flag of a command: the `requestflag.Flag` a method's parameter becomes (M10 task 807). */
export interface ICliFlag extends ICliInnerFlag {
  /** Where its value is sent. */
  location: CliFlagLocation;
  /** Whether the request requires it, from the flag or from piped data. */
  isRequired: boolean;
  /** The one value a constant the SDK fills in always sends, or `null` for any other parameter. */
  constantValue: string | number | boolean | null;
  /** Whether `null` is a value of its list itself; a nullable single value has a pointer type instead. */
  isNullableList: boolean;
  /** Whether its value names a file, with no `@` before it (`format: binary`). */
  isFileInput: boolean;
  /** The flags of its object's fields, one level deep; empty for any other body field. */
  innerFlags: readonly ICliInnerFlag[];
}
