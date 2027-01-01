import { importPath, importSourceField } from '../constants/import-rules.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { ImportStage } from '../enums/import-stage.enum.js';
import type { IAccountPage, IImportStanding } from '../interfaces/i-import-run.js';
import type { IImportScreenBody } from '../interfaces/i-import-screen.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import { renderSourceName } from './import-source-name.function.js';
import { findNamedSource, readImportSource } from './import-source.function.js';
import type { ImportStartContentService } from './import-start-content.service.js';
import { safeHtml } from './safe-html.function.js';

/** Says what the screen of the import shows before anything is read: which service, its key, and which page (F50, tasks 1808 and 1910). */
export class ImportStartScreenService {
  /** @param contents - draws the forms. */
  constructor(private readonly contents: ImportStartContentService) {}

  /**
   * Finds the service whose key is asked for.
   *
   * @param request - its address may name one, or say that somebody wants to choose anew.
   * @param standing - how far the newest import is.
   * @param lastRead - the service that was read last in this process; `null` for none.
   * @returns the one that the address names, that was read last, or that has the page; `null` to ask which it is.
   */
  findSource(
    request: Request,
    { source, stage }: IImportStanding,
    lastRead: ImportSource | null,
  ): ImportSource | null {
    const { searchParams } = new URL(request.url);
    if (searchParams.has(importSourceField)) {
      return findNamedSource(searchParams.get(importSourceField)) ?? null;
    }
    const known = stage === ImportStage.none ? null : source;
    return searchParams.has('again') ? (known ?? lastRead) : (lastRead ?? known);
  }

  /**
   * Says whether an address shows the form of another service than the one that was read last: what went wrong there is not told here.
   *
   * @param request - what was asked for.
   * @param standing - how far the newest import is.
   * @param lastRead - as in {@link findSource}.
   * @returns whether it does.
   */
  isFormOfOther(
    request: Request,
    standing: IImportStanding,
    lastRead: ImportSource | null,
  ): boolean {
    const { searchParams } = new URL(request.url);
    const isForm = searchParams.has('again') || searchParams.has(importSourceField);
    return isForm && lastRead !== null && this.findSource(request, standing, lastRead) !== lastRead;
  }

  /**
   * Shows the form for the key.
   *
   * @param member - who looks: an owner.
   * @param source - the service; `null` for the question which it is.
   * @param error - what is wrong with the key that was sent.
   * @returns the screen.
   */
  toStart(member: ISignedInMember, source: ImportSource | null, error?: string): IImportScreenBody {
    if (source === null) {
      const { note, title } = words.service;
      return { title, note, content: this.contents.renderServices() };
    }
    const { note, title } = importSourceWords[source].start;
    const content = this.contents.renderStart(source, member, error);
    return { title, heading: renderSourceName(source, title), note, content };
  }

  /** @returns the form for the key after a stop that took the key along; the parameters are those of {@link toStart}. */
  toStartAfterStop(member: ISignedInMember, source: ImportSource): IImportScreenBody {
    const { stopped: title, stoppedText: text } = words.start;
    const message = renderMessage({ tone: 'ask', title, text });
    return { ...this.toStart(member, source), message };
  }

  /** @returns the form for the key after one more import has failed, with the way to the report of the last one. */
  toStartBesideReport(member: ISignedInMember, source: ImportSource | null): IImportScreenBody {
    const start = this.toStart(member, source);
    const link = safeHtml`<a href="${`${importPath}?last=yes`}">${words.start.lastReport}</a>`;
    return { ...start, note: safeHtml`${start.note ?? ''} ${link}` };
  }

  /**
   * Shows the pages of the account, to choose one.
   *
   * @param pages - the pages.
   * @param member - who looks.
   * @param noted - the service that has them; `null` when none is noted.
   * @param error - what is wrong with what was sent.
   * @returns the screen.
   */
  toChoice(
    pages: readonly IAccountPage[],
    member: ISignedInMember,
    noted: ImportSource | null,
    error?: string,
  ): IImportScreenBody {
    const source = readImportSource({ source: noted ?? undefined });
    const note = renderSourceName(source, importSourceWords[source].severalPages);
    const content = this.contents.renderChoice(pages, member, error);
    return { title: words.choice.title, note, content };
  }
}
