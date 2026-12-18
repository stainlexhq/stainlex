/**
 * One typeface the monitor's HTML pages embed (design §4.11, G-27): the latin subset of a website font, as variable
 * woff2, so a page that is opened from a file requests nothing.
 */
export interface IMonitorThemeFont {
  /** The CSS family name, as the website's `--font-sans` or `--font-mono` names it. */
  family: string;
  /** The typeface's copyright line, written into the page beside its face (SIL OFL 1.1). */
  copyright: string;
  /** Where the woff2 file was downloaded from, unchanged. */
  sourceUrl: string;
  /** The SHA-256 of the woff2 bytes, lowercase hex. */
  sha256: string;
  /** The woff2 bytes, base64-encoded. */
  woff2Base64: string;
}
