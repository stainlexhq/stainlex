import type { IRandom } from '@stainlex/writer-kit';

import { importActions } from '../constants/import-actions.constant.js';
import { templateStates } from '../constants/template-states.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { TemplateKind } from '../enums/template-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { ITemplate } from '../interfaces/i-template.js';
import type { ITemplateFields } from '../interfaces/i-template-fields.js';
import type { ITemplateFilling } from '../interfaces/i-template-filling.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import { maximumMessageLength, maximumNameLength } from './incident-check.function.js';
import { readComponents } from './read-components.function.js';
import { readTemplates } from './read-templates.function.js';
import { createStatusId } from './status-id.function.js';

/** What a template can change once it is made: not what it is for. */
type TemplateChange = Partial<Omit<ITemplateFields, 'kind'>>;

/**
 * Lists, makes, changes and deletes the templates of a page, and says what a form starts with when a person picks one (F50,
 * SP-40, SP-64).
 *
 * @remarks
 * A template is copied when a form is filled from it, and never read again by what was made from it: changing or deleting
 * it changes no incident or downtime.
 */
export class TemplateService {
  /**
   * @param store - reads and writes the page.
   * @param random - for the templates' ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly random: IRandom,
  ) {}

  /**
   * Lists the templates.
   *
   * @param pageId - the page.
   * @returns the templates by name.
   */
  list(pageId: string): Promise<ITemplate[]> {
    return readTemplates(this.store.reader, pageId);
  }

  /**
   * Says what the form of an incident or of downtime starts with when a person picks a template. Nothing is published.
   *
   * @param pageId - the page.
   * @param templateId - the template.
   * @param kind - the kind of form that is filled.
   * @returns the texts, the state and the components that are still on the page; `null` when there is no such template for
   *   this kind of form.
   */
  async fill(
    pageId: string,
    templateId: string,
    kind: TemplateKind,
  ): Promise<ITemplateFilling | null> {
    const [templates, components] = await Promise.all([
      readTemplates(this.store.reader, pageId),
      readComponents(this.store.reader, pageId),
    ]);
    const template = templates.find(({ id }) => id === templateId);
    if (template?.kind !== kind) return null;
    const usedIds = new Set(template.componentIds);
    const componentIds = components
      .filter(({ id, archivedAt }) => archivedAt === null && usedIds.has(id))
      .map(({ id }) => id);
    return { ...template, componentIds };
  }

