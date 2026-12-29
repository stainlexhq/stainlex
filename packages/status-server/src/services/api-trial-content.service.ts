import { apiScreenWords } from '../constants/api-screen-words.constant.js';
import type { IApiReferenceCall } from '../interfaces/i-api-reference-call.js';
import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { trial: words } = apiScreenWords;

/** @returns the parameters that a person fills in: all but the page. */
function listOwnParameters({ operation }: IApiReferenceCall): readonly IOpenApiParameter[] {
  return operation.parameters.filter(({ name }) => name !== 'page_id');
}

/**
 * Draws "Try it" (F50, D264). It is no form and its fields have no names, so nothing of it can be posted, and the browser
 * keeps nothing of it. The script offers the reading calls that are drawn here and no other.
 */
export class ApiTrialContentService {
  private readonly readingCalls: readonly IApiReferenceCall[];

  /** @param calls - every call of the document. */
  constructor(calls: readonly IApiReferenceCall[]) {
    this.readingCalls = calls.filter(({ method }) => method === 'GET');
  }

  /**
   * Draws the panel.
   *
   * @param call - the call that is chosen first.
   * @param pageId - the id of the page.
   * @returns the panel. The script shows the fields; without it a sentence says why there are none.
   */
  render(call: IApiReferenceCall, pageId: string): SafeHtml {
    const parameters = new Map(
      this.readingCalls.flatMap(listOwnParameters).map((parameter) => [parameter.name, parameter]),
    );
    const options = this.readingCalls.map((reading) => {
      const { operationId, summary } = reading.operation;
      const path = reading.path.replace('{page_id}', encodeURIComponent(pageId));
      const names = listOwnParameters(reading).map(({ name }) => name);
      return safeHtml`<option value="${operationId}" data-path="${path}" data-parameters="${names.join(' ')}"${reading === call ? ' selected' : ''}>${summary}</option>
`;
    });
    return renderPanel(
      words.title,
      safeHtml`<div class="panel-body api-body" data-api-trial>
<p>${words.text}</p>
<p class="muted" data-trial-off>${words.noScript}</p>
<div class="api-trial-fields" data-trial-on hidden>
<div class="api-wide"><label class="label" for="trial-key">${words.key}</label><input class="input key-input" type="text" id="trial-key" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-1p-ignore data-bwignore data-lpignore="true" aria-describedby="trial-key-hint"><p class="hint" id="trial-key-hint">${words.keyHint}</p></div>
<div class="api-wide"><label class="label" for="trial-call">${words.call}</label><select class="input" id="trial-call" autocomplete="off">${options}</select></div>
${[...parameters.values()].map(renderParameter)}
<div class="api-wide"><button class="button" type="button" data-trial-send>${words.send}</button></div>
</div>
<p role="status" data-trial-status></p>
<div class="api-answer" data-trial-answer hidden><pre class="code-text" tabindex="0" role="region" aria-label="${words.answer}"></pre></div>
</div>`,
    );
  }
}

function renderParameter({ name, description }: IOpenApiParameter): SafeHtml {
  return safeHtml`<div data-trial-parameter="${name}" hidden><label class="label api-code" for="trial-${name}">${name}</label><input class="input" type="text" id="trial-${name}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="trial-${name}-hint"><p class="hint" id="trial-${name}-hint">${description}</p></div>
`;
}
