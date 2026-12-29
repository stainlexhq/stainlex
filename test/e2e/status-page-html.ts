import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The approved pages, until the real ones are drawn (F50, task 1733). */
const mockupsDirectory = fileURLToPath(
  new URL('../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/', import.meta.url),
);

/** The approved pages a test can publish. */
export type StatusMockup = 'page-ok' | 'page-incident' | 'page-downtime';

/** What a published page says for the script, besides its text. */
export interface IStatusPageMarks {
  /** Its serial number, or `final` for the page of an event that is over. */
  readonly serial: number | 'final';
  /** When its data last changed, in UTC. */
  readonly changedAt: string;
  /** The address of the script. */
  readonly scriptAddress: string;
}

/** @returns a mockup's file. */
export function readMockupFile(path: string): Buffer {
  return readFileSync(`${mockupsDirectory}${path}`);
}

/** Replaces what a pattern finds, and fails when it finds nothing, so that a changed mockup is noticed. */
function replaceFound(text: string, pattern: RegExp | string, replacement: string): string {
  const replaced = text.replaceAll(pattern, replacement);
  if (replaced === text) {
    throw new Error(`the mockup has no ${String(pattern)}`);
  }
  return replaced;
}

/** Adds an attribute to every element a name can be read from, such as each part with its `h4`. */
function addKeys(html: string, pattern: RegExp, kind: string): string {
  return html.replaceAll(pattern, (found: string, tag: string, name: string) => {
    const key = `${kind}:${name.toLowerCase().replaceAll(' ', '-')}`;
    return found.replace(tag, `${tag} data-status-key="${key}"`);
  });
}

/** Gives the blocks and rows of a mockup the keys of appendix §E. */
function addAllKeys(html: string): string {
  const blocks = [
    ['<article class="panel event-wide" aria-labelledby="incident"', 'event:card-payments'],
    ['<div class="columns columns-even">\n<article', 'downtime', '<article'],
    ['<article class="panel" aria-labelledby="work-now"', 'event:database-upgrade'],
    ['<section class="panel" aria-labelledby="parts"', 'parts'],
    ['<section class="panel" aria-labelledby="planned"', 'planned'],
    ['<div class="columns columns-even">\n<section', 'past-and-updates', '<section'],
    ['<section class="panel" id="get-updates"', 'get-updates'],
  ] as const;
  const withBlocks = blocks.reduce((text, [start, key, next = '']) => {
    const tag = start.slice(0, start.length - next.length).replace(/>\n$/, '');
    return text.replace(start, `${tag} data-status-key="${key}"${start.slice(tag.length)}`);
  }, html);
  const withRows = addKeys(
    addKeys(withBlocks, /(<li class="part part-with-uptime")>\n<h4[^>]*>([^<]+)/g, 'part'),
    /(<details class="part-group") open>.*?<h3>([^<]+)/g,
    'group',
  );
  return addKeys(
    withRows,
    /(<label class="choice")><input type="checkbox" name="part" value="([^"]+)"/g,
    'choice',
  );
}

/**
 * Turns an approved mockup into a page as it will be published: with the marks of appendix §E, its own content policy and
 * the script, and without what is only in the mockups.
 *
 * @param mockup - which page.
 * @param marks - what it says for the script.
 * @returns the HTML.
 */
export function createStatusPage(mockup: StatusMockup, marks: IStatusPageMarks): string {
  const replacements: Array<[RegExp | string, string]> = [
    [
      '<html lang="en">',
      `<html lang="en" data-status-serial="${String(marks.serial)}" data-status-changed="${marks.changedAt}" ` +
        'data-status-live="/live.json" data-status-zone="America/New_York">',
    ],
    [
      '<meta charset="utf-8">',
      '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
        "script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'\">",
    ],
    ['<script src="mockup.js"></script>', `<script src="${marks.scriptAddress}" defer></script>`],
    ['href="status.css"', 'href="/status.css"'],
    [
      '<div role="status">',
      '<p class="hidden-text" role="status" data-status-announce="Page updated."></p>\n' +
        '<div role="status" data-status-key="notices">',
    ],
    [
      'class="status-notice" id="out-of-date"',
      'class="status-notice" data-status-notice="old" hidden',
    ],
    [
      'class="status-notice" id="by-hand"',
      'class="status-notice" data-status-notice="by-hand" hidden',
    ],
    [/(Last confirmed|Updated by hand at) \d\d:\d\d EST/g, '$1 <span data-status-time></span>'],
  ];
  if (mockup === 'page-downtime') {
    replacements.push(
      [
        'id="window-now"',
        'data-status-key="event:new-address" data-status-starts="2027-01-13T10:00:00Z" ' +
          'data-status-ends="2027-01-13T10:30:00Z"',
      ],
      ['<span class="planned-later">', '<span data-status-window="planned">'],
      ['<span class="planned-now">', '<span data-status-window="now" hidden>'],
    );
  }
  const html = readMockupFile(`${mockup}.html`).toString('utf8');
  return addAllKeys(
    replacements.reduce((text, [pattern, marked]) => replaceFound(text, pattern, marked), html),
  );
}

/** @returns the approved style, with the states a mockup opens by `:target` shown by the script's `hidden` instead. */
export function createStatusStyle(): string {
  const replacements: Array<[string, string]> = [
    ['.status-notice { display: none; ', '.status-notice { '],
    ['.status-notice:target { display: block; }', '.status-notice[hidden] { display: none; }'],
    ['#out-of-date:target', "[data-status-notice='old']:not([hidden])"],
  ];
  return replacements.reduce(
    (text, [found, written]) => replaceFound(text, found, written),
    readMockupFile('status.css').toString('utf8'),
  );
}
