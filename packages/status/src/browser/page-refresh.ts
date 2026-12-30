import type { IReusableElements } from './interfaces/i-reusable-elements.js';

/** What the script itself writes, so that a newer page leaves it alone. */
const ownElements = '[data-status-notice], [data-status-announce], [data-status-sign-up-failure]';

/** Whether the server drew a list open. The element does not remember it once the reader has opened or closed it. */
const drawnOpen = new WeakMap<Element, boolean>();

/** Remembers which lists the server drew open. Called once, before the reader can touch one. */
export function rememberOpenLists(): void {
  for (const list of document.querySelectorAll('details')) {
    drawnOpen.set(list, list.open);
  }
}

/** @returns a node's `data-status-key`, or `null` for one without. */
function readKey(node: Node): string | null {
  return node instanceof Element ? node.getAttribute('data-status-key') : null;
}

/** @returns every element of a page that has a key, by its key. */
function mapKeys(page: Document): Map<string, Element> {
  const keyed = Array.from(page.querySelectorAll('[data-status-key]'));
  return new Map(keyed.map((element) => [readKey(element) ?? '', element]));
}

/** Opens a list only when the server newly opened it, because it has trouble now. Otherwise the reader's choice stays. */
function updateOpenList(list: HTMLDetailsElement, isDrawnOpen: boolean): void {
  if (isDrawnOpen && drawnOpen.get(list) !== true) {
    list.open = true;
  }
  drawnOpen.set(list, isDrawnOpen);
}

/** Gives an element the attributes of its newer version. */
function updateAttributes(current: Element, next: Element): void {
  const isList = current instanceof HTMLDetailsElement;
  if (isList) {
    updateOpenList(current, next.hasAttribute('open'));
  }
  const isOurs = (name: string): boolean => !(isList && name === 'open') && name !== 'style';
  for (const { name, value } of Array.from(next.attributes)) {
    if (isOurs(name) && current.getAttribute(name) !== value) {
      current.setAttribute(name, value);
    }
  }
  for (const { name } of Array.from(current.attributes)) {
    if (isOurs(name) && !next.hasAttribute(name)) {
      current.removeAttribute(name);
    }
  }
}

/** Finds the node that becomes a new one: by key wherever it is, or else the next one of its kind without a key. */
function findReusable(wanted: Node, from: Node | null, reusable: IReusableElements): Node | null {
  const key = readKey(wanted);
  if (key !== null) {
    const element = reusable.byKey.get(key);
    return element?.nodeName === wanted.nodeName ? element : null;
  }
  let candidate = from;
  while (candidate !== null && readKey(candidate) === null) {
    if (candidate.nodeName === wanted.nodeName) {
      return candidate;
    }
    candidate = candidate.nextSibling;
  }
  return null;
}

/**
 * Removes what stands before a reused node, up to one that is still wanted. To remove is better than to move: a moved
 * element loses the focus.
 *
 * @returns the reused node, or the one it has to be moved in front of.
 */
function removeBefore(
  reused: Node,
  from: Node | null,
  { wantedKeys }: IReusableElements,
): Node | null {
  let cursor = from;
  while (cursor !== null && cursor !== reused && !wantedKeys.has(readKey(cursor) ?? '')) {
    const following = cursor.nextSibling;
    cursor.parentNode?.removeChild(cursor);
    cursor = following;
  }
  return cursor;
}

/** Removes a node and all that follow it in its parent. */
function removeRest(from: Node | null): void {
  let cursor = from;
  while (cursor !== null) {
    const following = cursor.nextSibling;
    cursor.parentNode?.removeChild(cursor);
    cursor = following;
  }
}

/** Turns a node into its newer version. */
function updateNode(current: Node, next: Node, reusable: IReusableElements): void {
  if (!(current instanceof Element && next instanceof Element)) {
    if (current.nodeValue !== next.nodeValue) {
      current.nodeValue = next.nodeValue;
    }
    return;
  }
  if (!current.matches(ownElements)) {
    updateAttributes(current, next);
    updateChildren(current, next, reusable);
  }
}

/** Turns the children of an element into the newer ones, with as few changes as it can. */
function updateChildren(current: Element, next: Element, reusable: IReusableElements): void {
  let cursor: Node | null = current.firstChild;
  for (const wanted of Array.from(next.childNodes)) {
    const reused = findReusable(wanted, cursor, reusable);
    if (reused === null) {
      current.insertBefore(document.importNode(wanted, true), cursor);
      continue;
    }
    if (reused.parentNode === current) {
      cursor = removeBefore(reused, cursor, reusable);
    }
    if (reused === cursor) {
      cursor = cursor.nextSibling;
    } else {
      current.insertBefore(reused, cursor);
    }
    updateNode(reused, wanted, reusable);
  }
  removeRest(cursor);
}

