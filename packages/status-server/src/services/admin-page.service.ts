import { type IStatusReader, readPageFields } from '@stainlex/status';

import { behindWords } from '../constants/behind-words.constant.js';
import { notSetUpWords } from '../constants/refusal-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAdminPage } from '../interfaces/i-admin-page.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import type { IPageSettingsRow } from '../interfaces/i-page-settings-row.js';
import { renderMessage } from './admin-message.function.js';
import type { AdminShellService } from './admin-shell.service.js';
import { safeHtml } from './safe-html.function.js';

/** Since when the public page is known to hold more than the database. */
interface IBehindRow {
  behindSince: number | null;
}

/** It must not take the focus from what the last action says. */
const behindMessage = { tone: 'bad', isQuiet: true, ...behindWords } as const;

/** What every screen of the admin begins and ends with (F50, design appendix §D): the status page, and the answer. */
export class AdminPageService {
  /**
   * @param reader - reads the page.
   * @param shell - frames the screens.
   * @param publicUrl - where readers go; `null` when `status.yml` does not say.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly shell: AdminShellService,
    private readonly publicUrl: string | null,
  ) {}

  /**
   * Reads the status page. Read it before what the screen shows, so that its revision is never newer than that.
   *
   * @returns the page.
   * @throws {RequestRefusedException} 404 before the set-up has made one.
   */
  async requirePage(): Promise<IAdminPage> {
    const [page] = await this.reader.readAll<
      IPageSettingsRow & Pick<IAdminPage, 'id' | 'revision'> & IBehindRow
    >({
      sql: `SELECT id, name, timeZone, revision, settingsJson, behindSince FROM page
  LEFT JOIN publication ON publication.pageId = page.id LIMIT 1`,
      values: [],
    });
    if (page === undefined) {
      throw new RequestRefusedException(404, new Map(), notSetUpWords);
    }
    const { behindSince, id, revision, timeZone } = page;
    const isBehind = behindSince !== null;
    return { id, revision, timeZone, isBehind, brand: readPageFields(page) };
  }

  /**
   * Answers with a screen.
   *
   * @param page - the status page.
   * @param screen - the screen, without what is the same on every one.
   * @param status - the HTTP status: 409 when a change is not saved because something else came first, 422 for a form with
   *   a value that does not fit.
   * @returns the answer.
   */
  toResponse(
    page: IAdminPage,
    screen: Omit<IAdminScreen, 'brand' | 'publicUrl'>,
    status = 200,
  ): Response {
    const { publicUrl } = this;
    const warning = page.isBehind ? renderMessage(behindMessage) : '';
    const message = safeHtml`${warning}${screen.message ?? ''}`;
    const markup = this.shell.renderScreen({ ...screen, message, brand: page.brand, publicUrl });
    return new Response(markup.toString(), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  /**
   * Answers a form that did its work: the browser goes on with a GET, so that loading the screen again sends nothing.
   *
   * @param path - the screen to go on with.
   * @param values - what the screen is told, by name.
   * @returns the answer.
   */
  toRedirect(path: string, values: Readonly<Record<string, string>>): Response {
    const query = new URLSearchParams(values).toString();
    return new Response(null, { status: 303, headers: { Location: `${path}?${query}` } });
  }
}
