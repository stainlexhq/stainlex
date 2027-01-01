import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AccessCheck, windows } from './access-check.ts';
import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { type AccessLook, StatusAccessTour } from './status-access-tour.ts';

/**
 * F50, task 1776: everyone can use the status page and its admin, as far as a machine can tell. What a person with a screen
 * reader checks is in `wiki/07-implementation/phase-4/f50-accessibility-proof-v1.md`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 600_000 };

const tours = [
  ['the public page', StatusAccessTour.visitPages.bind(StatusAccessTour)],
  ['the pages of a subscriber', StatusAccessTour.visitSubscribers.bind(StatusAccessTour)],
  [
    'the API, conflicts, a restored page and a viewer',
    StatusAccessTour.visitUpkeep.bind(StatusAccessTour),
  ],
  ['the import from Instatus', StatusAccessTour.visitImport.bind(StatusAccessTour)],
  ['the drafts of the monitor', StatusAccessTour.visitDrafts.bind(StatusAccessTour)],
  ["the admin's screens", StatusAccessTour.visitAdmin.bind(StatusAccessTour)],
  [
    'the sign-in, the set-up and the pages that say no',
    StatusAccessTour.visitDoors.bind(StatusAccessTour),
  ],
] as const;

/** Colours that are changed at once, for a look at a page that is not halfway between two themes. */
const lessMotion = { name: 'prefers-reduced-motion', value: 'reduce' };

/** Everything that would still move for a reader who wants less motion. */
const listMotion = `[...document.querySelectorAll('*')].filter((element) => {
  const { animationName, scrollBehavior, transitionDuration } = getComputedStyle(element);
  return animationName !== 'none' || scrollBehavior === 'smooth' || /[1-9]/.test(transitionDuration);
}).map((element) => element.outerHTML.slice(0, 80) + ' moves')`;

describe.each(tours)('everyone can use %s (F50, task 1776)', options, (_name, visit) => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let check: AccessCheck;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-access-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    check = new AccessCheck(browser);
    // The typed times of the forms are in the zone of the browser.
    await browser.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/London' });
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    await check.setMedia(lessMotion);
    await check.setWindow(windows.phone);
  });

  /** Looks at a page in several windows, one after the other. */
  function lookIn(names: ReadonlyArray<keyof typeof windows>, look: AccessLook): AccessLook {
    return async () => {
      const found: string[] = [];
      for (const name of names) {
        await check.setWindow(windows[name]);
        found.push(...(await look()).map((fault) => `${name}: ${fault}`));
      }
      return found;
    };
  }

  it('passes the WCAG 2.2 AA rules on every page, light and dark', async () => {
    const look = lookIn(['desktop', 'phone'], async () => {
      const found: string[] = [];
      for (const theme of ['light', 'dark'] as const) {
        await check.setTheme(theme);
        const faults = [...(await check.findBrokenRules()), ...(await check.findFaintParts())];
        found.push(...faults.map((fault) => `${theme}: ${fault}`));
      }
      return found;
    });

    expect(await visit(browser, look)).toEqual({});
  });

  it('has targets of 44 pixels', async () => {
    expect(await visit(browser, () => check.findSmallTargets())).toEqual({});
  });

  it('reaches everything by keyboard in reading order', async () => {
    const look = lookIn(['phone', 'desktop'], () => check.findKeyboardFaults());

    expect(await visit(browser, look)).toEqual({});
  });

  it('scrolls sideways neither at 320 pixels nor at 200% zoom, and cuts off no text that is set apart', async () => {
    const lookWide = lookIn(['narrow', 'zoomed'], () => check.findWideParts());
    const lookCutOff = lookIn(['phone', 'zoomed'], () => check.findCutOffText());
    const look: AccessLook = async () => [...(await lookWide()), ...(await lookCutOff())];

    expect(await visit(browser, look)).toEqual({});
  });

  it('shows what is chosen in forced colours, and moves nothing for who wants less motion', async () => {
    const look: AccessLook = async () => {
      await check.setMedia(lessMotion);
      const moving = await browser.evaluate<string[]>(listMotion);
      await check.setMedia(lessMotion, { name: 'forced-colors', value: 'active' });
      return [...moving, ...(await check.findLostStates())];
    };

    expect(await visit(browser, look)).toEqual({});
  });
});
