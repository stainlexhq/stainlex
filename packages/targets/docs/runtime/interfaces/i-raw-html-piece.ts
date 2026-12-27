import type rehypeRaw from 'rehype-raw';

/**
 * The tree of a description between Markdown and HTML, as the plugin that parses its raw HTML takes it. The type comes
 * from the plugin, because a site does not install the package that names it.
 */
export type DescriptionTree = Parameters<ReturnType<typeof rehypeRaw>>[0];

/** The file a description is rendered from, which carries the site's base path. */
export type DescriptionFile = Parameters<ReturnType<typeof rehypeRaw>>[1];

/** One piece of raw HTML of a description. */
export interface IRawHtmlPiece {
  /** The piece, whose text is still to be parsed. */
  readonly node: Extract<DescriptionTree['children'][number], { type: 'raw' }>;
  /** The character of the text right before it; empty when there is none. */
  readonly before: string;
}
