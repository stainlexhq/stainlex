/**
 * A JSON object that another site wrote (F50, hub design H4.3): any field may be missing, or of a type nobody promised, so
 * each is read through a check and never trusted.
 */
export type IForeignFields = Readonly<Record<string, unknown>>;
