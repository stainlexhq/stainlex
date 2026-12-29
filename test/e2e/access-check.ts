import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  listCutOffText,
  listFaintParts,
  listLostStates,
  listSmallTargets,
  listTabStops,
  listWideParts,
  readFocusStop,
} from './access-measures.ts';
import type { HeadlessBrowser, IMediaFeature } from './headless-browser.ts';

/** The rules of axe-core that make WCAG 2.2 AA, and those of its good practice that the design asks for itself. */
const rules = {
  runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
  resultTypes: ['violations'],
};

/** The checker's own script, which runs in the page (axe-core, MPL-2.0; stack decision S29). */
const checkerPath = fileURLToPath(import.meta.resolve('axe-core/axe.min.js'));

/** How many presses of the Tab key a page may take. */
const pressLimit = 400;

/** How a window looks to a page. */
export interface IWindow {
  /** Its width in CSS pixels. */
  readonly width: number;
  /** Its height in CSS pixels. */
  readonly height: number;
  /** Whether it is touched with a finger. */
  readonly isPhone: boolean;
}

/** The windows the pages are looked at in. */
export const windows = {
  phone: { width: 390, height: 844, isPhone: true },
  desktop: { width: 1440, height: 900, isPhone: false },
  /** What WCAG 1.4.10 asks for: 1280 pixels at 400%. */
  narrow: { width: 320, height: 640, isPhone: true },
  /** A laptop of 1280 by 800 pixels at 200% zoom. */
  zoomed: { width: 640, height: 400, isPhone: false },
} satisfies Record<string, IWindow>;

/** An element where the Tab key should stop. */
interface ITabStop {
  /** Its place among all elements of the page. */
  readonly place: number;
  /** Its tag and its words. */
  readonly name: string;
}

/** An element that the Tab key reached. */
interface IFocusStop extends ITabStop {
  /** Its left, top, right and bottom edge on the page. */
  readonly box: readonly [number, number, number, number];
  /** Whether it stands over the page, such as the open menu of a phone. */
  readonly isInLayer: boolean;
  /** What is wrong with it: not seen, or no ring around it. */
  readonly faults: readonly string[];
}

/** Looks at the open page as somebody does who cannot see it well, or uses no mouse (F50, task 1776). */
export class AccessCheck {
  private readonly checker = readFileSync(checkerPath, 'utf8');

  /** @param browser - the browser with the page. */
  constructor(private readonly browser: HeadlessBrowser) {}

  /** Gives the page another window. */
  async setWindow({ width, height, isPhone }: IWindow): Promise<void> {
    await this.browser.send('Emulation.setDeviceMetricsOverride', {
      ...{ width, height, deviceScaleFactor: 1, mobile: isPhone },
    });
    await this.browser.send('Emulation.setTouchEmulationEnabled', { enabled: isPhone });
  }

  /** Sets what the reader's device wants, such as less motion; what is left out is as usual. */
  async setMedia(...features: readonly IMediaFeature[]): Promise<void> {
    const usual = ['prefers-reduced-motion', 'forced-colors'].map((name) => ({ name, value: '' }));
    await this.browser.send('Emulation.setEmulatedMedia', { features: [...usual, ...features] });
  }

  /** Shows the open page in another look, as its team would choose it. */
  async setTheme(theme: 'dark' | 'light'): Promise<void> {
    await this.browser.evaluate(`document.documentElement.dataset.theme = '${theme}'`);
  }

  /** @returns what breaks a rule of WCAG 2.2 AA in the open page, as `rule: element: why`. */
  async findBrokenRules(): Promise<string[]> {
    if (!(await this.browser.evaluate<boolean>("typeof axe !== 'undefined'"))) {
      await this.browser.evaluate(`${this.checker}; undefined`);
    }
    return this.browser.evaluate<string[]>(
      `axe.run(document, ${JSON.stringify(rules)}).then(({ violations }) => violations.flatMap(({ id, nodes }) =>
        nodes.map(({ target, failureSummary }) => id + ': ' + target.join(' ') + ': ' + failureSummary.replace(/\\s+/g, ' '))))`,
    );
  }

