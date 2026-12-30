import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { ComponentStatus, IncidentImpact, IncidentState } from '@stainlex/status';

import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { describeText as text, describeWhole } from '../services/describe-api-shape.function.js';
import { apiEventStates } from './api-incident-states.constant.js';
import { apiLinkedPageSchemas } from './api-linked-page-schemas.constant.js';
import { apiPreviewSchemas } from './api-preview-schemas.constant.js';
import {
  apiSubscriberCountSchema,
  apiSubscriberSchema,
} from './api-subscriber-schemas.constant.js';

const id = (description: string, example: string): IOpenApiSchema => ({
  ...{ type: 'string', description, examples: [example] },
});
const optionalText = (description: string, example: string | null): IOpenApiSchema => ({
  ...{ type: ['string', 'null'], description, examples: [example] },
});
const time = (description: string): IOpenApiSchema => ({
  ...{ type: 'string', format: 'date-time', description, examples: ['2027-01-10T22:00:00.000Z'] },
});
const optionalTime = (description: string): IOpenApiSchema => ({
  ...{ type: ['string', 'null'], format: 'date-time', description, examples: [null] },
});
const yesOrNo = (description: string, example: boolean): IOpenApiSchema => ({
  ...{ type: 'boolean', description, examples: [example] },
});

/** What we do not have, or not yet. A script written for Statuspage finds the key all the same. */
const missingText = 'Not used here: always `null`.';
const missingSwitch = 'Not used here: always `false`.';

const componentStatus: IOpenApiSchema = {
  type: 'string',
  enum: Object.values(ComponentStatus),
  examples: [ComponentStatus.operational],
};

const pageId = id('The page it is on.', 'PAGE_ID');

const component = describeWhole('A component of the page, or a group of components.', {
  id: id('Its id.', 'COMPONENT_ID'),
  page_id: pageId,
  group_id: optionalText('The group it is in; `null` for none.', 'GROUP_ID'),
  created_at: time('When it was made.'),
  updated_at: time('When its own fields were last changed.'),
  group: yesOrNo('Whether it is a group.', false),
  name: text('Its name.', 'Payments API'),
  description: optionalText('What it is, if somebody wrote it.', 'Takes card payments'),
  position: {
    type: 'integer',
    description: 'Its place in its group or on the page, from 0.',
    examples: [0],
  },
  status: {
    ...componentStatus,
    description:
      'What the page shows for it: the worst of its own status and those that open incidents give it.',
  },
  showcase: yesOrNo('Whether the page shows its uptime.', true),
  only_show_if_degraded: yesOrNo('Whether the page hides it while it works.', false),
  automation_email: optionalText(missingText, null),
  start_date: {
    type: ['string', 'null'],
    format: 'date',
    description: 'The first day that counts for its uptime.',
    examples: ['2026-06-01'],
  },
});

const group = describeWhole('A group of components.', {
  id: id('Its id.', 'GROUP_ID'),
  page_id: pageId,
  name: text('Its name.', 'Payments'),
  description: optionalText('What it is, if somebody wrote it.', null),
  components: {
    type: 'array',
    description: 'The ids of its components, in their order.',
    items: { type: 'string' },
    examples: [['COMPONENT_ID']],
  },
  position: text('Its place on the page, as a text.', '0'),
  created_at: time('When it was made.'),
  updated_at: time('When its texts or its components were last set.'),
});

const eventStatus: IOpenApiSchema = {
  type: 'string',
  enum: [
    ...apiEventStates,
    ...[IncidentState.draft, IncidentState.dismissed, IncidentState.withdrawn],
  ],
  examples: [IncidentState.investigating],
};

const affectedComponent = describeWhole('What an update changed about one component.', {
  code: id('The id of the component.', 'COMPONENT_ID'),
  name: text('Its name, after that of its group.', 'Payments - Payments API'),
  old_status: { ...componentStatus, description: 'Its status before.' },
  new_status: {
    ...componentStatus,
    description: 'Its status after.',
    examples: [ComponentStatus.partialOutage],
  },
});

