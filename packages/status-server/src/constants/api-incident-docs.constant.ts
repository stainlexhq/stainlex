import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiBodyDoc, IApiCallDoc, IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { referToAnswer, referToAnswers } from './api-answer-schemas.constant.js';
import { apiBodySchemas } from './api-body-schemas.constant.js';
import { apiListParameters, describeIdParameter } from './api-parameter-docs.constant.js';

const { read, write } = RouteScope;

const incidentId: readonly IOpenApiParameter[] = [
  describeIdParameter('incident_id', 'The id of the incident or the downtime.'),
];
const updateId: readonly IOpenApiParameter[] = [
  ...incidentId,
  describeIdParameter('update_id', 'The id of the update, from `incident_updates`.'),
];
const draftId: readonly IOpenApiParameter[] = [
  describeIdParameter('draft_id', 'The id of the draft, from the list of drafts.'),
];

const incidents: IApiCallDoc['answer'] = {
  status: 200,
  text: 'The incidents, the newest start first.',
  schema: referToAnswers('Incident'),
};
const incidentNow: IApiCallDoc['answer'] = {
  status: 200,
  text: 'The incident or the downtime as it is now.',
  schema: referToAnswer('Incident'),
};

const newIncident: IJsonObject = {
  incident: {
    name: 'Some card payments are failing',
    status: 'investigating',
    body: 'We are looking into it.',
    components: { COMPONENT_ID: 'partial_outage' },
  },
};

const eventChange: IApiBodyDoc = {
  schema: apiBodySchemas.eventChange,
  examples: {
    'A fix is in place': {
      incident: {
        status: 'monitoring',
        body: 'A fix is in place, and we are watching it.',
        components: { COMPONENT_ID: 'degraded_performance' },
      },
    },
    'It is over': {
      incident: {
        status: 'resolved',
        body: 'Card payments work again.',
        components: { COMPONENT_ID: 'operational' },
      },
    },
  },
};

const updateChange: IApiBodyDoc = {
  schema: apiBodySchemas.updateChange,
  examples: { 'Another text': { incident_update: { body: 'Cards of two banks are failing.' } } },
};
const correctedUpdate: IApiCallDoc['answer'] = {
  status: 200,
  text: 'The update as it is now.',
  schema: referToAnswer('IncidentUpdate'),
};

/** The lists of incidents in one state or a few. */
const stateLists: readonly IApiCallDoc[] = [
  {
    ...{ id: 'listUnresolvedIncidents', path: '/incidents/unresolved' },
    ...{ title: 'List what is open', text: 'Incidents that are not over. No planned downtime.' },
  },
  {
    ...{ id: 'listScheduledIncidents', path: '/incidents/scheduled' },
    ...{ title: 'List all planned downtime', text: 'To come, going on and over.' },
  },
  {
    ...{ id: 'listUpcomingIncidents', path: '/incidents/upcoming' },
    ...{ title: 'List the downtime to come', text: 'Planned downtime that has not started.' },
  },
  {
    ...{ id: 'listActiveMaintenances', path: '/incidents/active_maintenance' },
    ...{ title: 'List the downtime going on', text: 'Planned downtime that has started.' },
  },
].map((list) => ({
  ...list,
  ...{ method: 'get', scope: read, parameters: apiListParameters.byPage, answer: incidents },
}));

