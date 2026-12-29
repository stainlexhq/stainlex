import type { PageFields } from '@stainlex/status';

/** What a team wrote for its page itself (F50, D263). */
export type CustomTexts = Pick<PageFields, 'customCss' | 'customHeaderHtml' | 'customFooterHtml'>;
