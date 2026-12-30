import { apiScreenWords as words } from '../constants/api-screen-words.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiReferenceCall } from '../interfaces/i-api-reference-call.js';
import type {
  IOpenApiDocument,
  IOpenApiReference,
  IOpenApiResponse,
} from '../interfaces/i-open-api-document.js';
import { renderIcon } from './admin-icon.function.js';
import {
  renderApiCode,
  renderApiCommand,
  renderApiFields,
  renderApiText,
} from './api-code.function.js';
import {
  buildApiCommand,
  describeApiType,
  listApiFields,
  listReferenceCalls,
} from './api-reference.function.js';
import { ApiTrialContentService } from './api-trial-content.service.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { call: callWords } = words;

/** Draws one call of the API: its command, what it takes, what comes back, and the way to try it (F50, D264). */
export class ApiCallContentService {
  private readonly calls: readonly IApiReferenceCall[];

  private readonly trials: ApiTrialContentService;

  /**
   * @param document - the document of the API.
   * @param address - where the API answers, without a slash at the end.
   */
  constructor(
    private readonly document: IOpenApiDocument,
    private readonly address: string,
  ) {
    this.calls = listReferenceCalls(document);
    this.trials = new ApiTrialContentService(this.calls);
  }

  /**
   * Finds a call.
   *
   * @param operationId - its name, as the address of the screen has it.
   * @returns the call; `undefined` when there is none.
   */
  find(operationId: string): IApiReferenceCall | undefined {
    return this.calls.find(({ operation }) => operation.operationId === operationId);
  }

  /**
   * Draws what stands under the name of a call.
   *
   * @param call - the call.
   * @returns its method, its path and the key it needs.
   */
  renderNote({ method, path, operation }: IApiReferenceCall): SafeHtml {
    const scope = callWords.scope[operation['x-key-scope']];
    return safeHtml`<div class="api-head"><span class="api-code">${method} ${path}</span><span class="muted">${scope}</span></div>`;
  }

  /**
   * Draws a call.
   *
   * @param call - the call.
   * @param pageId - the id of the page.
   * @returns the content of the screen.
   */
  render(call: IApiReferenceCall, pageId: string): SafeHtml {
    return safeHtml`<div class="columns columns-even"><div class="stack">
${this.renderCommands(call, pageId)}
${call.method === 'GET' ? this.trials.render(call, pageId) : ''}
${this.renderAnswer(call)}</div>
<div class="stack">${this.renderParameters(call)}
${this.renderBody(call)}
${this.renderErrors(call)}</div></div>`;
  }

  private renderCommands(call: IApiReferenceCall, pageId: string): SafeHtml {
    const { description, requestBody } = call.operation;
    const examples = Object.values(requestBody?.content['application/json']?.examples ?? {});
    const commands = [
      ...(requestBody?.required === true
        ? []
        : [{ summary: callWords.withoutBody, value: undefined }]),
      ...examples,
    ];
    const blocks = commands.map(({ summary, value }) => {
      const command = buildApiCommand(call, this.address, pageId, value);
      return commands.length === 1
        ? renderApiCommand(command, callWords.command)
        : safeHtml`<div><h3>${summary}</h3>${renderApiCommand(command, summary)}</div>`;
    });
    return renderPanel(
      callWords.command,
      safeHtml`<div class="panel-body api-body"><p>${renderApiText(description)}</p>${this.renderWarning(call)}${blocks}<p class="muted">${callWords.commandHint}</p></div>`,
    );
  }

  /** @returns why the call is not sent from here; nothing for one that is. */
  private renderWarning({ method, operation }: IApiReferenceCall): SafeHtml | string {
    if (method === 'GET') {
      return '';
    }
    const isHarmless = operation['x-key-scope'] === RouteScope.read;
    return safeHtml`<p>${isHarmless ? callWords.harmless : callWords.changes}</p>`;
  }

  private renderParameters({ operation }: IApiReferenceCall): SafeHtml {
    const fields = operation.parameters.map(({ name, schema, description, in: place }) => ({
      ...{ name, type: describeApiType(schema), note: callWords.inPlace[place] },
      ...{ text: description, words: [], fields: [] },
    }));
    return renderPanel(
      callWords.parameters,
      safeHtml`<div class="panel-body api-body">${renderApiFields(fields)}</div>`,
    );
  }

  private renderBody({ operation }: IApiReferenceCall): SafeHtml | string {
    const { requestBody } = operation;
    const { schema } = requestBody?.content['application/json'] ?? {};
    if (requestBody === undefined || schema === undefined) {
      return '';
    }
    const optional = requestBody.required ? '' : safeHtml`<p>${callWords.bodyOptional}</p>`;
    return renderPanel(
      callWords.body,
      safeHtml`<div class="panel-body api-body">${optional}${renderApiFields(listApiFields(schema, 'body'), true)}</div>`,
    );
  }

  private renderAnswer({ operation }: IApiReferenceCall): SafeHtml {
    const [[status, answer] = ['', undefined]] = Object.entries(operation.responses);
    const { description, content } = this.resolve(answer);
    const { schema, examples = {} } = content?.['application/json'] ?? {};
    const shapes = Object.values(examples).map(({ value }) =>
      renderApiCode(JSON.stringify(value, null, 2), callWords.answer),
    );
    const fields =
      schema === undefined
        ? ''
        : safeHtml`<details><summary>${renderIcon('chevron')}${callWords.fields}</summary><div class="form-more-body">${renderApiFields(listApiFields(schema, 'answer'))}</div></details>`;
    return renderPanel(
      callWords.answer,
      safeHtml`<div class="panel-body api-body"><p><b class="api-code">${status}</b> ${description}</p>${shapes}${fields}</div>`,
    );
  }

  private renderErrors({ operation }: IApiReferenceCall): SafeHtml {
    const [, ...refusals] = Object.entries(operation.responses);
    const rows = refusals.map(
      ([status, answer]) =>
        safeHtml`<div><dt class="api-code">${status}</dt><dd>${renderApiText(this.resolve(answer).description)}</dd></div>
`,
    );
    return renderPanel(callWords.errors, safeHtml`<dl class="details api-facts">${rows}</dl>`);
  }

  /** @returns an answer, also one that several calls share. */
  private resolve(answer: IOpenApiResponse | IOpenApiReference | undefined): IOpenApiResponse {
    if (answer !== undefined && !('$ref' in answer)) {
      return answer;
    }
    const name = answer?.$ref.split('/').at(-1) ?? '';
    return this.document.components.responses[name] ?? { description: '' };
  }
}
