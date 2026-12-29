import type { ITestServer } from './admin-access.spec-support.js';

/** The page of the test's status page, for the specs whose screens need one. */
export const testPage = {
  sql: `INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey)
    VALUES ('page', 'Acme', 'Europe/London', '{}', 'k')`,
  values: [],
};

/** A person at a browser who is signed in: opens a screen of the admin, and sends the forms that are on it. */
export class ScreenBrowser {
  /** The screen that is open, as HTML. */
  html = '';

  /**
   * @param send - sends a request to the admin.
   * @param cookie - the session's cookie, `name=value`.
   */
  constructor(
    private readonly send: ITestServer['send'],
    readonly cookie: string,
  ) {}

  /**
   * Opens a screen.
   *
   * @param path - its address.
   * @returns the answer's HTML.
   */
  async open(path: string): Promise<string> {
    const answer = await this.send({ path, cookie: this.cookie });
    this.html = await answer.text();
    return this.html;
  }

  /**
   * Sends a form of the open screen, with the hidden fields that every form has.
   *
   * @param path - where it posts to.
   * @param fields - what the person filled in, and what the button sends.
   * @returns the answer.
   */
  submit(path: string, fields: Record<string, string>): Promise<Response> {
    const names = ['formToken', 'changeId', 'seenRevision'];
    const hidden = Object.fromEntries(names.map((name) => [name, this.readHiddenField(name)]));
    return this.send({
      method: 'POST',
      path,
      cookie: this.cookie,
      form: { ...hidden, ...fields },
    });
  }

  private readHiddenField(name: string): string {
    return new RegExp(`name="${name}" value="([^"]*)"`).exec(this.html)?.[1] ?? '';
  }
}