/** Runs a change of the page, and leaves what the reader looks at where it is on the screen. */
function keepPlace(change: () => void): void {
  if (scrollY === 0) {
    change();
    return;
  }
  const focused = document.activeElement === document.body ? null : document.activeElement;
  const places = [focused, ...document.querySelectorAll('[data-status-key]')]
    .filter((element) => element !== null)
    .map((element) => ({ element, top: element.getBoundingClientRect().top }))
    .filter(({ top }) => top >= 0 && top < innerHeight);
  // Most browsers do the same by themselves, and twice is too much.
  const { style } = document.documentElement;
  style.overflowAnchor = 'none';
  change();
  const place = places.find(({ element }) => element.isConnected);
  if (place !== undefined) {
    const moved = place.element.getBoundingClientRect().top - place.top;
    scrollBy({ top: moved, behavior: 'instant' });
  }
  style.overflowAnchor = '';
}

/** @returns the stylesheets of a page. */
function listStyles(page: Document): HTMLLinkElement[] {
  return Array.from(page.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
}

/** @returns the stylesheets of one page that another has not got. */
function listOtherStyles(page: Document, other: Document): HTMLLinkElement[] {
  const present = new Set(listStyles(other).map((link) => link.getAttribute('href')));
  return listStyles(page).filter((link) => !present.has(link.getAttribute('href')));
}

/**
 * Finds the open page's stylesheet that has to stay after a newer one, since the last one wins: the team's own stays after
 * ours when only ours is new.
 *
 * @returns the element, or `null` when the newer one goes last.
 */
function findStyleAfter(newer: HTMLLinkElement, next: Document): HTMLLinkElement | null {
  const nextStyles = listStyles(next);
  const later = nextStyles.slice(nextStyles.indexOf(newer) + 1);
  const laterAddresses = new Set(later.map((link) => link.getAttribute('href')));
  return listStyles(document).find((link) => laterAddresses.has(link.getAttribute('href'))) ?? null;
}

/** Adds the styles only the newer page has, and waits for them, so that nothing is seen without its style. */
async function addStyles(next: Document): Promise<void> {
  const added = listOtherStyles(next, document);
  await Promise.all(
    added.map(
      (newer) =>
        new Promise((resolve) => {
          const link = document.importNode(newer);
          link.addEventListener('load', resolve);
          link.addEventListener('error', resolve);
          document.head.insertBefore(link, findStyleAfter(newer, next));
        }),
    ),
  );
}

/** @returns the text of the page's news, to tell whether a newer page says anything new. */
function readNews(): string {
  return (document.querySelector('main')?.textContent ?? '').replace(/\s+/g, ' ');
}

/** Turns the open page into the newer one, and gives the focus back if its element had to move. */
function updatePage(next: Document): void {
  const focused = document.activeElement;
  const reusable = { byKey: mapKeys(document), wantedKeys: new Set(mapKeys(next).keys()) };
  updateAttributes(document.documentElement, next.documentElement);
  updateNode(document.body, next.body, reusable);
  if (focused instanceof HTMLElement && focused !== document.activeElement) {
    focused.focus({ preventScroll: true });
  }
}

/**
 * Shows a newer page in place of the open one (F50, design part 1 §5.2). Elements that stay are changed and not
 * replaced, so the place on the page, the focus, selected text, open lists and what is typed in a field all stay.
 *
 * @param next - the newer page.
 * @param isWanted - asked once the new styles have loaded: whether the page is still to be shown.
 * @returns whether the news on it changed, or `null` when it was not shown.
 */
export async function showPage(next: Document, isWanted: () => boolean): Promise<boolean | null> {
  await addStyles(next);
  if (!isWanted()) {
    return null;
  }
  const newsBefore = readNews();
  keepPlace(() => {
    updatePage(next);
  });
  const [title, nextTitle] = [document, next].map((page) => page.querySelector('title'));
  if (title && nextTitle) {
    updateAttributes(title, nextTitle);
  }
  document.title = next.title;
  for (const link of listOtherStyles(document, next)) {
    link.remove();
  }
  return readNews() !== newsBefore;
}
