/**
 * The version of `site.json`'s shape that this release writes, and the newest it reads (F50, appendix §F). It reads every
 * older one too: version 2 only added `page.subscriberUrl`, which may be missing, and version 3 `linkedPages` and
 * `page.linkedPagesTitle`, without which a page has no list of other status pages.
 *
 * @remarks
 * Raise it with every change of the shape once a release has written one: an older CLI must stop at a model it would write
 * back with something missing.
 */
export const siteModelVersion = 3;
