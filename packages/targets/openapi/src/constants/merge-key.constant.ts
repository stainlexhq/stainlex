import { isMap, isScalar, isSeq, type Pair, Scalar, type YAMLMap } from 'yaml';

import { toKeyText } from './document-key.constant.js';

/** The key that merges other mappings into its own (https://yaml.org/type/merge.html). */
export const mergeKeyText = '<<';

/**
 * Tells whether a key merges: a quoted `<<` is ordinary text.
 *
 * @param key - the key of a pair.
 * @returns `true` for a plain `<<`, as the user wrote it or in a mapping copied from one.
 */
export const isMergeKey = (key: unknown): boolean =>
  isScalar(key) &&
  (key.type === undefined || key.type === Scalar.PLAIN) &&
  toKeyText(key) === mergeKeyText;

/** The mappings a merge key names, or `null` when its value is not one a YAML reader merges. */
const listMergedMappings = (value: unknown): readonly YAMLMap[] | null => {
  if (isMap(value)) {
    return [value];
  }
  return isSeq(value) && value.items.every((item) => isMap(item)) ? value.items : null;
};

/**
 * Lists what a mapping holds for a YAML reader that merges.
 *
 * @param mapping - the mapping, with no alias in it.
 * @returns its own pairs, with those it merges in where the merge key stands. Its own pair wins over
 *   a merged one, and an earlier merged mapping over a later one.
 */
export const listEffectivePairs = (mapping: YAMLMap): readonly Pair[] => {
  if (!mapping.items.some(({ key }) => isMergeKey(key))) {
    return mapping.items;
  }
  const names = new Set(
    mapping.items.filter(({ key }) => !isMergeKey(key)).map(({ key }) => toKeyText(key)),
  );
  return mapping.items.flatMap((pair) => {
    const merged = isMergeKey(pair.key) ? listMergedMappings(pair.value) : null;
    if (merged === null) {
      return [pair];
    }
    return merged.flatMap(listEffectivePairs).filter(({ key }) => {
      const name = toKeyText(key);
      const isNew = !names.has(name);
      names.add(name);
      return isNew;
    });
  });
};
