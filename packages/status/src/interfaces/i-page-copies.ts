import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IPageFileSource } from './i-page-file-source.js';
import type { IPublishManifest } from './i-publish-manifest.js';
import type { ISiteModel } from './i-site-model.js';

/** A published page at one place. */
export interface IPageCopy {
  /** Reads its files. */
  source: IPageFileSource;
  /** Its `publish.json`. */
  manifest: IPublishManifest;
  /** Its model. */
  model: ISiteModel;
  /** The keys of the changes on record at that place, those no reader sees yet included when they can be listed. */
  changeKeys: readonly string[];
}

/** The copies of a page that moves without the admin (F50, design appendix §C, `publish --to`). */
export interface IPageCopies {
  /** The copies that can be read, the newest first. */
  copies: readonly IPageCopy[];
  /** What kept a place from giving the page, as sentences. */
  faults: readonly string[];
  /** The same as warnings, which say what was not checked and what to do. */
  diagnostics: readonly IDiagnostic[];
}
