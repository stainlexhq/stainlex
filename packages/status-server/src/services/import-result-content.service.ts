import { importAgainPath } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { testEmailPath } from '../constants/test-email-path.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { IAccountPage, IImportResult } from '../interfaces/i-import-run.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { renderImportChanges, renderImportProblems } from './import-lines.function.js';
import { renderSourceName } from './import-source-name.function.js';
import { readImportSource } from './import-source.function.js';
import { renderPanel } from './incident-facts.function.js';
import { linkedPageListPath } from './linked-page-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { done: words } = importScreenWords;

/** @returns one thing to do next, with the way to it where there is one here. */
function renderStep(title: SafeHtml | string, text: string, path: string | null): SafeHtml {
  return path === null
    ? safeHtml`<li><div><span class="row-title">${title}</span><p>${text}</p></div></li>
`
    : safeHtml`<li><div><a class="row-title" href="${path}">${title}</a><p>${text}</p></div>${renderIcon('chevron')}</li>
`;
}

/** Draws what an import did, and what to do next (F50, appendix §D, screen 11; hub design H7). */
export class ImportResultContentService {
  /**
   * @param forms - draws the form.
   * @param publicUrl - where readers go; `null` when `status.yml` does not say.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly publicUrl: string | null,
  ) {}

  /**
   * Draws everything under the heading.
   *
   * @param result - what the import did.
   * @param member - who looks: an owner.
   * @param otherPages - the other pages of the account that are not on the list of the status hub yet.
   * @returns the content.
   */
  renderContent(
    result: IImportResult,
    member: ISignedInMember,
    otherPages: readonly IAccountPage[],
  ): SafeHtml {
    return safeHtml`<div class="columns"><div class="stack">${renderImportProblems(result.problems)}
${renderImportChanges(result)}</div>
<div class="stack">${this.renderNext(readImportSource(result))}
${this.renderOthers(otherPages, member)}</div></div>`;
  }

  private renderNext(source: ImportSource): SafeHtml {
    const { nextSteps: steps } = words;
    const { again, key, team } = importSourceWords[source].done;
    const rows = [
      renderStep(steps.look, steps.lookText, this.publicUrl),
      renderStep(steps.email, steps.emailText, testEmailPath),
      renderStep(steps.team, team, '/people'),
      renderStep(renderSourceName(source, again), steps.againText, importAgainPath),
      renderStep(key, steps.keyText, null),
    ];
    return renderPanel(words.next, safeHtml`<ul class="rows">${rows}</ul>`);
  }

  /** @returns the other pages, with the button that has the box of the status hub look them up: as many as it takes at a time. */
  private renderOthers(pages: readonly IAccountPage[], member: ISignedInMember): SafeHtml | string {
    if (pages.length === 0) return '';
    const offered = pages.slice(0, linkedPageReading.lookedUpAtMost);
    const moreCount = pages.length - offered.length;
    const more = moreCount === 0 ? '' : safeHtml`<p>${words.othersMore(moreCount)}</p>`;
    const names = offered.map(
      ({ name, url }) =>
        safeHtml`<li>${name}, <span class="muted">${new URL(url ?? '').hostname}</span></li>`,
    );
    return this.forms.renderForm({
      ...{ path: linkedPageListPath, member, title: words.others, isSecondary: true },
      hiddenFields: new Map([
        ['action', 'lookUp'],
        ['addresses', offered.map(({ url }) => url).join('\n')],
      ]),
      sections: [safeHtml`<div class="small"><ul class="import-notes">${names}</ul>${more}</div>`],
      ...{ consequence: words.othersWill, buttonLabel: words.othersButton },
    });
  }
}