const incidentUpdate = describeWhole('One update of an incident or of planned downtime.', {
  id: id('Its id.', 'UPDATE_ID'),
  incident_id: id('What it belongs to.', 'INCIDENT_ID'),
  affected_components: {
    type: ['array', 'null'],
    description: 'What it changed about components; `null` for nothing.',
    items: { $ref: '#/components/schemas/AffectedComponent' },
  },
  body: text('Its text, in Markdown.', 'We are looking into it.'),
  created_at: time('When it was written.'),
  custom_tweet: optionalText(missingText, null),
  deliver_notifications: yesOrNo(
    'Whether people are to be told of it, as the call said. It is kept, but no mail is sent yet.',
    true,
  ),
  display_at: time('The time the page shows for it.'),
  status: { ...eventStatus, description: 'The state it was in with this update.' },
  tweet_id: optionalText(missingText, null),
  twitter_updated_at: optionalText(missingText, null),
  updated_at: time('When it was last corrected, else when it was written.'),
  wants_twitter_update: yesOrNo(missingSwitch, false),
});

/** The window of planned downtime, and what happens by itself. */
const downtimeProperties = {
  scheduled_for: optionalTime('The planned start; `null` for an incident.'),
  scheduled_until: optionalTime('The planned end; `null` for an incident.'),
  scheduled_auto_in_progress: yesOrNo('Whether downtime starts by itself.', false),
  scheduled_auto_completed: yesOrNo('Whether downtime ends by itself.', false),
  auto_transition_to_maintenance_state: yesOrNo(
    'Whether its components are "under maintenance" while it is going on.',
    false,
  ),
  auto_transition_to_operational_state: yesOrNo('Whether they are released when it ends.', false),
  auto_transition_deliver_notifications_at_start: yesOrNo(missingSwitch, false),
  auto_transition_deliver_notifications_at_end: yesOrNo(missingSwitch, false),
  scheduled_remind_prior: yesOrNo(missingSwitch, false),
  scheduled_reminded_at: optionalTime(missingText),
};

/** What belongs to a postmortem. They come with a later release. */
const postmortemProperties = {
  postmortem_body: optionalText(missingText, null),
  postmortem_body_last_updated_at: optionalTime(missingText),
  postmortem_ignored: yesOrNo(missingSwitch, false),
  postmortem_notified_subscribers: yesOrNo(missingSwitch, false),
  postmortem_notified_twitter: yesOrNo(missingSwitch, false),
  postmortem_published_at: optionalTime(missingText),
};

const impact: IOpenApiSchema = { type: 'string', enum: Object.values(IncidentImpact) };

const incident = describeWhole('An incident, planned downtime or a draft.', {
  id: id('Its id.', 'INCIDENT_ID'),
  page_id: pageId,
  name: text('Its name.', 'Some card payments are failing'),
  status: {
    ...eventStatus,
    description:
      'Where it stands. Downtime that was cancelled is `completed`, and its last update says so. The last three are for drafts only.',
  },
  impact: {
    ...{ ...impact, examples: [IncidentImpact.major] },
    description: 'How bad it is, as readers see it.',
  },
  impact_override: {
    type: ['string', 'null'],
    enum: [...Object.values(IncidentImpact), null],
    description: 'How bad a person says it is; `null` when it is worked out from the components.',
    examples: [null],
  },
  components: {
    type: 'array',
    description: 'The components it names that are still on the page, as they are now.',
    items: { $ref: '#/components/schemas/Component' },
  },
  incident_updates: {
    type: 'array',
    description: 'Its updates, the newest first.',
    items: { $ref: '#/components/schemas/IncidentUpdate' },
  },
  created_at: time('When it was written.'),
  updated_at: time('When it was last changed.'),
  started_at: time('When it began.'),
  monitoring_at: optionalTime('When it was put under watch, or the work of downtime was done.'),
  resolved_at: optionalTime('When it ended.'),
  shortlink: optionalText(
    'The address of its own page; `null` for a draft, and when the server does not know where the page is.',
    'https://status.example.com/incidents/INCIDENT_ID',
  ),
  metadata: {
    type: 'object',
    description: 'Your own data, as a call sent it. It is on no public file.',
    additionalProperties: { type: 'object', additionalProperties: true },
    examples: [{ tracker: { ticket: 'OPS-7' } }],
  },
  ...downtimeProperties,
  ...postmortemProperties,
  incident_impacts: {
    type: 'array',
    description: 'Not used here: always empty.',
    items: { type: 'object', additionalProperties: true },
    examples: [[]],
  },
  reminder_intervals: optionalText(missingText, null),
});

