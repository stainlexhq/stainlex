import { ComponentStatus, IncidentImpact } from '@stainlex/status';

import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { apiEventStates } from './api-incident-states.constant.js';
import { apiRules } from './api-rules.constant.js';
import { componentTextLimits } from './component-text-limits.constant.js';
import { linkedPageReading } from './linked-page-reading.constant.js';
import { incidentTextLimits } from './incident-text-limits.constant.js';

const metadataLength = apiRules.maxMetadataLength.toLocaleString('en-US');

/** What every time in a body has to be. */
const timeRule = 'With its offset, such as `2030-01-13T22:00:00Z`, and in the years 2000 to 2100.';

const time = (description: string): IOpenApiSchema => ({
  ...{ type: 'string', format: 'date-time', description: `${description} ${timeRule}` },
});
const yesOrNo = (description: string): IOpenApiSchema => ({ type: 'boolean', description });
const ids = (description: string): IOpenApiSchema => ({
  ...{ type: 'array', items: { type: 'string' }, description },
});

/** @returns the object that a body wraps its fields in, as Statuspage's do. */
function wrap(
  name: string,
  properties: Readonly<Record<string, IOpenApiSchema>>,
  required: readonly string[],
  beside: Readonly<Record<string, IOpenApiSchema>> = {},
): IOpenApiSchema {
  const isNeeded = required.length > 0 ? { required } : {};
  return {
    type: 'object',
    properties: { ...beside, [name]: { type: 'object', properties, ...isNeeded } },
    required: [name],
  };
}

const componentFields = {
  name: {
    ...{ type: 'string', maxLength: componentTextLimits.name },
    description: 'Its name, as readers see it.',
  },
  description: {
    ...{ type: ['string', 'null'], maxLength: componentTextLimits.description },
    description: 'One line under the name. `null` takes it away.',
  },
  status: {
    ...{ type: 'string', enum: Object.values(ComponentStatus) },
    description: 'Its own status. While an open incident says something worse, readers see that.',
  },
  group_id: {
    type: ['string', 'null'],
    description: 'The group it is in. `null` takes it out of its group.',
  },
  showcase: yesOrNo('Whether the page shows its uptime.'),
  only_show_if_degraded: yesOrNo('Whether the page hides it while it works.'),
  start_date: {
    ...{ type: ['string', 'null'], format: 'date' },
    description: 'The first day that counts for its uptime, such as `2026-06-01`.',
  },
} satisfies Readonly<Record<string, IOpenApiSchema>>;

const groupFields = {
  name: { ...componentFields.name, description: 'The name of the group.' },
  components: ids(
    'The ids of all its components, in their order. One that is left out stays on the page without a group.',
  ),
} satisfies Readonly<Record<string, IOpenApiSchema>>;

const linkedPageFields = {
  url: {
    type: 'string',
    description:
      'The address of the status page, such as `status.example.com`. A path after it is dropped, and a page that leads on to another one is saved under that one.',
  },
  name: { ...componentFields.name, description: 'What readers see. Without it, its own name.' },
  group: {
    ...{ type: ['string', 'null'], maxLength: componentTextLimits.name },
    description: 'The word it stands under, new or known. `null` takes it out of its group.',
  },
  position: {
    ...{ type: 'integer', minimum: 0 },
    description: 'Its place in the whole list, from 0. A new page is last when it is left out.',
  },
  is_read: yesOrNo('Whether its state is read and shown. `false` makes it a link.'),
} satisfies Readonly<Record<string, IOpenApiSchema>>;

const subscriberEmail: IOpenApiSchema = {
  ...{ type: 'string', description: 'The address. It gets an email that asks to confirm.' },
};
const endpoint: IOpenApiSchema = {
  ...{
    type: 'string',
    description: 'For webhooks, which cannot be added yet: a call with it is refused.',
  },
};
const component_ids = ids(
  'The components they hear of, one at least. Leave it out for everything on the page.',
);

/** Beside `component_group` and not in it, as Statuspage has it. */
const groupDescription = {
  description: { ...componentFields.description, description: 'One line under its name.' },
};

const deliverNotifications = yesOrNo(
  'Whether subscribers are told of it by email. They are when left out.',
);

const updateText: IOpenApiSchema = {
  ...{ type: 'string', maxLength: incidentTextLimits.message },
  description:
    'What readers are told, in Markdown. A state of an incident that comes without a text gets a fixed sentence.',
};

