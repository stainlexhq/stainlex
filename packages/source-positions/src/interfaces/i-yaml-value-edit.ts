/**
 * One value to write at one key, for `YamlEditService.setEachIn`.
 */
export interface IYamlValueEdit<TValue> {
  /** The key, from the root: one string per mapping key or sequence index. */
  segments: readonly string[];
  /** Plain data to write there, replacing whatever the key holds. */
  value: TValue;
}
