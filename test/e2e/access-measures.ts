/** What runs in a page to measure it (F50, task 1776). Each is an expression whose value is JSON. */

/** Everything that can be pressed or typed in. */
const controls =
  "a[href], button, select, summary, textarea, iframe, input:not([type='hidden']), [tabindex]:not([tabindex='-1'])";

/** How an element is called in a fault. */
const describeElement = `(element) => {
  const id = element.id === '' ? '' : '#' + element.id;
  const words = (element.ariaLabel ?? (element.innerText || element.title)).trim().replace(/\\s+/g, ' ').slice(0, 40);
  return element.localName + id + (element.name ? '[' + element.name + ']' : '') + ' "' + words + '"';
}`;

/** The controls lower than 44 pixels or narrower than 24. A link inside a sentence is as high as its line. */
export const listSmallTargets = `(() => {
  const describe = ${describeElement};
  const isInSentence = (element) =>
    getComputedStyle(element).display === 'inline' &&
    [...element.parentElement.childNodes].some((node) => node !== element && node.textContent.trim() !== '' &&
      (node.nodeType === Node.TEXT_NODE || getComputedStyle(node).display === 'inline'));
  return [...document.querySelectorAll(${JSON.stringify(controls)})]
    .filter((element) => element.checkVisibility() && !element.disabled && !isInSentence(element))
    .map((element) => [element, (element.closest('label') ?? element).getBoundingClientRect()])
    .filter(([, { width, height }]) => height < 43.9 || width < 24)
    .map(([element, { width, height }]) => describe(element) + ' ' + Math.round(width) + 'x' + Math.round(height));
})()`;

/** What stands over the edge of a page that scrolls sideways. */
export const listWideParts = `(() => {
  const describe = ${describeElement};
  const { clientWidth, scrollWidth } = document.documentElement;
  if (scrollWidth <= innerWidth && clientWidth <= innerWidth && scrollWidth <= clientWidth) return [];
  const wide = [...document.body.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().right > clientWidth + 1);
  return ['the page is ' + scrollWidth + ' wide', ...wide.slice(0, 5).map((element) => describe(element) + ' .' + element.className)];
})()`;

/** Where the Tab key should stop, in the order of the page: every control in sight, and one of each group of radio buttons. */
export const listTabStops = `(() => {
  const describe = ${describeElement};
  const all = [...document.querySelectorAll('*')];
  const isFirstOfGroup = (element) => {
    if (element.type !== 'radio') return true;
    const group = [...(element.form ?? document).querySelectorAll('input[type=radio]')].filter(({ name }) => name === element.name);
    return element === (group.find(({ checked }) => checked) ?? group[0]);
  };
  return [...document.querySelectorAll(${JSON.stringify(controls)})]
    .filter((element) => element.checkVisibility() && !element.disabled && element.tabIndex >= 0 && isFirstOfGroup(element))
    .map((element) => ({ place: all.indexOf(element), name: describe(element) }));
})()`;

/** The element with the focus: where it stands, and whether it and its ring are seen. */
export const readFocusStop = `(() => {
  const describe = ${describeElement};
  const element = document.activeElement;
  if (element === null || element === document.body || element === document.documentElement) return null;
  const all = [...document.querySelectorAll('*')];
  const shown = element.closest('label') ?? element;
  const box = shown.getBoundingClientRect();
  const faults = [];
  if (box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth) faults.push('outside the window');
  const points = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5]].map(([x, y]) => [box.left + box.width * x, box.top + box.height * y])
    .filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
  const isSeen = points.length === 0 || points.some(([x, y]) => {
    const top = document.elementFromPoint(x, y);
    return top !== null && (shown.contains(top) || top.contains(shown));
  });
  if (!isSeen) faults.push('covered by something');
  const hasRing = [element, element.nextElementSibling, element.closest('label')].some((one) => {
    if (one === null) return false;
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(one);
    return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 && outlineColor !== 'rgba(0, 0, 0, 0)';
  });
  // Whatever has the focus in a frame has its ring there.
  if (!hasRing && element.localName !== 'iframe') faults.push('no ring');
  return { place: all.indexOf(element), name: describe(element), faults, isInLayer: element.closest(':popover-open') !== null,
    box: [box.left, box.top + scrollY, box.right, box.bottom + scrollY].map(Math.round) };
})()`;

