import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';

/** A root key that JSONPath can name with a dot; any other is written in brackets. */
const plainKey = /^[A-Za-z_]\w*$/;
/** Every OpenAPI document has it, so it is always there to copy when a new root key is made. */
const existingRootTarget = '$.info';

/**
 * Writes a merge into the root of the spec as `openapi.transforms` entries (F5), one root key at a
 * time, for the sources whose overlays and overrides may target the whole document (M19 design §4.2).
 *
 * @remarks
 * - No transform may target the root (`Transform/Failed`, `rootNotUpdatable`), so a key both sides
 *   hold as an object is merged where it is, and any other key the spec has is updated.
 * - `merge` and `update` need a node to act on, so a root key the spec lacks is made first: `copy`
 *   is the one command whose destination need not exist. Its value is replaced by the `update` after
 *   it.
 */
export class RootMergeTransformService {
  /**
   * Splits a root merge.
   *
   * @param root - the spec as the earlier transforms leave it.
   * @param value - the partial document to merge.
   * @param reason - where the merge comes from; every entry carries it.
   * @returns the entries, in key order; none for an empty value.
   */
  public split(root: IJsonObject, value: IJsonObject, reason: string): readonly IJsonObject[] {
    return Object.entries(value).flatMap(([key, item]) => {
      const target = plainKey.test(key) ? `$.${key}` : `$['${key}']`;
      const existing = root[key];
      if (isJsonObject(existing) && isJsonObject(item)) {
        return [{ command: 'merge', reason, args: { target, value: item } }];
      }
      const update = { command: 'update', reason, args: { target, value: item } };
      return existing === undefined
        ? [
            {
              command: 'copy',
              reason: `${reason}: makes ${target}, which the next entry sets`,
              args: { from: existingRootTarget, to: target },
            },
            update,
          ]
        : [update];
    });
  }

  /**
   * The root keys after a merge, for judging the next one.
   *
   * @param root - the spec before it.
   * @param value - the partial document merged.
   * @returns the spec with every key of `value` set; an object both sides hold keeps both's keys.
   */
  public merge(root: IJsonObject, value: IJsonObject): IJsonObject {
    const merged: Record<string, JsonValue> = { ...root };
    for (const [key, item] of Object.entries(value)) {
      const existing = merged[key];
      merged[key] = isJsonObject(existing) && isJsonObject(item) ? { ...existing, ...item } : item;
    }
    return merged;
  }
}
