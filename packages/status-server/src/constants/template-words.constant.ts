import { TemplateKind } from '@stainlex/status';

/** Every fixed word of the templates' screen and of the pick-a-template box above the forms (F50, SP-40, SP-64; look guide §9). */
export const templateWords = {
  title: 'Templates',
  empty: 'Nothing here yet. A template is a ready text for an incident or for planned downtime.',
  kinds: {
    [TemplateKind.incident]: 'Incident',
    [TemplateKind.downtime]: 'Downtime',
  },
  fields: {
    name: 'Name in the list, like "Card payments"',
    kind: 'What it is for',
    title: 'Title, like "Card payments are failing"',
    body: 'Message',
    bodyHint: 'Markdown works. No HTML.',
    state: 'State of an incident',
    stateHint: 'Downtime always starts as scheduled.',
    components: 'Components',
    componentsHint: 'Leave all empty to choose them when the form is filled.',
    noComponents: 'There are no components yet.',
  },
  errors: {
    nameMissing: 'Give it a name.',
    nameTooLong: 'The name is longer than 255 characters. Shorten it.',
    titleMissing: 'Give it a title.',
    titleTooLong: 'The title is longer than 255 characters. Shorten it.',
    bodyMissing: 'Write the message.',
    bodyTooLong: 'The message is longer than 25,000 characters. Shorten it.',
  },
  add: {
    title: 'Add a template',
    consequence: 'Nothing is published. A template only fills a form.',
    button: 'Add the template',
  },
  edit: {
    title: (name: string): string => `Change ${name}`,
    consequence: 'Incidents made from it do not change.',
    button: 'Save the template',
    delete: 'Delete this template',
    deleteQuestion: (name: string): string => `Delete ${name}?`,
    deleteText: 'Incidents made from it do not change. It cannot be brought back.',
    deleteIt: 'Delete it',
  },
  done: {
    created: ['Added.', 'It is in the list.'] as const,
    saved: ['Saved.', 'Incidents made from it do not change.'] as const,
    deleted: ['Deleted.', 'Incidents made from it do not change.'] as const,
  },
  picker: {
    label: 'Start from a template',
    button: 'Fill',
    consequence: {
      [TemplateKind.incident]:
        'Filling replaces what you have typed. Nothing is published until you press Publish.',
      [TemplateKind.downtime]:
        'Filling replaces what you have typed. Nothing is scheduled until you press Schedule downtime.',
    },
  },
};