  /** @returns what can be pressed and is too small for a finger. */
  findSmallTargets(): Promise<string[]> {
    return this.browser.evaluate<string[]>(listSmallTargets);
  }

  /** @returns what makes the page scroll sideways; nothing when it does not. */
  findWideParts(): Promise<string[]> {
    return this.browser.evaluate<string[]>(listWideParts);
  }

  /** @returns the marks, edges and headline words that are too faint, which the checker does not judge. */
  findFaintParts(): Promise<string[]> {
    return this.browser.evaluate<string[]>(listFaintParts);
  }

  /** @returns what is cut off once a reader sets the text further apart. */
  findCutOffText(): Promise<string[]> {
    return this.browser.evaluate<string[]>(listCutOffText);
  }

  /** @returns the controls whose state only a colour told, which a forced colour takes away. */
  findLostStates(): Promise<string[]> {
    return this.browser.evaluate<string[]>(listLostStates);
  }

  /** Presses a key and lets it go. */
  async press(key: 'Tab' | 'Enter' | 'Escape' | 'Space', isShifted = false): Promise<void> {
    const codes = { Tab: 9, Enter: 13, Escape: 27, Space: 32 };
    const texts = { Tab: undefined, Enter: '\r', Escape: undefined, Space: ' ' };
    const stroke = {
      ...{ key: key === 'Space' ? ' ' : key, code: key, windowsVirtualKeyCode: codes[key] },
      modifiers: isShifted ? 8 : 0,
    };
    await this.browser.send('Input.dispatchKeyEvent', {
      ...{ type: 'keyDown', text: texts[key], ...stroke },
    });
    await this.browser.send('Input.dispatchKeyEvent', { type: 'keyUp', ...stroke });
  }

  /**
   * Goes through the open page with the Tab key alone.
   *
   * @returns what it never reaches, reaches in another order than a person reads, or reaches without anybody seeing it.
   */
  async findKeyboardFaults(): Promise<string[]> {
    // A place at the very top to begin from: a browser goes on from where the focus was last.
    await this.browser.evaluate(`(() => {
      const top = document.createElement('span');
      top.tabIndex = -1;
      document.body.prepend(top);
      top.focus();
    })()`);
    const wanted = await this.browser.evaluate<ITabStop[]>(listTabStops);
    const stops = await this.walk();
    const reached = new Set(stops.map(({ place }) => place));
    return [
      ...wanted
        .filter(({ place }) => !reached.has(place))
        .map(({ name }) => `${name}: not reached`),
      ...stops.flatMap(({ name, faults }) => faults.map((fault) => `${name}: ${fault}`)),
      ...stops.flatMap((stop, index) => {
        const before = stops[index - 1];
        return before === undefined || isReadAfter(stop, before)
          ? []
          : [`${stop.name}: comes after ${before.name}`];
      }),
    ];
  }

  /**
   * Presses the Tab key until it leaves the page.
   *
   * @returns every element it stopped at, in this order.
   * @throws {Error} when it never leaves the page: then it is caught somewhere.
   */
  private async walk(): Promise<IFocusStop[]> {
    const stops: IFocusStop[] = [];
    for (let count = 0; count < pressLimit; count += 1) {
      await this.press('Tab');
      const stop = await this.browser.evaluate<IFocusStop | null>(readFocusStop);
      if (stop === null || stop.place === stops[0]?.place) {
        return stops;
      }
      // What stands in a frame is walked through too, and seen from here as the frame.
      if (stop.place !== stops.at(-1)?.place) {
        stops.push(stop);
      }
    }
    throw new Error(`the Tab key is caught at ${stops.at(-1)?.name ?? 'nothing'}`);
  }
}

/** @returns whether an element comes after another in the page, and stands under it or beside it. */
function isReadAfter(
  { place, box: [left, , right, bottom] }: IFocusStop,
  { place: placeBefore, box: [leftBefore, topBefore, rightBefore], isInLayer }: IFocusStop,
): boolean {
  const isAbove = !isInLayer && bottom <= topBefore && left < rightBefore && right > leftBefore;
  return place > placeBefore && !isAbove;
}
