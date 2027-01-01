import type { PageState } from '@stainlex/status';

import { formatLength } from '../browser/format-length.js';
import { importAgainPath, importPath } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { describePeopleGap } from '../constants/instatus-people-rules.constant.js';
import { statuspageApi } from '../constants/statuspage-api.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { ImportStep } from '../enums/import-step.enum.js';
import type { IImportPart, ImportPartState, IImportProgress } from '../interfaces/i-import-run.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderMessage } from './admin-message.function.js';
import { renderSourceName } from './import-source-name.function.js';
import { listReadParts, listWrittenParts } from './import-parts.function.js';
import { renderPanel } from './incident-facts.function.js';
import { renderMark } from './incident-preview.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { reading, writing } = importScreenWords;

/** Shorter than this nobody needs to know how long it takes. */
const worthSayingMs = 60_000;

const marks: Readonly<Record<ImportPartState, PageState>> = {
  done: 'ok',
  now: 'maintenance',
  later: 'unknown',
};

/** @returns the parts as rows, each with its state. */
function renderParts(
  parts: readonly IImportPart[],
  states: Readonly<Record<ImportPartState, string>>,
): SafeHtml {
  const rows = parts.map(({ name, state, text }) => {
    const detail = text === '' ? '' : safeHtml`<p>${text}</p>`;
    return safeHtml`<li><div><span class="row-title">${name}</span>${detail}</div>${renderMark(marks[state], states[state])}</li>
`;
  });
  return renderPanel(reading.progress, safeHtml`<ul class="rows">${rows}</ul>`);
}

/** @returns the parts, under the reason why the people of the account will not be read when there is one. */
function renderWithGap({ peopleGap }: IImportProgress, parts: SafeHtml): SafeHtml {
  if (peopleGap === null) return parts;
  const message = renderMessage({ tone: 'ask', ...describePeopleGap(peopleGap) });
  return safeHtml`<div>${message}${parts}</div>`;
}

/** @returns news that the script keeps up to date. */
function renderLive(title: string, text: string, content: SafeHtml): SafeHtml {
  return safeHtml`<div class="stack import-live" data-live>
<p><b>${title}</b> ${text}</p>
${content}
<noscript><p><a class="button button-secondary" href="${importPath}">${reading.lookAgain}</a></p></noscript></div>`;
}

/** Draws an import that is under way, and one that was stopped while it was written (F50, appendix §D, screen 11). */
export class ImportProgressContentService {
  /** @param forms - draws the form. */
  constructor(private readonly forms: AdminFormService) {}

  /**
   * Draws how far the reading is.
   *
   * @param progress - what is read; `null` while the page is still being found.
   * @param source - the service it is read from.
   * @returns the content.
   */
  renderReading(progress: IImportProgress | null, source: ImportSource): SafeHtml {
    const { close, closeText, finding, parts, states } = reading;
    if (progress === null) {
      const others = Object.values(parts).map(
        (name) => ({ name, state: 'later', text: '' }) as const,
      );
      const all: readonly IImportPart[] = [{ name: finding, state: 'now', text: '' }, ...others];
      return renderLive(close, closeText, renderParts(all, states));
    }
    const leftMs = progress.waitingCount * statuspageApi.intervalMs;
    const timeLeft = leftMs < worthSayingMs ? '' : ` ${reading.timeLeft(formatLength(leftMs))}`;
    const parted = renderParts(listReadParts(progress, source), states);
    const content = safeHtml`${renderWithGap(progress, parted)}<p class="small muted">${importSourceWords[source].reading.slow}${timeLeft}</p>`;
    return renderLive(close, closeText, content);
  }

  /**
   * Draws how far the writing is.
   *
   * @param step - the step that is under way.
   * @returns the content.
   */
  renderWriting(step: ImportStep): SafeHtml {
    const { close, closeText, states } = writing;
    return renderLive(close, closeText, renderParts(listWrittenParts(step, false), states));
  }

  /**
   * Draws an import that was stopped while it was written, with the button that goes on.
   *
   * @param step - the step it was at.
   * @param member - who looks.
   * @param source - the service it is from.
   * @returns the content.
   */
  renderStopped(step: ImportStep, member: ISignedInMember, source: ImportSource): SafeHtml {
    const { goOn, goOnConsequence, states } = writing;
    const form = this.forms.renderForm({
      ...{ path: importPath, member, sections: [] },
      hiddenFields: new Map([['action', 'goOn']]),
      ...{ consequence: goOnConsequence, buttonLabel: goOn },
    });
    const afresh = safeHtml`<p class="small"><a class="panel-link" href="${importAgainPath}">${renderSourceName(source, importSourceWords[source].stopped.readAfresh)}</a></p>`;
    return safeHtml`<div class="columns"><div class="stack">${renderParts(listWrittenParts(step, true), states)}</div>
<div class="stack">${form}${afresh}</div></div>`;
  }
}
