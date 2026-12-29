import type { SafeHtml } from '../services/safe-html.function.js';
import type { IPageAssetKeys } from './i-page-asset-keys.js';
import type { ISiteModel } from './i-site-model.js';

/** One public page, as the shell frames it (F50 look §4). */
export interface IPageFrame {
  /** The model the page is drawn from. */
  model: ISiteModel;
  /** The files it loads. */
  assets: IPageAssetKeys;
  /** What it says first; it stands before the page's name in the browser's tab. */
  title: string;
  /** The path of the navigation's line to mark, empty for the front page; `null` when it is on none of them. */
  navigationPath: string | null;
  /** Whether nothing on it will change, so that an open one never asks for a newer one. */
  isFinal: boolean;
  /** What is in `<main>`. */
  content: SafeHtml;
}
