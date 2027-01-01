import type { SchemaObject } from 'ajv';

import { emergencyFileVersion } from '../constants/emergency-file-version.constant.js';
import { publicIncidentStates } from '../constants/incident-moves.constant.js';
import { newStatusIdPattern, statusIdPattern } from '../constants/status-id-pattern.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { isOpeningAction } from '../services/emergency-fields.function.js';

const textSchema: SchemaObject = { type: 'string' };
const idSchema: SchemaObject = { type: 'string', pattern: `^${statusIdPattern}$` };
const newIdSchema: SchemaObject = { type: 'string', pattern: newStatusIdPattern.source };
const timeSchema: SchemaObject = {
  type: 'string',
  pattern: String.raw`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`,
};
const stateSchema: SchemaObject = { enum: publicIncidentStates };
const statusSchema: SchemaObject = { enum: Object.values(ComponentStatus) };

const claimsSchema: SchemaObject = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'status'],
    properties: { id: textSchema, status: statusSchema },
  },
};

/** The fields of an action, and which of them it cannot do without. */
interface IActionFields {
  required: readonly string[];
  minProperties?: number;
  properties: Readonly<Record<string, SchemaObject>>;
}

const stepFields: IActionFields = { required: [], properties: { message: textSchema } };

/** The table of appendix §F: the fields each action may hold, and no other. */
const fieldsByAction: Readonly<Record<EmergencyAction, IActionFields>> = {
  [EmergencyAction.openIncident]: {
    required: ['name', 'state', 'message'],
    properties: {
      name: textSchema,
      state: stateSchema,
      message: textSchema,
      components: claimsSchema,
      startedAt: timeSchema,
    },
  },
  [EmergencyAction.addUpdate]: {
    required: ['message'],
    properties: { state: stateSchema, message: textSchema, components: claimsSchema },
  },
  [EmergencyAction.resolve]: {
    required: ['message'],
    properties: { message: textSchema, components: claimsSchema },
  },
  [EmergencyAction.addDowntime]: {
    required: ['name', 'message', 'scheduledFor', 'scheduledUntil'],
    properties: {
      name: textSchema,
      message: textSchema,
      componentIds: { type: 'array', items: textSchema },
      scheduledFor: timeSchema,
      scheduledUntil: timeSchema,
    },
  },
  [EmergencyAction.startDowntime]: stepFields,
  [EmergencyAction.finishDowntime]: stepFields,
  [EmergencyAction.cancelDowntime]: stepFields,
  [EmergencyAction.changeDowntime]: {
    ...{ required: [], minProperties: 1 },
    properties: { scheduledFor: timeSchema, scheduledUntil: timeSchema, message: textSchema },
  },
  [EmergencyAction.setComponent]: {
    required: ['componentId', 'status'],
    properties: { componentId: textSchema, status: statusSchema },
  },
};

/** @returns what the id of the incident must be in a file with one action: a new one is made here, and an old one may be imported. */
function resolveIncidentIdSchema(action: EmergencyAction): SchemaObject {
  if (action === EmergencyAction.setComponent) return { type: 'null' };
  return isOpeningAction(action) ? newIdSchema : idSchema;
}

/** @returns what a file with one action must be like. */
function buildActionRule(action: EmergencyAction): SchemaObject {
  return {
    if: { type: 'object', required: ['action'], properties: { action: { const: action } } },
    then: {
      type: 'object',
      properties: {
        incidentId: resolveIncidentIdSchema(action),
        fields: { type: 'object', additionalProperties: false, ...fieldsByAction[action] },
      },
    },
  };
}

/**
 * The JSON Schema of `emergency/<id>.json` (F50, appendix §F), field for field the type `EmergencyFile`.
 *
 * @remarks
 * Compile it with `ajv.compile<EmergencyFile>`. It is an allow-list: a file is in the public store, so one with any field
 * that is not here is never written.
 */
export const emergencyFileSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'at', 'generator', 'pageId', 'incidentId', 'action', 'fields'],
  properties: {
    schemaVersion: { const: emergencyFileVersion },
    id: newIdSchema,
    at: timeSchema,
    generator: textSchema,
    pageId: { type: 'string', minLength: 1 },
    incidentId: { type: 'string', nullable: true },
    action: { enum: Object.values(EmergencyAction) },
    fields: { type: 'object' },
  },
  allOf: Object.values(EmergencyAction).map(buildActionRule),
};
