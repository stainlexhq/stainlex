import { safeHtml } from '../services/safe-html.function.js';

/**
 * The mark of stainlex, in the colour of the text around it. It stands in the "Powered by" line and nowhere else: everywhere
 * else the page and the admin carry the team's own name and logo.
 */
export const brandMark = safeHtml`<svg viewBox="217 241 540 540" width="16" height="16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"><path d="M660 390C655 320 590 272 505 272C420 272 360 318 360 380C360 450 430 478 520 503C610 528 665 565 665 640C665 710 600 750 515 750C485 750 462 742 450 728"/><path d="M450 728L445 668Q441 648 420 635L372 607M450 728L340 663M450 728L397 752Q382 759 366 750L314 722"/></g><circle cx="372" cy="607" r="22" fill="#34C38F"/><circle cx="340" cy="663" r="22" fill="#B8F25C"/><circle cx="314" cy="722" r="22" fill="#34C38F"/></svg>`;