  /**
   * Makes a template.
   *
   * @param request - who asks.
   * @param fields - all of it.
   * @returns the change as logged; its target is the new template.
   * @throws {ChangeRefusedException} when the name, the title or the text is empty or too long, or the state is not one for
   *   its kind.
   * @throws {TargetMissingException} when one of the components is not on the page.
   */
  create(request: IContentRequest, fields: ITemplateFields): Promise<IChangeRecord> {
    const id = createStatusId(this.random);
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'create',
        target: { kind: ChangeTargetKind.template, id, isNew: true },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async ({ reader }) => {
        assertUsable(fields);
        await assertComponentsOnPage(reader, pageId, fields.componentIds);
        return {
          statements: [
            {
              sql: `INSERT INTO template (id, pageId, name, kind, title, body, state, componentIdsJson, isTold)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
              values: [
                ...[id, pageId, fields.name, fields.kind, fields.title, fields.body],
                ...[fields.state, JSON.stringify(fields.componentIds), fields.isTold ? 1 : 0],
              ],
            },
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /**
   * Writes the templates of another status page under the ids they had there (F50, design part 3 §13), in one batch and one row of
   * the change log. One that is there already is written over.
   *
   * @param request - who asks.
   * @param templates - the templates. A component that is not on the page is not used when a form is filled.
   * @returns the change as logged.
   */
  writeImported(
    { change, seenRevision }: IContentRequest,
    templates: readonly ITemplate[],
  ): Promise<IChangeRecord> {
    const { pageId } = change;
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...{ ...change, action: importActions.templates },
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: [{ name: 'templates', text: templates.map(({ name }) => name).join('\n') }],
      },
      plan: () =>
        Promise.resolve({
          statements: templates.map((template) => ({
            sql: `INSERT INTO template (id, pageId, name, kind, title, body, state, componentIdsJson, isTold)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, title = excluded.title, body = excluded.body,
    state = excluded.state, componentIdsJson = excluded.componentIdsJson, isTold = excluded.isTold`,
            values: [
              ...[template.id, pageId, template.name, template.kind, template.title],
              ...[template.body, template.state, JSON.stringify(template.componentIds)],
              Number(template.isTold),
            ],
          })),
          replacedTexts: [],
        }),
    });
  }

  /**
   * Changes a template.
   *
   * @param request - who asks.
   * @param templateId - the template.
   * @param fields - what is to change; a field left out stays as it is.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} as {@link create}.
   * @throws {TargetMissingException} when the template, or one of the components, is not there.
   */
  change(
    request: IContentRequest,
    templateId: string,
    fields: TemplateChange,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.template, id: templateId },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async ({ reader }) => {
        const present = await requireTemplateFields(reader, pageId, templateId);
        const changed = mergeFields<ITemplateFields>(present, fields);
        assertUsable(changed);
        // Only what this change names is looked for: a template keeps a component that has left the page.
        await assertComponentsOnPage(reader, pageId, fields.componentIds ?? []);
        return {
          statements: [
            {
              sql: `UPDATE template SET name = ?2, title = ?3, body = ?4, state = ?5, componentIdsJson = ?6, isTold = ?7
  WHERE id = ?1`,
              values: [
                ...[templateId, changed.name, changed.title, changed.body, changed.state],
                ...[JSON.stringify(changed.componentIds), changed.isTold ? 1 : 0],
              ],
            },
          ],
          replacedTexts: toChangeTexts(present, fields),
        };
      },
    });
  }

  /**
   * Deletes a template. What was made from it stays as it is.
   *
   * @param request - who asks.
   * @param templateId - the template.
   * @returns the change as logged, with the template's texts.
   * @throws {TargetMissingException} when the template is not there.
   */
  delete(request: IContentRequest, templateId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'delete',
        target: { kind: ChangeTargetKind.template, id: templateId },
        writtenTexts: [],
      },
      plan: async ({ reader }) => {
        const present = await requireTemplateFields(reader, pageId, templateId);
        return {
          statements: [{ sql: 'DELETE FROM template WHERE id = ?1', values: [templateId] }],
          replacedTexts: toChangeTexts(present),
        };
      },
    });
  }
}

/** @returns what a person can set on the template, as it is; throws when the page has none with the id. */
async function requireTemplateFields(
  reader: IStatusReader,
  pageId: string,
  templateId: string,
): Promise<ITemplateFields> {
  const template = (await readTemplates(reader, pageId)).find(({ id }) => id === templateId);
  if (template === undefined) throw new TargetMissingException(ChangeTargetKind.template);
  const { name, kind, title, body, state, componentIds, isTold } = template;
  return { name, kind, title, body, state, componentIds, isTold };
}

/** Refuses a template without a name, a title or a text, with one that is too long, or with a state its kind cannot have. */
function assertUsable({ name, title, body, kind, state }: ITemplateFields): void {
  if (name.trim() === '' || title.trim() === '') {
    throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  }
  if (name.length > maximumNameLength || title.length > maximumNameLength) {
    throw new ChangeRefusedException(ChangeRefusal.nameTooLong);
  }
  if (body.trim() === '') throw new ChangeRefusedException(ChangeRefusal.messageMissing);
  if (body.length > maximumMessageLength) {
    throw new ChangeRefusedException(ChangeRefusal.messageTooLong);
  }
  if (!templateStates[kind].includes(state)) {
    throw new ChangeRefusedException(ChangeRefusal.templateStateUnusable);
  }
}

/** Refuses a component that is not on the page, or has left it. */
async function assertComponentsOnPage(
  reader: IStatusReader,
  pageId: string,
  componentIds: readonly string[],
): Promise<void> {
  const components = await readComponents(reader, pageId);
  const currentIds = new Set(
    components.filter(({ archivedAt }) => archivedAt === null).map(({ id }) => id),
  );
  if (componentIds.some((id) => !currentIds.has(id))) {
    throw new TargetMissingException(ChangeTargetKind.component);
  }
}
