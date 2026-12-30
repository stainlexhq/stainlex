import type { IChangeText } from '../interfaces/i-change-text.js';

/**
 * Turns the fields a person changes into the texts the change log keeps (F50, design part 1 §4.2).
 *
 * @param values - the new values, or the ones they replace.
 * @param changed - the change: only the fields it sets are taken, in its order.
 * @returns a text for each field: a list as its items with a space between, and an empty text for no value.
 */
export function toChangeTexts<TFields extends object>(
  values: TFields,
  changed: Partial<TFields> = values,
): IChangeText[] {
  return listSetNames(changed).map((name) => {
    const value = values[name] ?? '';
    return { name, text: Array.isArray(value) ? value.join(' ') : String(value) };
  });
}

/**
 * Puts the changed fields over the present ones (F50, design part 1 §4.2).
 *
 * @param present - all fields as they are, or as they usually are.
 * @param changed - the change: a field that is left out or `undefined` stays, and `null` clears it.
 * @returns all fields as they are to be.
 */
export function mergeFields<TFields extends object>(
  present: TFields,
  changed: Partial<TFields>,
): TFields {
  const merged = { ...present };
  for (const name of listSetNames(changed)) Object.assign(merged, { [name]: changed[name] });
  return merged;
}

/** @returns the names of the fields that are not `undefined`, in their order. */
function listSetNames<TFields extends object>(
  fields: TFields,
): Array<Extract<keyof TFields, string>> {
  return (Object.keys(fields) as Array<Extract<keyof TFields, string>>).filter(
    (name) => fields[name] !== undefined,
  );
}
