/**
 * What one operation of a machine-applicable fix patch does to the config (F4, Beyond Stainless:
 * stainlex's own shape, since Stainless documents no patch format).
 */
export enum FixOperationKind {
  /** Writes `value` at the key path, adding the key when it is absent. */
  set = 'set',
  /** Deletes the key at the key path, with its value. */
  remove = 'remove',
  /**
   * Moves the key at the key path, with its value, to the key path `value` names, adding the
   * destination's missing parents. A source already gone changes nothing.
   */
  move = 'move',
  /**
   * Turns the scalar at the key path into a mapping that holds it under the key `value` names, as a
   * member written in its short form takes its object form (`endpoint` for a method, `openapi_uri`
   * for a model). A mapping already there changes nothing (M18 task 1313).
   */
  expand = 'expand',
  /**
   * Adds the string `value` to the sequence at the key path, adding the key when it is absent, as a
   * target joins a member's `skip` list. A value already listed changes nothing (M18 task 1313).
   */
  append = 'append',
}
