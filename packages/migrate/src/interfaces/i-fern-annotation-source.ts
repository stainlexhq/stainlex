import type { AnnotationPlacement } from '../enums/annotation-placement.enum.js';

/** One Fern extension the importer reads: where it sits, the config keys it may write, and its source. */
export interface IFernAnnotationSource {
  /** The extension's name. */
  extensionName: string;
  /** The kind of spec object it sits on. */
  placement: AnnotationPlacement;
  /**
   * The config key paths its rule may write, in the dotted form of the key-ownership table, with the
   * engine's operation slots as `$resource`, `$method_name` and `$method.<setting>`. Empty for a
   * rule that only reports.
   */
  configKeys: readonly string[];
  /** The Fern page the value shape is taken from. */
  docsUrl: string;
}
