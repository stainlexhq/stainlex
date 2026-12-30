const prefix = 'stainlex draft ';
const draftLifetimeMs = 86_400_000;

/** What somebody typed into a form, as the browser keeps it. */
interface IFormDraft {
  /** When it was typed, in milliseconds since 1970. */
  atMs: number;
  /** The fields as the form would send them. */
  fields: Array<[string, string]>;
}

/** The part of the browser's store that drafts need. */
type DraftStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The fields that are the page's own: what it had when it was drawn, and who may send it. */
const pageFields = /^(?:formToken|readBack|seen.*|zone|chosenZone|action)$/;

/** Does something with the browser's store. A browser that keeps nothing loses nothing else by it. */
export function useBrowserStore<Result>(use: (store: DraftStore) => Result): Result | null {
  try {
    return use(localStorage);
  } catch {
    return null;
  }
}

/**
 * Keeps what a form holds.
 *
 * @param store - the browser's store.
 * @param name - the name of the draft.
 * @param fields - the fields as the form would send them. The id of its change is kept with them, so that sending the form
 *   again after a lost answer makes nothing twice; the token of the session is not.
 * @param nowMs - now.
 */
export function saveDraft(
  store: DraftStore,
  name: string,
  fields: ReadonlyArray<[string, string]>,
  nowMs: number,
): void {
  const typed = fields.filter(([field]) => !pageFields.test(field));
  const draft: IFormDraft = { atMs: nowMs, fields: typed };
  store.setItem(`${prefix}${name}`, JSON.stringify(draft));
}

/**
 * Reads what a form held.
 *
 * @param store - the browser's store.
 * @param name - the name of the draft.
 * @param nowMs - now.
 * @returns its fields; `null` without a draft, and for one that is older than a day.
 */
export function readDraft(
  store: DraftStore,
  name: string,
  nowMs: number,
): ReadonlyArray<[string, string]> | null {
  const draft = JSON.parse(store.getItem(`${prefix}${name}`) ?? 'null') as IFormDraft | null;
  return draft === null || nowMs - draft.atMs > draftLifetimeMs ? null : draft.fields;
}

/** Forgets what a form held. */
export function deleteDraft(store: DraftStore, name: string): void {
  store.removeItem(`${prefix}${name}`);
}
