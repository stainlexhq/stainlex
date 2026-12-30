import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiBodyDoc, IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { referToAnswer, referToAnswers } from './api-answer-schemas.constant.js';
import { apiBodySchemas } from './api-body-schemas.constant.js';
import { apiListParameters, describeIdParameter } from './api-parameter-docs.constant.js';

const { read, write } = RouteScope;

const linkedPageId: readonly IOpenApiParameter[] = [
  describeIdParameter('linked_page_id', 'The id of the page, from the list of the status hub.'),
];

const change: IApiBodyDoc = {
  schema: apiBodySchemas.linkedPageChange,
  examples: { 'Another group': { linked_page: { group: 'Move money' } } },
};
const changed = {
  status: 200,
  text: 'The page as it is on the list now.',
  schema: referToAnswer('LinkedPage'),
} as const;

/** The calls for the status hub (F50, hub design H3.4): those of `ApiLinkedPageService`. */
export const apiLinkedPageDocs: IApiResourceDoc = {
  name: 'Status hub',
  text: 'Other status pages that yours lists, each with its state. Statuspage has no such calls.',
  calls: [
    {
      ...{ id: 'listLinkedPages', method: 'get', path: '/linked-pages', scope: read },
      title: 'List the status pages',
      text: 'The pages of the status hub in their order, with what readers see of each.',
      parameters: apiListParameters.byPage,
      answer: { status: 200, text: 'The pages.', schema: referToAnswers('LinkedPage') },
    },
    {
      ...{ id: 'getLinkedPage', method: 'get', path: '/linked-pages/{linked_page_id}' },
      ...{ scope: read, title: 'Get a status page' },
      text: 'One page of the status hub.',
      parameters: linkedPageId,
      answer: { status: 200, text: 'The page.', schema: referToAnswer('LinkedPage') },
    },
    {
      ...{ id: 'previewLinkedPages', method: 'post', path: '/linked-pages/preview', scope: write },
      title: 'Look status pages up',
      text: 'Reads the name and the state of 30 addresses at most, and saves nothing. It needs a key that may write, because your server calls the addresses. One look-up runs at a time: another call meanwhile gets a 429.',
      body: {
        schema: apiBodySchemas.linkedPageLookUp,
        examples: { 'Two addresses': { addresses: ['status.example.com', 'health.example.com'] } },
      },
      answer: {
        ...{ status: 200, text: 'What came of each address.' },
        schema: referToAnswer('LinkedPageLookUp'),
      },
    },
    {
      ...{ id: 'createLinkedPage', method: 'post', path: '/linked-pages', scope: write },
      title: 'Add a status page',
      text: 'The page is read first: its own name is taken unless you send one, and its state is on your page in about a minute. A page that gives no state answers 422, unless you send `is_read` as `false`: then it is a link. One look-up runs at a time: another call meanwhile gets a 429.',
      body: {
        schema: apiBodySchemas.newLinkedPage,
        examples: {
          'A page in a group': {
            linked_page: { url: 'payments-status.example.com', group: 'Take payments' },
          },
        },
      },
      answer: { status: 201, text: 'The new page.', schema: referToAnswer('LinkedPage') },
    },
    {
      ...{ id: 'updateLinkedPage', method: 'patch', path: '/linked-pages/{linked_page_id}' },
      ...{ scope: write, title: 'Change a status page' },
      text: 'Changes what you send, and nothing else. After another address the state is `unknown` until it is read, which takes up to a minute.',
      parameters: linkedPageId,
      body: change,
      answer: changed,
    },
    {
      ...{ id: 'replaceLinkedPage', method: 'put', path: '/linked-pages/{linked_page_id}' },
      ...{ scope: write, title: 'Change a status page, with PUT' },
      text: 'Does the same as `PATCH`: what you leave out stays as it is.',
      parameters: linkedPageId,
      body: change,
      answer: changed,
    },
    {
      ...{ id: 'deleteLinkedPage', method: 'delete', path: '/linked-pages/{linked_page_id}' },
      ...{ scope: write, title: 'Remove a status page' },
      text: 'Takes it off the list. The page itself is not touched.',
      parameters: linkedPageId,
      answer: { status: 204, text: 'It is gone. The answer has no body.' },
    },
  ],
};
