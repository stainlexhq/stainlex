import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiBodyDoc, IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { referToAnswer, referToAnswers } from './api-answer-schemas.constant.js';
import { apiBodySchemas } from './api-body-schemas.constant.js';
import { apiListParameters, describeIdParameter } from './api-parameter-docs.constant.js';

const { read, write } = RouteScope;

const componentId: readonly IOpenApiParameter[] = [
  describeIdParameter('component_id', 'The id of the component, from the list of components.'),
];
const groupId: readonly IOpenApiParameter[] = [
  describeIdParameter('group_id', 'The id of the group, from the list of groups.'),
];

const componentChange: IApiBodyDoc = {
  schema: apiBodySchemas.componentChange,
  examples: { 'A new status': { component: { status: 'degraded_performance' } } },
};
const groupChange: IApiBodyDoc = {
  schema: apiBodySchemas.groupChange,
  examples: { 'A new name': { component_group: { name: 'Card payments' } } },
};

const changedComponent = {
  status: 200,
  text: 'The component as it is now.',
  schema: referToAnswer('Component'),
} as const;
const changedGroup = {
  status: 200,
  text: 'The group as it is now.',
  schema: referToAnswer('ComponentGroup'),
} as const;

/** The calls for components (F50, D264): those of `ApiComponentService`. */
export const apiComponentDocs: IApiResourceDoc = {
  name: 'Components',
  text: 'What can fail: the parts of your product that the page lists, each with a status.',
  calls: [
    {
      ...{ id: 'listComponents', method: 'get', path: '/components', scope: read },
      title: 'List the components',
      text: 'The components in the order of the page. Groups are among them, with `group` set to `true`, each before its own components.',
      parameters: apiListParameters.byPage,
      answer: {
        ...{ status: 200, text: 'The components.', schema: referToAnswers('Component') },
      },
    },
    {
      ...{ id: 'getComponent', method: 'get', path: '/components/{component_id}', scope: read },
      title: 'Get a component',
      text: 'One component, or one group in the shape of a component.',
      parameters: componentId,
      answer: { status: 200, text: 'The component.', schema: referToAnswer('Component') },
    },
    {
      ...{ id: 'createComponent', method: 'post', path: '/components', scope: write },
      title: 'Add a component',
      text: 'It is on the page about a minute later. Without a status it is `operational`.',
      body: {
        schema: apiBodySchemas.newComponent,
        examples: {
          'A component': {
            component: { name: 'Search', description: 'Finds payments', status: 'operational' },
          },
        },
      },
      answer: { status: 201, text: 'The new component.', schema: referToAnswer('Component') },
    },
    {
      ...{ id: 'updateComponent', method: 'patch', path: '/components/{component_id}' },
      ...{ scope: write, title: 'Change a component' },
      text: 'Changes what you send, and nothing else. This is how a script sets a status.',
      parameters: componentId,
      body: componentChange,
      answer: changedComponent,
    },
    {
      ...{ id: 'replaceComponent', method: 'put', path: '/components/{component_id}' },
      ...{ scope: write, title: 'Change a component, with PUT' },
      text: 'Does the same as `PATCH`: what you leave out stays as it is.',
      parameters: componentId,
      body: componentChange,
      answer: changedComponent,
    },
    {
      ...{ id: 'deleteComponent', method: 'delete', path: '/components/{component_id}' },
      ...{ scope: write, title: 'Delete a component' },
      text: 'Takes it off the page. Past incidents keep its name.',
      parameters: componentId,
      answer: { status: 204, text: 'It is gone. The answer has no body.' },
    },
  ],
};

/** The calls for groups of components (F50, D264): those of `ApiComponentGroupService`. */
export const apiGroupDocs: IApiResourceDoc = {
  name: 'Component groups',
  text: 'Components that stand together on the page, under one name.',
  calls: [
    {
      ...{ id: 'listComponentGroups', method: 'get', path: '/component-groups', scope: read },
      title: 'List the groups',
      text: 'The groups in the order of the page, each with the ids of its components.',
      parameters: apiListParameters.byPage,
      answer: { status: 200, text: 'The groups.', schema: referToAnswers('ComponentGroup') },
    },
    {
      ...{ id: 'getComponentGroup', method: 'get', path: '/component-groups/{group_id}' },
      ...{ scope: read, title: 'Get a group' },
      text: 'One group, with the ids of its components.',
      parameters: groupId,
      answer: { status: 200, text: 'The group.', schema: referToAnswer('ComponentGroup') },
    },
    {
      ...{ id: 'createComponentGroup', method: 'post', path: '/component-groups', scope: write },
      title: 'Add a group',
      text: 'Puts components under one name. The list may be empty.',
      body: {
        schema: apiBodySchemas.newGroup,
        examples: {
          'A group': {
            description: 'Everything about paying',
            component_group: { name: 'Payments', components: ['COMPONENT_ID'] },
          },
        },
      },
      answer: { status: 201, text: 'The new group.', schema: referToAnswer('ComponentGroup') },
    },
    {
      ...{ id: 'updateComponentGroup', method: 'patch', path: '/component-groups/{group_id}' },
      ...{ scope: write, title: 'Change a group' },
      text: 'Changes what you send, and nothing else.',
      parameters: groupId,
      body: groupChange,
      answer: changedGroup,
    },
    {
      ...{ id: 'replaceComponentGroup', method: 'put', path: '/component-groups/{group_id}' },
      ...{ scope: write, title: 'Change a group, with PUT' },
      text: 'Does the same as `PATCH`: what you leave out stays as it is.',
      parameters: groupId,
      body: groupChange,
      answer: changedGroup,
    },
    {
      ...{ id: 'deleteComponentGroup', method: 'delete', path: '/component-groups/{group_id}' },
      ...{ scope: write, title: 'Delete a group' },
      text: 'Its components stay on the page, without a group.',
      parameters: groupId,
      answer: {
        ...{ status: 200, text: 'The group as it was.' },
        schema: referToAnswer('DeletedComponentGroup'),
      },
    },
  ],
};
