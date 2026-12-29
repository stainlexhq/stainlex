import { safeHtml } from '../services/safe-html.function.js';

/** The mark of stainlex beside the name of the page, in the colour of the text around it. */
export const brandMark = safeHtml`<svg viewBox="217 241 540 540" width="16" height="16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"><path d="M660 390C655 320 590 272 505 272C420 272 360 318 360 380C360 450 430 478 520 503C610 528 665 565 665 640C665 710 600 750 515 750C485 750 462 742 450 728"/><path d="M450 728L445 668Q441 648 420 635L372 607M450 728L340 663M450 728L397 752Q382 759 366 750L314 722"/></g><circle cx="372" cy="607" r="22" fill="#34C38F"/><circle cx="340" cy="663" r="22" fill="#B8F25C"/><circle cx="314" cy="722" r="22" fill="#34C38F"/></svg>`;

/** The same mark as a file for the browser's tab, in a green that reads on a light and on a dark one. */
export const brandIcon = safeHtml`<svg xmlns="http://www.w3.org/2000/svg" viewBox="217 241 540 540"><g fill="none" stroke="#0f9d6e" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"><path d="M660 390C655 320 590 272 505 272C420 272 360 318 360 380C360 450 430 478 520 503C610 528 665 565 665 640C665 710 600 750 515 750C485 750 462 742 450 728"/><path d="M450 728L445 668Q441 648 420 635L372 607M450 728L340 663M450 728L397 752Q382 759 366 750L314 722"/></g></svg>
`;
