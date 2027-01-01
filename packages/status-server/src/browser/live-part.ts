/** How long from one look to the next. */
const lookMs = 10_000;

/** @returns whether nobody would lose their place: the page is seen, and the person is in no link, button or menu of it. */
function isAtRest(): boolean {
  const { activeElement, body, visibilityState } = document;
  return visibilityState === 'visible' && (activeElement === null || activeElement === body);
}

/**
 * Loads a screen again now and then while it tells of work on the server (F50, task 1808). The policy of the admin lets no script of
 * such a screen call the server, so it is the page that is loaded. The browser keeps the place to which it was scrolled.
 */
export function keepLive(): void {
  setInterval(() => {
    if (isAtRest()) location.reload();
  }, lookMs);
}