/** The calls for incidents and planned downtime (F50, D264): those of `ApiIncidentService` and `ApiIncidentUpdateService`. */
export const apiIncidentDocs: IApiResourceDoc = {
  name: 'Incidents and downtime',
  text: 'What went wrong, and what is planned. Both are incidents here, as at Statuspage; downtime has `scheduled_for` and `scheduled_until`.',
  calls: [
    {
      ...{ id: 'listIncidents', method: 'get', path: '/incidents', scope: read },
      title: 'List or search incidents',
      text: 'Incidents and planned downtime together. Drafts are not among them.',
      parameters: apiListParameters.bySearch,
      answer: incidents,
    },
    ...stateLists,
    {
      ...{ id: 'getIncident', method: 'get', path: '/incidents/{incident_id}', scope: read },
      title: 'Get an incident',
      text: 'One incident or downtime, with all its updates.',
      parameters: incidentId,
      answer: {
        ...{ status: 200, text: 'The incident or the downtime.' },
        schema: referToAnswer('Incident'),
      },
    },
    {
      ...{ id: 'createIncident', method: 'post', path: '/incidents', scope: write },
      title: 'Report an incident, or plan downtime',
      text: 'It is on the page about a minute later. With a state of downtime, or without a state but with a planned time, it is downtime.',
      body: {
        schema: apiBodySchemas.newEvent,
        examples: {
          'An incident': newIncident,
          'Planned downtime': {
            incident: {
              name: 'Database upgrade',
              status: 'scheduled',
              body: 'Payments are not possible for a short time.',
              scheduled_for: '2030-01-13T22:00:00Z',
              scheduled_until: '2030-01-13T23:00:00Z',
              component_ids: ['COMPONENT_ID'],
            },
          },
          'A past incident': {
            incident: {
              name: 'Slow reports',
              body: 'Reports took up to a minute.',
              backfilled: true,
              started_at: '2025-06-01T10:00:00Z',
              resolved_at: '2025-06-01T10:45:00Z',
              components: { COMPONENT_ID: 'degraded_performance' },
            },
          },
        },
      },
      answer: {
        ...{ status: 201, text: 'The new incident or downtime.' },
        schema: referToAnswer('Incident'),
      },
    },
    {
      ...{ id: 'previewIncident', method: 'post', path: '/incidents/preview', scope: read },
      title: 'See an incident before it is there',
      text: 'Takes what creating an incident takes, writes nothing, and answers with what readers would see. It does not preview planned downtime.',
      body: { schema: apiBodySchemas.newEvent, examples: { 'An incident': newIncident } },
      answer: {
        ...{ status: 200, text: 'The incident as it would be.' },
        schema: referToAnswer('IncidentPreview'),
      },
    },
    {
      ...{ id: 'updateIncident', method: 'patch', path: '/incidents/{incident_id}' },
      ...{ scope: write, title: 'Update an incident' },
      text: 'Posts an update, changes the state or corrects the name, all in one call. What you leave out stays as it is.',
      parameters: incidentId,
      body: eventChange,
      answer: incidentNow,
    },
    {
      ...{ id: 'replaceIncident', method: 'put', path: '/incidents/{incident_id}' },
      ...{ scope: write, title: 'Update an incident, with PUT' },
      text: 'Does the same as `PATCH`: what you leave out stays as it is.',
      parameters: incidentId,
      body: eventChange,
      answer: incidentNow,
    },
    {
      ...{ id: 'deleteIncident', method: 'delete', path: '/incidents/{incident_id}' },
      ...{ scope: write, title: 'Delete an incident' },
      text: 'Takes it off the page, with its updates and what it cost in uptime. To end an incident, set it to `resolved` instead.',
      parameters: incidentId,
      answer: {
        ...{ status: 200, text: 'The incident as it was.' },
        schema: referToAnswer('DeletedIncident'),
      },
    },
    {
      ...{ id: 'updateIncidentUpdate', method: 'patch', scope: write },
      path: '/incidents/{incident_id}/incident_updates/{update_id}',
      title: 'Correct an update',
      text: 'Changes the text or the time of an update that readers see already.',
      parameters: updateId,
      body: updateChange,
      answer: correctedUpdate,
    },
    {
      ...{ id: 'replaceIncidentUpdate', method: 'put', scope: write },
      path: '/incidents/{incident_id}/incident_updates/{update_id}',
      title: 'Correct an update, with PUT',
      text: 'Does the same as `PATCH`: what you leave out stays as it is.',
      parameters: updateId,
      body: updateChange,
      answer: correctedUpdate,
    },
    {
      ...{ id: 'deletePostmortem', method: 'delete', scope: write },
      path: '/incidents/{incident_id}/postmortem',
      title: 'Take a postmortem back',
      text: 'Takes it off the page and out of the feeds. The incident stays, and the change log keeps the text. A postmortem is written in the admin.',
      parameters: incidentId,
      answer: { status: 204, text: 'It is gone. The answer has no body.' },
    },
    {
      ...{ id: 'extendDowntime', method: 'post', path: '/incidents/{incident_id}/extend' },
      ...{ scope: write, title: 'Give downtime another end' },
      text: 'For planned downtime only. What happens by itself at the end moves with it. Statuspage has no such call.',
      parameters: incidentId,
      body: {
        schema: apiBodySchemas.downtimeEnd,
        examples: {
          'An hour more': {
            incident: { scheduled_until: '2030-01-14T00:00:00Z', body: 'It takes longer.' },
          },
        },
      },
      answer: incidentNow,
    },
    {
      ...{ id: 'cancelDowntime', method: 'post', path: '/incidents/{incident_id}/cancel' },
      ...{ scope: write, title: 'Cancel downtime' },
      text: 'For planned downtime only. It is then `completed`, and its last update says that it was cancelled. Statuspage has no such call.',
      parameters: incidentId,
      body: {
        ...{ schema: apiBodySchemas.downtimeCancelling, isOptional: true },
        examples: { 'With a reason': { incident: { body: 'We found another way.' } } },
      },
      answer: incidentNow,
    },
  ],
};

/** The calls for drafts (F50, D264): those of `ApiDraftService`. */
export const apiDraftDocs: IApiResourceDoc = {
  name: 'Drafts',
  text: 'What the checks found and only your team sees, until somebody publishes or dismisses it. Statuspage has no drafts.',
  calls: [
    {
      ...{ id: 'listDrafts', method: 'get', path: '/drafts', scope: read },
      title: 'List the drafts',
      text: 'The drafts that wait for a decision. Dismissed ones are not among them.',
      parameters: apiListParameters.byPage,
      answer: {
        ...{ status: 200, text: 'The drafts, in the shape of an incident.' },
        schema: referToAnswers('Incident'),
      },
    },
    {
      ...{ id: 'publishDraft', method: 'post', path: '/drafts/{draft_id}/publish' },
      ...{ scope: write, title: 'Publish a draft' },
      text: 'Makes an incident of it, as `investigating` and with its own text unless you say otherwise. It takes what a change of an incident takes.',
      parameters: draftId,
      body: {
        ...{ schema: apiBodySchemas.eventChange, isOptional: true },
        examples: {
          'With your own words': {
            incident: {
              name: 'Some card payments are failing',
              status: 'identified',
              body: 'One of our banks is down.',
            },
          },
        },
      },
      answer: { status: 200, text: 'The incident.', schema: referToAnswer('Incident') },
    },
    {
      ...{ id: 'dismissDraft', method: 'post', path: '/drafts/{draft_id}/dismiss' },
      ...{ scope: write, title: 'Dismiss a draft' },
      text: 'Keeps it off the page. No new one comes for the same failure.',
      parameters: draftId,
      answer: {
        ...{ status: 200, text: 'The dismissed draft.' },
        schema: referToAnswer('Incident'),
      },
    },
  ],
};