/** The boxes, switches and menu entries that forced colours draw alike, whether they are chosen or not. */
export const listLostStates = `(() => {
  const describe = ${describeElement};
  // Whatever has no ground of its own shows the one behind it.
  const readGround = (element, pseudo) => {
    const { backgroundColor, content } = getComputedStyle(element, pseudo);
    return content === 'none' || /, 0\\)$/.test(backgroundColor) ? getComputedStyle(document.body).backgroundColor : backgroundColor;
  };
  const look = (element) => [readGround(element), getComputedStyle(element).textDecorationLine].join('|');
  const faults = [];
  for (const input of document.querySelectorAll('input:is([type=checkbox], [type=radio])')) {
    if (!input.checkVisibility()) continue;
    const shown = getComputedStyle(input).opacity === '0' ? input.nextElementSibling : input;
    const group = [...(input.form ?? document).querySelectorAll('input')].filter(({ name, type }) => name === input.name && type === input.type);
    const before = group.map(({ checked }) => checked);
    const [chosen, other] = [true, false].map((isChosen) => {
      input.checked = isChosen;
      return look(shown);
    });
    group.forEach((one, index) => { one.checked = before[index]; });
    if (chosen === other) faults.push(describe(input));
  }
  for (const current of document.querySelectorAll('nav [aria-current]')) {
    const other = [...current.closest('nav').querySelectorAll('a:not([aria-current])')][0];
    if (current.checkVisibility() && look(current) === look(other)) faults.push(describe(current));
  }
  return faults;
})()`;

/**
 * What axe-core leaves open: the edges of fields and the marks of states, which need 3 to 1, and the text on the light behind
 * the headline, which needs 4.5 to 1, or 3 to 1 when it is large, where the light is strongest.
 */
export const listFaintParts = `(() => {
  const describe = ${describeElement};
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  // The canvas lays colours over each other as the page does, whatever way they are written.
  const mix = (...colours) => {
    context.clearRect(0, 0, 1, 1);
    colours.forEach((colour) => { context.fillStyle = colour; context.fillRect(0, 0, 1, 1); });
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const luminance = (parts) => parts.map((part) => part / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
    .reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
  const contrast = (one, other) => {
    const [light, dark] = [one, other].map(luminance).sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };
  const listGrounds = (element) => element === null ? [] : [...listGrounds(element.parentElement), getComputedStyle(element).backgroundColor];
  const faults = [];
  const judge = (element, colour, grounds, least) => {
    const ground = mix(...grounds);
    const found = contrast(mix(...grounds, colour), ground);
    if (found < least) faults.push(describe(element) + ': ' + found.toFixed(2) + ' to 1');
  };
  const listShown = (selector) => [...document.querySelectorAll(selector)].filter((element) => element.checkVisibility());
  for (const field of listShown('.input, .choice input, .segments')) {
    if (field === document.activeElement || field.matches('[type=color]')) continue;
    judge(field, getComputedStyle(field).borderTopColor, listGrounds(field.parentElement), 3);
  }
  for (const mark of listShown('.icon')) judge(mark.parentElement, getComputedStyle(mark).stroke, listGrounds(mark), 3);
  for (const bar of listShown('.uptime-bars, .uptime-bars i')) {
    const [colour] = /(rgb|color)[^)]*\\)/.exec(getComputedStyle(bar).backgroundImage) ?? [];
    if (colour !== undefined) judge(bar.closest('li'), colour, listGrounds(bar.closest('.panel')), 3);
  }
  for (const hero of listShown('.status-hero')) {
    const [glow] = /rgba?\\([^)]*\\)/.exec(getComputedStyle(hero, '::before').backgroundImage) ?? ['transparent'];
    const grounds = [...listGrounds(hero), glow];
    for (const part of hero.querySelectorAll('*')) {
      const { backgroundClip, backgroundImage, color, fontSize } = getComputedStyle(part);
      if (![...part.childNodes].some(({ nodeType, data }) => nodeType === 3 && data.trim() !== '')) continue;
      // WCAG's large text, such as the headline.
      const least = parseFloat(fontSize) >= 24 ? 3 : 4.5;
      const colours = backgroundClip === 'text' ? backgroundImage.match(/rgba?\\([^)]*\\)/g) : [color];
      colours.forEach((one) => judge(part, one, grounds, least));
    }
  }
  return faults;
})()`;

/** Sets the text as wide apart as WCAG 1.4.12 lets a reader do, and lists what is cut off then. */
export const listCutOffText = `(() => {
  const describe = ${describeElement};
  const isCut = (element) => {
    const { overflowX, overflowY, clipPath, webkitLineClamp } = getComputedStyle(element);
    // A browser shows one line of a field, and the rest of it as somebody moves through it.
    if (element.matches('input, select')) return false;
    const isHiding = [overflowX, overflowY].some((overflow) => /hidden|clip/.test(overflow));
    return isHiding && clipPath === 'none' && webkitLineClamp === 'none' && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1);
  };
  const cutBefore = new Set([...document.querySelectorAll('body *')].filter(isCut));
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }');
  document.adoptedStyleSheets = [sheet];
  const cut = [...document.querySelectorAll('body *')].filter((element) => element.checkVisibility() && !cutBefore.has(element) && isCut(element)).map(describe);
  const { scrollWidth, clientWidth } = document.documentElement;
  document.adoptedStyleSheets = [];
  return [...cut.map((name) => name + ' is cut off'), ...(scrollWidth > clientWidth ? ['the page is ' + scrollWidth + ' wide'] : [])];
})()`;
