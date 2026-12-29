/**
 * The version of `site.json`'s shape that this release writes, and the newest it reads (F50, appendix §F).
 *
 * @remarks
 * Raise it with every change of the shape once a release has written one: an older CLI must stop at a model it would write
 * back with something missing.
 */
export const siteModelVersion = 1;