const {
  id: _incidentId,
  shortlink: _shortlink,
  ...previewedProperties
} = incident.properties ?? {};
const {
  id: _updateId,
  incident_id: _updatedId,
  ...previewedUpdate
} = incidentUpdate.properties ?? {};
const noneYet = optionalText('Always `null`: it is nowhere yet.', null);

const incidentPreview = describeWhole('An incident as it would be. Nothing was written.', {
  ...previewedProperties,
  id: noneYet,
  shortlink: noneYet,
  incident_updates: {
    type: 'array',
    description: 'Its first update.',
    items: describeWhole('An update as it would be.', {
      ...previewedUpdate,
      id: noneYet,
      incident_id: noneYet,
    }),
  },
  html: text('What readers would see, as HTML.', '<p>We are looking into it.</p>'),
});

const doctorFinding = describeWhole('One thing that is wrong.', {
  code: optionalText(
    'Its code, which the docs explain; `null` when it has none.',
    'Status/BackupMissing',
  ),
  severity: {
    type: 'string',
    enum: Object.values(DiagnosticSeverity),
    description: 'How bad it is.',
    examples: [DiagnosticSeverity.warning],
  },
  problem: text('What is wrong.', 'There is no backup.'),
  next_step: text('What to do about it.', 'Set backupTo in status.yml.'),
});

const doctorCheck = describeWhole('How one check ended.', {
  name: text('What was checked.', 'The store of the backups'),
  findings: {
    type: 'array',
    description: 'What is wrong; empty when all is well.',
    items: { $ref: '#/components/schemas/DoctorFinding' },
  },
});

const doctorReport = describeWhole('What the server found out about itself.', {
  is_failing: yesOrNo('Whether something is broken: a finding of severity `error`.', false),
  checks: {
    type: 'array',
    description: 'Every check, always in the same order.',
    items: { $ref: '#/components/schemas/DoctorCheck' },
  },
});

/** @returns the shape of a thing, with what only the answer of a call that changed it has. */
function withProblem(schema: IOpenApiSchema): IOpenApiSchema {
  const { properties } = schema;
  const publishing_problem = optionalText(
    'Only in the answer of a call that changes the page: why readers do not get what was saved, and what helps. It speaks when the server runs on an old copy of the database, when a restored page waits for its owner, and when publishing has failed. Else it is `null`, and readers see the change in about a minute.',
    null,
  );
  return { ...schema, properties: { ...properties, publishing_problem } };
}

/** The shapes of what the API answers, by name (F50, D264): those of `IApiComponent`, `IApiIncident` and their neighbours. */
export const apiAnswerSchemas = {
  Component: withProblem(component),
  ComponentGroup: withProblem(group),
  DeletedComponentGroup: {
    ...withProblem(group),
    description:
      'A group as it was. For a repeated `Idempotency-Key` only the keys that are always there come back.',
    required: ['id', 'page_id', 'name', 'description', 'components'],
  },
  Incident: withProblem(incident),
  IncidentUpdate: withProblem(incidentUpdate),
  AffectedComponent: affectedComponent,
  DeletedIncident: {
    ...withProblem(incident),
    description:
      'An incident as it was. For a repeated `Idempotency-Key` only the keys that are always there come back.',
    required: ['id', 'page_id', 'name', 'status'],
  },
  IncidentPreview: incidentPreview,
  Subscriber: withProblem(apiSubscriberSchema),
  SubscriberCount: apiSubscriberCountSchema,
  ...apiPreviewSchemas,
  ...apiLinkedPageSchemas,
  LinkedPage: withProblem(apiLinkedPageSchemas.LinkedPage),
  LinkedPageLookUp: withProblem(apiLinkedPageSchemas.LinkedPageLookUp),
  DoctorReport: doctorReport,
  DoctorCheck: doctorCheck,
  DoctorFinding: doctorFinding,
  Error: describeWhole('Why a call was not done.', {
    message: text('What is wrong, and what helps.', 'The request could not be read.'),
  }),
} satisfies Readonly<Record<string, IOpenApiSchema>>;

/** @returns a reference to one of {@link apiAnswerSchemas}. */
export function referToAnswer(name: keyof typeof apiAnswerSchemas): IOpenApiSchema {
  return { $ref: `#/components/schemas/${name}` };
}

/** @returns a list of one of {@link apiAnswerSchemas}. */
export function referToAnswers(name: keyof typeof apiAnswerSchemas): IOpenApiSchema {
  return { type: 'array', items: referToAnswer(name) };
}
