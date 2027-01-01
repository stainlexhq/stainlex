import { IncidentState, type ITemplate, TemplateKind, templateStates } from '@stainlex/status';

import { importProblemWords } from '../constants/import-problem-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type {
  IImportProblem,
  IImportTarget,
  IImportTemplateParts,
} from '../interfaces/i-import-writing.js';
import type { IStatuspageTemplate } from '../interfaces/i-statuspage-template.js';
import { toImportRequest } from './import-request.function.js';
import { toImportedState } from './imported-event-parts.function.js';
import { toKeptProblems } from './kept-problems.function.js';

const { investigating, monitoring, resolved, scheduled } = IncidentState;

/** Brings the templates over (F50, design part 3 §13). They stand in one list: Statuspage does not give the names of folders. */
export class ImportTemplateService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportTemplateParts) {}

  /**
   * Writes the templates.
   *
   * @param target - the import, and the page here.
   * @returns the templates that start in another state here, and those that stay because somebody changed them here.
   */
  async write({
    beforeBatch,
    importId,
    pageId,
  }: IImportTarget): Promise<readonly IImportProblem[]> {
    const { random, staging, templateImports, texts } = this.parts;
    const problems: IImportProblem[] = [];
    const { template: kind } = ImportItemKind;
    for await (const batch of staging.readBatches(
      importId,
      kind,
      importRules.batchSize,
      beforeBatch,
    )) {
      const documents = batch.map(({ document }) => document);
      const templates = documents.map((document) => ({
        ...toTemplate(document),
        body: texts.convert(document.body),
      }));
      const kept = await templateImports.write(toImportRequest(random, pageId), templates);
      problems.push(
        ...toKeptProblems(kept, templates),
        ...documents
          .filter(({ update_status }) => update_status === String(resolved))
          .map(({ name }) => ({ name, text: importProblemWords.templateEnds })),
      );
    }
    return problems;
  }
}

/** @returns a template as our page has it, but for its text. One that ends an incident has no place here, and puts it under watch. */
function toTemplate({
  components,
  id,
  name,
  should_send_notifications: isTold,
  title,
  update_status,
}: IStatuspageTemplate): Omit<ITemplate, 'body'> {
  const named = toImportedState(update_status ?? '', investigating);
  const state = named === resolved ? monitoring : named;
  const isIncident = templateStates[TemplateKind.incident].includes(state);
  return {
    ...{ id, name, title, isTold: isTold ?? true },
    kind: isIncident ? TemplateKind.incident : TemplateKind.downtime,
    state: isIncident ? state : scheduled,
    componentIds: components.map((component) => component.id),
  };
}
