import type { SchemaObject } from 'ajv';

import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';

const textSchema: SchemaObject = { type: 'string' };
const optionalTextSchema: SchemaObject = { type: 'string', nullable: true };
const timeSchema: SchemaObject = { type: 'integer' };
const optionalTimeSchema: SchemaObject = { type: 'integer', nullable: true };
const countSchema: SchemaObject = { type: 'integer', minimum: 0 };
const switchSchema: SchemaObject = { type: 'boolean' };
const daySchema: SchemaObject = { type: 'string', pattern: String.raw`^\d{4}-\d{2}-\d{2}$` };
const componentStatusSchema: SchemaObject = { enum: Object.values(ComponentStatus) };
const eventStateSchema: SchemaObject = { enum: Object.values(PublicEventState) };
const linkedStateSchema: SchemaObject = { enum: [...Object.values(LinkedPageState), null] };

/**
 * The schema of an object that has all of its fields and no other.
 *
 * @param properties - the schema of each field.
 * @returns the schema.
 */
function buildObjectSchema(properties: Readonly<Record<string, SchemaObject>>): SchemaObject {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  };
}

/** The schema of a list whose entries have all of these fields and no other. */
function buildListSchema(properties: Readonly<Record<string, SchemaObject>>): SchemaObject {
  return { type: 'array', items: buildObjectSchema(properties) };
}

const pageFields: Readonly<Record<string, SchemaObject>> = {
  id: textSchema,
  name: textSchema,
  url: textSchema,
  timeZone: textSchema,
  headline: optionalTextSchema,
  description: optionalTextSchema,
  links: buildListSchema({ label: textSchema, url: textSchema }),
  theme: { enum: Object.values(PageTheme) },
  accentColour: optionalTextSchema,
  logoKey: optionalTextSchema,
  darkLogoKey: optionalTextSchema,
  isNameInLogo: switchSchema,
  faviconKey: optionalTextSchema,
  isHiddenFromSearch: switchSchema,
  customCss: optionalTextSchema,
  customHeaderHtml: optionalTextSchema,
  customFooterHtml: optionalTextSchema,
};

/**
 * The page, with the fields that may be missing: version 1 had none of them, version 2 had no title of the list and no switch
 * for our line, and a page without sign-up has no address for it.
 */
const pageSchema: SchemaObject = {
  ...buildObjectSchema(pageFields),
  properties: {
    ...pageFields,
    subscriberUrl: textSchema,
    linkedPagesTitle: optionalTextSchema,
    isPoweredByHidden: switchSchema,
  },
};

const importedDayFields: Readonly<Record<string, SchemaObject>> = {
  day: daySchema,
  majorSeconds: countSchema,
  partialSeconds: countSchema,
};

/** An imported day, or several next to each other: versions 1 and 2 had one entry for each. */
const importedDaySchema: SchemaObject = {
  ...buildObjectSchema(importedDayFields),
  properties: { ...importedDayFields, dayCount: { type: 'integer', minimum: 2 } },
};

const uptimeSchema: SchemaObject = {
  ...buildObjectSchema({
    uptimePercent: { type: 'number', minimum: 0, maximum: 100, nullable: true },
    runs: buildListSchema({
      firstDay: daySchema,
      dayCount: { type: 'integer', minimum: 1 },
      status: { enum: [...Object.values(ComponentStatus), null] },
    }),
    spans: buildListSchema({
      status: componentStatusSchema,
      startedAtMs: timeSchema,
      endedAtMs: optionalTimeSchema,
    }),
    importedDays: { type: 'array', items: importedDaySchema },
  }),
  nullable: true,
};

const componentsSchema = buildListSchema({
  id: textSchema,
  groupId: optionalTextSchema,
  name: textSchema,
  description: optionalTextSchema,
  position: { type: 'integer' },
  startDate: { ...daySchema, nullable: true },
  createdAtMs: timeSchema,
  updatedAtMs: timeSchema,
  shownStatus: componentStatusSchema,
  ownStatus: componentStatusSchema,
  isShownOnlyWhenDegraded: switchSchema,
  uptime: uptimeSchema,
});

const updatesSchema = buildListSchema({
  id: textSchema,
  state: eventStateSchema,
  text: textSchema,
  displayAtMs: timeSchema,
  createdAtMs: timeSchema,
  editedAtMs: optionalTimeSchema,
  components: buildListSchema({
    componentId: textSchema,
    name: textSchema,
    oldStatus: componentStatusSchema,
    newStatus: componentStatusSchema,
  }),
});

const eventsSchema = buildListSchema({
  id: textSchema,
  kind: { enum: Object.values(EventKind) },
  state: eventStateSchema,
  name: textSchema,
  impact: { enum: Object.values(IncidentImpact) },
  publishedAtMs: timeSchema,
  updatedAtMs: timeSchema,
  startedAtMs: timeSchema,
  monitoringAtMs: optionalTimeSchema,
  resolvedAtMs: optionalTimeSchema,
  scheduledForMs: optionalTimeSchema,
  scheduledUntilMs: optionalTimeSchema,
  postmortem: {
    ...buildObjectSchema({ text: textSchema, publishedAtMs: timeSchema }),
    nullable: true,
  },
  components: buildListSchema({
    componentId: textSchema,
    name: textSchema,
    status: componentStatusSchema,
  }),
  updates: updatesSchema,
});

const linkedPagesSchema = buildListSchema({
  id: textSchema,
  name: textSchema,
  url: textSchema,
  groupName: optionalTextSchema,
  position: { type: 'integer' },
  logoKey: optionalTextSchema,
  createdAtMs: timeSchema,
  updatedAtMs: timeSchema,
  state: linkedStateSchema,
  sinceMs: optionalTimeSchema,
  stateBefore: linkedStateSchema,
});

const modelFields: Readonly<Record<string, SchemaObject>> = {
  schemaVersion: { type: 'integer', minimum: 1, maximum: siteModelVersion },
  serial: countSchema,
  changedAtMs: timeSchema,
  days: buildObjectSchema({ firstDay: daySchema, lastDay: daySchema }),
  overallStatus: { enum: Object.values(OverallStatus) },
  page: pageSchema,
  groups: buildListSchema({
    id: textSchema,
    name: textSchema,
    description: optionalTextSchema,
    position: { type: 'integer' },
    createdAtMs: timeSchema,
    updatedAtMs: timeSchema,
  }),
  components: componentsSchema,
  events: eventsSchema,
  emergencyIds: { type: 'array', items: textSchema },
};

/**
 * The JSON Schema of `site.json` (F50, appendix §F), field for field the `ISiteModel` interface.
 *
 * @remarks
 * Typed `SchemaObject`; compile it with `ajv.compile<ISiteModel>`. No object may have a field that is not listed. It checks
 * the shape and not the taste: a model the admin wrote must never be refused in an outage because of a team's odd link.
 * The list of other status pages may be missing: versions 1 and 2 had none.
 */
export const siteModelSchema: SchemaObject = {
  ...buildObjectSchema(modelFields),
  properties: { ...modelFields, linkedPages: linkedPagesSchema },
};
