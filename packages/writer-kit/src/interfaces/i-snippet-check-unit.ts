/**
 * One generated snippet as a compile unit of its own: a whole program a target's snippet check
 * compiles against the SDK (F36, M8 task 717).
 */
export interface ISnippetCheckUnit {
  /**
   * The unit's name, unique in a build: the dotted resource path and method name, then the snippet's
   * name, such as `accounts.list.default` or `accounts.list.custom-2`. Core reads it back from the
   * compiler's output to name the method.
   */
  stem: string;
  /** The snippet: a whole program, LF line ends. */
  content: string;
}
