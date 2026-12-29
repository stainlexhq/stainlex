/** The kinds of image the page takes (F50, design part 3 §11). Each value is the ending of the file we write. */
export enum ImageKind {
  /** PNG. */
  png = 'png',
  /** JPEG. */
  jpeg = 'jpg',
  /** WebP. */
  webp = 'webp',
  /** An icon file of Windows, for the browser's tab. */
  icon = 'ico',
}
