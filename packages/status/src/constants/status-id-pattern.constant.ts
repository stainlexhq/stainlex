/**
 * What the id of an incident, a component or an update may be, as a part of a regular expression: 12 lower-case letters and
 * digits as ours and Statuspage's, and up to 40, since those of Instatus have 25 and more (F50, task 1907).
 *
 * @remarks
 * An imported id becomes the name of a file and a part of an address. So nothing that means something in either, such as a
 * dot, a slash or a capital letter, may ever be allowed here.
 */
export const statusIdPattern = '[a-z0-9]{12,40}';

/**
 * What an id in an old address of Instatus may be, as {@link statusIdPattern}. Theirs have 25 characters and more, so a shorter word
 * that somebody mistyped is not taken for one.
 */
export const movedIdPattern = '[a-z0-9]{20,40}';

/** An id made here: of a change, or of what a change without the admin opens. These stay at 12 (F50, appendix §A). */
export const newStatusIdPattern = /^[a-z0-9]{12}$/;
