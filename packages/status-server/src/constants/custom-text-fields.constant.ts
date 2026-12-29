import type { ICustomTextField } from '../interfaces/i-custom-text-field.js';
import { settingsWords } from './settings-words.constant.js';

const { custom: words } = settingsWords;

/** The fields for what a team writes for its page itself (F50, D263), in the order of the form. */
export const customTextFields: readonly ICustomTextField[] = [
  { name: 'customCss', label: words.css, hint: words.cssHint, rowCount: 10 },
  { name: 'customHeaderHtml', label: words.header, hint: words.headerHint, rowCount: 6 },
  { name: 'customFooterHtml', label: words.footer, hint: words.footerHint, rowCount: 6 },
];
