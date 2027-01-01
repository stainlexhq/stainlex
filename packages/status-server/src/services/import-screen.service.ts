import { importAgainPath, importKeyField, importPath } from '../constants/import-rules.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import { ImportStage } from '../enums/import-stage.enum.js';
import { ImportStep } from '../enums/import-step.enum.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IImportStanding } from '../interfaces/i-import-run.js';
import type { IImportScreenBody, IImportScreenParts } from '../interfaces/i-import-screen.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { resolvePersonZone } from './person-zone.function.js';
import { isLackingIncidents } from './import-hold.function.js';
import { isSessionOpen } from './is-session-open.function.js';
import { isStatuspageKey } from './is-statuspage-key.function.js';
import { readPage } from './read-page.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readOptionalText, readText } from './sent-form.function.js';
import { renderSignInAgain } from './sign-in-again.function.js';
import { renderStatuspageName } from './statuspage-name.function.js';

/**
 * The screen of the import (F50, design appendix §D, screen 11): from the key of Statuspage to the report, on one address. What it shows
 * follows from how far the import is, so whoever comes back, or another owner, sees the same.
 */
export class ImportScreenService {
  /** @param parts - what the screen works with. */
  constructor(private readonly parts: IImportScreenParts) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const access = {
      path: importPath,
      role: MemberRole.owner,
      scope: RouteScope.session,
    } as const;
    return [
      {
        ...access,
        method: 'GET',
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...access,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: true,
        handle: (request, context) => this.act(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const isAgain = searchParams.has('again');
    return this.respond(member, await this.resolveBody(request, member, isAgain));
  }

  /** Does what the pressed button says. */
  private async act(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    switch (readText(form, 'action')) {
      case 'read':
        return this.read(form, member);
      case 'choose':
        return this.choose(form, member);
      case 'otherKey':
        this.parts.runs.dropKey();
        return toScreen();
      case 'apply':
        return this.apply(request, form, member);
      case 'goOn':
        return this.goOn();
      default:
        throw new RequestRefusedException(400);
    }
  }

  private read(form: FormData, member: ISignedInMember): Response | Promise<Response> {
    const apiKey = readText(form, importKeyField);
    if (!isStatuspageKey(apiKey)) {
      const error = apiKey === '' ? words.start.keyMissing : words.start.notAKey;
      return this.respond(member, this.toStart(member, error), 422);
    }
    const { clock, reader, runs } = this.parts;
    runs.startReading(apiKey, () => isSessionOpen(reader, member.formToken, clock.now().getTime()));
    return toScreen();
  }

  private async choose(form: FormData, member: ISignedInMember): Promise<Response> {
    const { runs, starts } = this.parts;
    if (await runs.choosePage(readText(form, 'page'))) return toScreen();
    const { pages } = runs.state;
    // Somebody else has chosen, or the key is dropped: the screen says how it is.
    if (pages === null) return toScreen();
    const content = starts.renderChoice(pages, member, words.choice.missing);
    return this.respond(member, toChoice(content), 422);
  }

  /** Begins to write, once the question has its answer. */
  private async apply(
    request: Request,
    form: FormData,
    member: ISignedInMember,
  ): Promise<Response> {
    const { importer, runs } = this.parts;
    const standing = await importer.standings.find();
    if (standing.stage !== ImportStage.read) return toScreen();
    if (readText(form, 'importId') !== standing.importId) {
      const preview = await this.toPreview(request, member, standing);
      const message = renderMessage({ tone: 'ask', ...words.apply.replaced });
      return this.respond(member, { ...preview, message }, 422);
    }
    const report = await importer.previews.createReport(standing.importId);
    const sent = readOptionalText(form, 'oldSubscribers');
    const choice = Object.values(OldSubscriberChoice).find((one) => one === sent) ?? null;
    if (report !== null && report.question !== null && choice === null) {
      const error = words.apply.questionOpen;
      return this.respond(member, await this.toPreview(request, member, standing, error), 422);
    }
    runs.startWriting(standing.importId, choice);
    return toScreen();
  }

  private async goOn(): Promise<Response> {
    const { importer, runs } = this.parts;
    const { importId, stage } = await importer.standings.find();
    if (stage === ImportStage.writing) runs.startWriting(importId, null);
    return toScreen();
  }

  /** @returns what the screen shows now. */
  private async resolveBody(
    request: Request,
    member: ISignedInMember,
    isAgain: boolean,
  ): Promise<IImportScreenBody> {
    const { importer, runs, starts } = this.parts;
    const { isBusy, pages } = runs.state;
    if (pages !== null) {
      return this.guard(member, toChoice(starts.renderChoice(pages, member)));
    }
    const standing = await importer.standings.find();
    // The lease alone can also be that of a list from a file.
    const isElsewhere =
      standing.isAtWork && [ImportStage.reading, ImportStage.writing].includes(standing.stage);
    if (isBusy || isElsewhere) return this.toProgress(standing);
    if (new URL(request.url).searchParams.has('last') && standing.result !== null) {
      return this.guard(member, await this.toResult(member, standing));
    }
    const body = await this.resolveRest(request, member, standing, isAgain);
    return this.guard(member, this.addFailure(body, standing));
  }

  /** @returns the screen with why the last work here failed, when it did. */
  private addFailure(body: IImportScreenBody, standing: IImportStanding): IImportScreenBody {
    const { failure: text } = this.parts.runs.state;
    const title = this.describeSetback(standing);
    return text === null ? body : { ...body, message: renderMessage({ tone: 'bad', title, text }) };
  }

  /** @returns what did not get to its end. */
  private describeSetback({ stage }: IImportStanding): string {
    if (stage === ImportStage.writing) return words.writing.stopped;
    return stage === ImportStage.read ? words.notDone : words.start.failed;
  }

  /** @returns the screen while nothing is under way. */
  private async resolveRest(
    request: Request,
    member: ISignedInMember,
    standing: IImportStanding,
    isAgain: boolean,
  ): Promise<IImportScreenBody> {
    const { note, stage } = standing;
    if (isAgain) return this.toStart(member);
    if (stage === ImportStage.writing) return this.toStopped(member, note?.step ?? ImportStep.page);
    if (stage === ImportStage.read) return this.toPreview(request, member, standing);
    if (stage === ImportStage.done) return this.toDone(member, standing);
    return stage === ImportStage.reading ? this.toStartAfterStop(member) : this.toStart(member);
  }

  /** @returns the form for the key after a stop that took the key along. */
  private toStartAfterStop(member: ISignedInMember): IImportScreenBody {
    const { stopped: title, stoppedText: text } = words.start;
    return { ...this.toStart(member), message: renderMessage({ tone: 'ask', title, text }) };
  }

  /** @returns the report; or the form for the key, when one more import has failed since. */
  private async toDone(
    member: ISignedInMember,
    standing: IImportStanding,
  ): Promise<IImportScreenBody> {
    const hasFailedSince = this.parts.runs.state.failure !== null;
    return hasFailedSince ? this.toStartBesideReport(member) : this.toResult(member, standing);
  }

  /** @returns the form for the key after one more import has failed, with the way to the report of the last one. */
  private toStartBesideReport(member: ISignedInMember): IImportScreenBody {
    const link = safeHtml`<a href="${`${importPath}?last=yes`}">${words.start.lastReport}</a>`;
    return { ...this.toStart(member), note: safeHtml`${words.start.note} ${link}` };
  }

  private toStart(member: ISignedInMember, error?: string): IImportScreenBody {
    const { note, title } = words.start;
    const content = this.parts.starts.renderStart(member, error);
    return { title, heading: renderStatuspageName(title), note, content };
  }

  /** @returns how far the work is that goes on now, here or in another process. */
  private async toProgress({ importId, note, stage }: IImportStanding): Promise<IImportScreenBody> {
    const { importer, progresses, runs } = this.parts;
    if (stage === ImportStage.writing || (stage === ImportStage.read && !runs.state.isReading)) {
      const content = progresses.renderWriting(note?.step ?? ImportStep.page);
      return { title: words.writing.title, content };
    }
    const progress =
      stage === ImportStage.reading ? await importer.standings.readProgress(importId) : null;
    const { title } = words.reading;
    const content = progresses.renderReading(progress);
    return { title, heading: renderStatuspageName(title), content };
  }

  private async toPreview(
    request: Request,
    member: ISignedInMember,
    { atMs, importId }: IImportStanding,
    error?: string,
  ): Promise<IImportScreenBody> {
    const { clock, importer, previews, reader } = this.parts;
    const [report, choice, [page]] = await Promise.all([
      importer.previews.createReport(importId),
      importer.choices.find(importId),
      reader.readAll<IPageZoneRow>({ sql: 'SELECT timeZone FROM page LIMIT 1', values: [] }),
    ]);
    // It was deleted since.
    if (report === null) return this.toStart(member);
    const { zoneId } = resolvePersonZone(request, page?.timeZone ?? 'UTC');
    const time = words.readAt(formatClockBeside(atMs, clock.now().getTime(), zoneId));
    const title = words.title(report.pageName);
    return {
      title,
      heading: renderStatuspageName(title),
      note: safeHtml`${words.note} ${time} <a href="${importAgainPath}">${words.readAgain}</a>`,
      content: previews.renderContent(report, member, choice, error),
    };
  }

  private async toStopped(member: ISignedInMember, step: ImportStep): Promise<IImportScreenBody> {
    const { clock, progresses, reader } = this.parts;
    const { lacking, stopped, stoppedText: text, stoppedTitle: title } = words.writing;
    const isLacking = await isLackingIncidents(reader, clock.now().getTime());
    return {
      title,
      ...(isLacking ? { note: renderStatuspageName(lacking) } : {}),
      message: renderMessage({ tone: 'ask', title: stopped, text }),
      content: progresses.renderStopped(step, member),
    };
  }

  private async toResult(
    member: ISignedInMember,
    { result }: IImportStanding,
  ): Promise<IImportScreenBody> {
    const { reader, results } = this.parts;
    if (result === null) return this.toStart(member);
    const listed = await reader.readAll<ILinkedAddressRow>({
      sql: 'SELECT url FROM linkedPage',
      values: [],
    });
    const listedHosts = new Set(listed.map(({ url }) => new URL(url).hostname));
    const others = result.otherPages.filter(
      ({ url }) => url !== null && !listedHosts.has(new URL(url).hostname),
    );
    const { imported: title, importedText: text } = words.done;
    return {
      title: words.done.title(result.pageName),
      message: renderMessage({ tone: 'done', title, text }),
      content: results.renderContent(result, member, others),
    };
  }

  /** @returns the screen; for somebody who signed in long ago without its forms, which would be refused. */
  private guard(member: ISignedInMember, body: IImportScreenBody): IImportScreenBody {
    return member.hasRecentSignIn || !body.content.toString().includes('method="post"')
      ? body
      : { ...body, content: renderSignInAgain(importPath) };
  }

  /** Answers with the screen: with the menu once there is a page, and before that without. */
  private async respond(
    member: ISignedInMember,
    { content, heading, message = '', note, title }: IImportScreenBody,
    status = 200,
  ): Promise<Response> {
    const { pages, reader, shell } = this.parts;
    const drawn = heading === undefined ? {} : { heading };
    const lead = note === undefined ? '' : safeHtml`<p class="muted">${note}</p>`;
    if ((await readPage(reader)) === null) {
      const markup = await shell.renderDoor(title, safeHtml`${lead}${message}${content}`, {
        ...{ ...drawn, hasScript: true, isWide: true },
      });
      return new Response(markup.toString(), {
        status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    const screen = {
      title,
      ...drawn,
      menuPath: importPath,
      member,
      message,
      actions: null,
      content,
    };
    return pages.toResponse(
      await pages.requirePage(),
      lead === '' ? screen : { ...screen, note: safeHtml`${lead}` },
      status,
    );
  }
}

/** The zone of the page here. */
interface IPageZoneRow {
  timeZone: string;
}

/** A line of the status hub. */
interface ILinkedAddressRow {
  url: string;
}

/** @returns the question which page of the account it is. */
function toChoice(content: SafeHtml): IImportScreenBody {
  const { note, title } = words.choice;
  return { title, note: renderStatuspageName(note), content };
}

/** @returns the way back to the screen, so that loading it again sends nothing. */
function toScreen(): Response {
  return new Response(null, { status: 303, headers: { Location: importPath } });
}
