import { apiRules } from '../constants/api-rules.constant.js';
import { apiScreenWords as words } from '../constants/api-screen-words.constant.js';
import { requestLimits } from '../constants/request-limits.constant.js';
import { requestRates } from '../constants/request-rates.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import type { IApiReferenceCall } from '../interfaces/i-api-reference-call.js';
import type { IOpenApiDocument } from '../interfaces/i-open-api-document.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderApiCommand } from './api-code.function.js';
import { buildApiCommand, keyPlaceholder, listReferenceCalls } from './api-reference.function.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Draws how to begin with the API, what holds for every call, and the calls by their names (F50, D264). */
export class ApiOverviewContentService {
  private readonly calls: readonly IApiReferenceCall[];

  /** What each call is found by, in small letters: all that the document says of it and of what it takes. */
  private readonly searchTexts: ReadonlyMap<string, string>;

  /**
   * @param document - the document of the API.
   * @param address - where the API answers, without a slash at the end.
   */
  constructor(
    private readonly document: IOpenApiDocument,
    private readonly address: string,
  ) {
    this.calls = listReferenceCalls(document);
    this.searchTexts = new Map(
      this.calls.map(({ method, path, operation }) => {
        const { responses: _, ...said } = operation;
        return [operation.operationId, JSON.stringify([method, path, said]).toLowerCase()];
      }),
    );
  }

  /**
   * Draws the overview.
   *
   * @param member - who looks: only an owner can make a key.
   * @param pageId - the id of the page.
   * @param wanted - what the person looks for; empty for every call.
   * @returns the content of the screen.
   */
  render(member: ISignedInMember, pageId: string, wanted: string): SafeHtml {
    const { file } = words;
    return safeHtml`<div class="columns"><div class="stack">
${wanted === '' ? this.renderStart(member, pageId) : ''}
${this.renderSearch(wanted)}
${this.renderCalls(wanted)}</div>
<div class="stack">${this.renderRules()}
${renderPanel(file.title, safeHtml`<p class="panel-body small">${file.text}</p>`)}</div></div>`;
  }

  private renderStart({ role }: ISignedInMember, pageId: string): SafeHtml {
    const { start } = words;
    const key =
      role === MemberRole.owner
        ? safeHtml`<a href="/people?add=key#keyName">${start.makeKey}</a> ${start.makeKeyMore}`
        : safeHtml`${start.askForKey}`;
    const commands = this.calls
      .slice(0, 1)
      .map((call) =>
        renderApiCommand(buildApiCommand(call, this.address, pageId), start.firstCall),
      );
    const tries = this.calls
      .slice(0, 1)
      .map(
        (call) => safeHtml`<a class="panel-link" href="${toCallAddress(call)}">${start.tryIt}</a>`,
      );
    return renderPanel(
      start.title,
      safeHtml`<dl class="details api-facts"><div><dt>${start.address}</dt><dd class="api-code">${this.address}</dd></div>
<div><dt>${start.pageId}</dt><dd class="api-code">${pageId}</dd></div>
<div><dt>${start.key}</dt><dd>${key}</dd></div></dl>
<div class="panel-footer api-body"><h3>${start.firstCall}</h3>${commands}<p>${start.placeholders(keyPlaceholder)}</p><p>${tries}</p></div>`,
    );
  }

  /** @returns the search: a form that only asks, so it needs no script. */
  private renderSearch(wanted: string): SafeHtml {
    const { label, button } = words.search;
    return safeHtml`<form class="log-filter" method="get" action="/api" role="search"><div><label class="label" for="q">${label}</label><input class="input" type="search" id="q" name="q" value="${wanted}" maxlength="100"></div><button class="button button-secondary">${button}</button></form>`;
  }

  private renderCalls(wanted: string): SafeHtml {
    const terms = wanted.toLowerCase().split(/\s+/);
    const found = this.calls.filter(({ operation: { operationId } }) =>
      terms.every((term) => this.searchTexts.get(operationId)?.includes(term) === true),
    );
    const panels = this.document.tags.flatMap(({ name }) => {
      const calls = found.filter(({ operation }) => operation.tags.includes(name));
      return calls.length === 0
        ? []
        : [renderPanel(name, safeHtml`<ul class="rows api-calls">${calls.map(renderCall)}</ul>`)];
    });
    const none =
      panels.length === 0
        ? safeHtml`<section class="panel"><p class="panel-body small muted">${words.search.none(wanted)}</p></section>`
        : '';
    const all =
      wanted === ''
        ? ''
        : safeHtml`<p class="small"><a class="panel-link" href="/api">${words.search.all}</a></p>`;
    return safeHtml`${panels}${none}${all}`;
  }

  private renderRules(): SafeHtml {
    const { rules } = words;
    const { maxRequests } = requestRates[RouteLimit.api];
    const facts = [
      [rules.limit, rules.limitText(maxRequests)],
      [rules.scopes, rules.scopesText],
      [rules.bodies, rules.bodiesText],
      [rules.size, rules.sizeText(requestLimits.maxBodyBytes / 1024, apiRules.maxListEntries)],
      [rules.repeats, rules.repeatsText],
      [rules.errors, rules.errorsText],
    ] as const;
    return renderPanel(
      rules.title,
      safeHtml`<dl class="details api-facts">${facts.map(
        ([name, text]) => safeHtml`<div><dt>${name}</dt><dd>${text}</dd></div>`,
      )}</dl>`,
    );
  }
}

/** @returns the address of a call's own part of the reference. */
function toCallAddress({ operation }: IApiReferenceCall): string {
  return `/api?${new URLSearchParams({ call: operation.operationId }).toString()}`;
}

function renderCall(call: IApiReferenceCall): SafeHtml {
  const { method, path, operation } = call;
  return safeHtml`<li><span class="api-method">${method}</span><div><a class="row-title" href="${toCallAddress(call)}">${operation.summary}</a><p class="api-code">${path.replace('/v1/pages/{page_id}', '')}</p></div></li>
`;
}
