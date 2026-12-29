import type { ISitePage } from './i-site-page.js';

/** What an owner sets about the page itself (F50, design appendix §D, screen 8): all of it is public. */
export type PageFields = Omit<ISitePage, 'id' | 'url'>;