/** What a new incident and a change of one have in common, and planned downtime with them. */
const sharedEventFields = {
  name: {
    ...{ type: 'string', maxLength: incidentTextLimits.name },
    description: 'The headline.',
  },
  status: {
    ...{ type: 'string', enum: apiEventStates },
    description:
      'The state. An incident is `investigating`, `identified`, `monitoring` or `resolved`; planned downtime is `scheduled`, `in_progress`, `verifying` or `completed`.',
  },
  body: updateText,
  components: {
    type: 'object',
    description:
      'A status for each component it names, by the id of the component. Planned downtime takes `under_maintenance` and `operational` only.',
    additionalProperties: { type: 'string', enum: Object.values(ComponentStatus) },
  },
  component_ids: ids(
    'Components it is about, without a word on their status. For planned downtime the list takes the place of the one there is.',
  ),
  impact_override: {
    ...{ type: ['string', 'null'], enum: [...Object.values(IncidentImpact), null] },
    description:
      'How bad it is, if you know better. `null` works it out from the components again.',
  },
  deliver_notifications: deliverNotifications,
  metadata: {
    type: ['object', 'null'],
    description: `Your own data: an object of objects, ${String(apiRules.maxMetadataDepth)} levels deep and ${metadataLength} characters of JSON at most. It takes the place of all there was, and is on no public file.`,
    additionalProperties: { type: 'object', additionalProperties: true },
  },
  started_at: time('When an incident began, if that was before now.'),
  scheduled_for: time('The start of planned downtime.'),
  scheduled_until: time('The end of planned downtime.'),
  scheduled_auto_in_progress: yesOrNo('Whether downtime starts by itself. It does when left out.'),
  scheduled_auto_transition: yesOrNo('Another name for `scheduled_auto_in_progress`.'),
  auto_transition_to_maintenance_state: yesOrNo(
    'Whether its components are "under maintenance" from the start. They are when left out.',
  ),
  scheduled_auto_completed: yesOrNo('Whether downtime ends by itself. It does when left out.'),
  auto_transition_to_operational_state: yesOrNo(
    'Whether its components are released at the end. They are when left out.',
  ),
  scheduled_remind_prior: yesOrNo(
    'Whether subscribers are reminded one hour before planned downtime. They are when left out.',
  ),
  auto_transition_deliver_notifications_at_start: yesOrNo(
    'Whether subscribers are told when it starts. They are when left out.',
  ),
  auto_transition_deliver_notifications_at_end: yesOrNo(
    'Whether subscribers are told when it ends. They are when left out.',
  ),
} satisfies Readonly<Record<string, IOpenApiSchema>>;

/** Only a new one can be a past one. */
const pastFields = {
  backfilled: yesOrNo('Whether it is a past incident, for the record. It is then `resolved`.'),
  backfill_date: {
    type: 'string',
    description:
      'When a past incident began, if `started_at` does not say: a time with its offset, or a day such as `2025-06-01`, which begins at midnight on the page.',
  },
  resolved_at: time('When a past incident ended. With it, its components count in uptime.'),
} satisfies Readonly<Record<string, IOpenApiSchema>>;

const { body, deliver_notifications } = sharedEventFields;

/** The shapes of what the API takes, by what they are for (F50, D264). A test holds them against what the code reads. */
export const apiBodySchemas = {
  newComponent: wrap('component', componentFields, ['name']),
  componentChange: wrap('component', componentFields, []),
  newGroup: wrap('component_group', groupFields, ['name', 'components'], groupDescription),
  groupChange: wrap('component_group', groupFields, [], groupDescription),
  newLinkedPage: wrap('linked_page', linkedPageFields, ['url']),
  linkedPageChange: wrap('linked_page', linkedPageFields, []),
  linkedPageLookUp: {
    type: 'object',
    properties: {
      addresses: {
        ...{ type: 'array', items: { type: 'string' } },
        description: `The addresses to look up, ${String(linkedPageReading.lookedUpAtMost)} at most.`,
      },
    },
    required: ['addresses'],
  },
  newEvent: wrap('incident', { ...sharedEventFields, ...pastFields }, ['name']),
  eventChange: wrap('incident', sharedEventFields, []),
  updateChange: wrap(
    'incident_update',
    {
      body: { ...updateText, description: 'The corrected text, in Markdown.' },
      display_at: time('The time the page shows for it.'),
      deliver_notifications,
    },
    [],
  ),
  downtimeEnd: wrap(
    'incident',
    {
      scheduled_until: time('The new end.'),
      body: { ...body, description: 'What readers are told of it, in Markdown.' },
      deliver_notifications,
    },
    ['scheduled_until'],
  ),
  newSubscriber: wrap('subscriber', { email: subscriberEmail, endpoint, component_ids }, ['email']),
  subscriberChange: { type: 'object', properties: { component_ids } },
  downtimeCancelling: wrap(
    'incident',
    {
      body: { ...body, description: 'Why it is cancelled, for readers, in Markdown.' },
      deliver_notifications,
    },
    [],
  ),
} satisfies Readonly<Record<string, IOpenApiSchema>>;
