import type { HeadlessBrowser } from './headless-browser.ts';
import type { StatusPageStage } from './status-page-stage.ts';

/** How far the clocks go at once: as often as the script looks at them. */
const stepMs = 2000;

/** How long a step waits, in real time, for a request it has caused. After that the request counts as one that never ends. */
const requestLimitMs = 5000;

/** What a sleeping device does to its steady clock, which some browsers stop. */
export interface ISleep {
  /** Whether the steady clock goes on. */
  readonly isSteadyClockRunning: boolean;
}

/**
 * Runs in the page before anything else: clocks and timers that stand still until the test moves them, a fixed `chance`,
 * and a list of what the content policy refused. `settle` waits until the requests that a step has caused have ended, and
 * those that follow from their answers, while the clocks stand still. An answer's body is there at once, so that no request
 * that follows from it starts after `settle` has looked.
 */
const clockScript = (deviceTime: number, chance: number): string => `(() => {
  const realSetTimeout = setTimeout.bind(window);
  const realFetch = fetch.bind(window);
  let steady = 0;
  let wall = ${String(deviceTime)};
  const requests = new Set();
  let nextId = 1;
  const timers = new Map();
  const addTimer = (callback, delay, every) => {
    timers.set(nextId, { callback, due: steady + delay, every });
    return nextId++;
  };
  Date.now = () => wall;
  performance.now = () => steady;
  Math.random = () => ${String(chance)};
  window.setInterval = (callback, delay) => addTimer(callback, delay, delay);
  window.setTimeout = (callback, delay = 0) => addTimer(callback, delay, null);
  window.clearInterval = window.clearTimeout = (id) => timers.delete(id);
  const addRequest = () => {
    let end;
    const ended = new Promise((resolve) => { end = resolve; }).then(() => requests.delete(ended));
    requests.add(ended);
    realSetTimeout(end, ${String(requestLimitMs)});
    return end;
  };
  window.fetch = async (...request) => {
    const end = addRequest();
    try {
      const response = await realFetch(...request);
      const body = await response.text();
      const answer = new Response(body, { status: response.status, headers: response.headers });
      return Object.assign(answer, { text: async () => body, json: async () => JSON.parse(body) });
    } finally {
      end();
    }
  };
  const settle = async () => {
    do {
      await Promise.all(requests);
      await new Promise((resolve) => realSetTimeout(resolve, 0));
    } while (requests.size > 0);
  };
  const runDue = () => {
    for (const [id, timer] of [...timers]) {
      if (timer.due > steady) continue;
      if (timer.every === null) timers.delete(id);
      else timer.due = steady + timer.every;
      timer.callback();
    }
  };
  const refused = [];
  addEventListener('securitypolicyviolation', (event) => refused.push(event.violatedDirective));
  window.test = {
    refused,
    settle,
    async advance(ms) { steady += ms; wall += ms; runDue(); await settle(); },
    sleep(ms, isSteadyClockRunning) { wall += ms; if (isSteadyClockRunning) steady += ms; },
    correctClock(ms) { wall += ms; },
    async setHidden(isHidden) {
      for (const [name, value] of [['hidden', isHidden], ['visibilityState', isHidden ? 'hidden' : 'visible']]) {
        Object.defineProperty(document, name, { configurable: true, value });
      }
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
    },
  };
})()`;

/** Somebody with the status page open, whose time passes together with the server's (F50, task 1737). */
export class StatusPageReader {
  private preparedScript: string | undefined;

  /**
   * @param browser - the reader's browser.
   * @param stage - the published page.
   */
  constructor(
    private readonly browser: HeadlessBrowser,
    private readonly stage: StatusPageStage,
  ) {}

  /**
   * Opens the page.
   *
   * @param clockError - how wrong the device's clock is, in milliseconds.
   * @param chance - what `Math.random` gives.
   */
  async open(clockError = 0, chance = 0.5): Promise<void> {
    await this.browser.send('Page.enable', {});
    await this.forgetClock();
    const { identifier } = await this.browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: clockScript(this.stage.now + clockError, chance),
    });
    this.preparedScript = identifier;
    await this.browser.goTo('about:blank');
    await this.browser.goTo(this.stage.address);
    await this.browser.evaluate('test.settle()');
  }

  /** Leaves the pages opened from now on with the browser's own clocks. */
  async forgetClock(): Promise<void> {
    if (this.preparedScript !== undefined) {
      await this.browser.send('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: this.preparedScript,
      });
      this.preparedScript = undefined;
    }
  }

  /**
   * Lets time pass, on the server and on the device.
   *
   * @param seconds - how much.
   * @param isReached - ends the wait early, once it is true in the page.
   * @returns the seconds that passed.
   */
  async wait(seconds: number, isReached = 'false'): Promise<number> {
    for (let passed = stepMs; passed <= seconds * 1000; passed += stepMs) {
      this.stage.now += stepMs;
      if (
        await this.evaluate<boolean>(`test.advance(${String(stepMs)}).then(() => ${isReached})`)
      ) {
        return passed / 1000;
      }
    }
    return seconds;
  }

  /**
   * Lets the device sleep, so that nothing runs on it.
   *
   * @param seconds - how long.
   * @param sleep - what its clocks do.
   */
  async sleep(seconds: number, { isSteadyClockRunning }: ISleep): Promise<void> {
    this.stage.now += seconds * 1000;
    await this.evaluate(`test.sleep(${String(seconds * 1000)}, ${String(isSteadyClockRunning)})`);
  }

  /** Evaluates an expression in the page. */
  async evaluate<T>(expression: string): Promise<T> {
    return this.browser.evaluate<T>(expression);
  }

  /** @returns the headline. */
  async readHeadline(): Promise<string> {
    return this.evaluate<string>("document.querySelector('h1').textContent");
  }

  /** @returns the text of the notice the reader sees, or an empty text. */
  async readNotice(): Promise<string> {
    return this.evaluate<string>(
      "[...document.querySelectorAll('.status-notice')].filter((notice) => notice.offsetHeight > 0)" +
        ".map((notice) => notice.textContent.trim()).join(' | ')",
    );
  }
}
