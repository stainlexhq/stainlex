import type { ISiteModel } from '@stainlex/status';

/** One file of the page as `GET P/preview` gives it (F50, appendix §D). */
export interface IApiPreviewFile {
  /** Its key in the public store, such as `index.html` or `incidents/<id>`. */
  key: string;
  /** The media type readers get it with. */
  content_type: string;
  /** How `content` is written: as itself, or in Base64 for an image. */
  encoding: 'utf-8' | 'base64';
  /** What is in it. */
  content: string;
}

/** What `GET P/preview` answers: the page as it would be published now (F50, appendix §D). */
export interface IApiPreview {
  /** The page. */
  page_id: string;
  /** The version of stainlex that drew it. */
  generator: string;
  /** The public model, in the form of `site/<hash>.json`: all of it may be public. */
  model: ISiteModel;
  /** Every file, in the order of their keys; none with `files=false`. */
  files: readonly IApiPreviewFile[];
  /** The images and old pages that could not be read from the public store, and are not in `files`. */
  missing_keys: readonly string[];
}
