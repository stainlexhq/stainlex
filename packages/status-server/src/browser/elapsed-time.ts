import { formatLength } from './format-length.js';

const refreshMs = 15_000;

/**
 * Keeps lengths such as `12 minutes` right while a screen stays open. The server says how long it was when it drew the
 * screen, so a device whose clock is wrong shows the same.
 */
export function keepElapsedTimes(): void {
  const openedAt = Date.now();
  const refresh = (): void => {
    for (const element of document.querySelectorAll<HTMLElement>('[data-elapsed]')) {
      element.textContent = formatLength(Number(element.dataset.elapsed) + Date.now() - openedAt);
    }
  };
  setInterval(refresh, refreshMs);
  // A phone stops the clock of a page that nobody looks at.
  document.addEventListener('visibilitychange', refresh);
}
