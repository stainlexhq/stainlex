import { ComponentStatus } from '@stainlex/status';

import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { describeText as text, describeWhole } from '../services/describe-api-shape.function.js';

const time = (description: string): IOpenApiSchema => ({
  ...{ type: 'string', format: 'date-time', description, examples: ['2027-01-10T22:00:00.000Z'] },
});
const optionalText = (description: string, example: string | null): IOpenApiSchema => ({
  ...{ type: ['string', 'null'], description, examples: [example] },
});

/** The state of another status page, in the words of `/api/v2`. */
const linkedStatus: IOpenApiSchema = {
  type: ['string', 'null'],
  enum: [...Object.values(ComponentStatus), 'open_incident', 'unknown', null],
  examples: [ComponentStatus.operational],
};

const foundPage = describeWhole('What a look-up found of one address.', {
  address: text(
    'The address that you sent, brought to `https` and a host.',
    'https://status.example.com',
  ),
  url: optionalText(
    'The address that would be saved: where the one you sent leads to. `null` for what is no address.',
    'https://status.example.com',
  ),
  name: text('What the page calls itself, or its host.', 'Payments API'),
  status: { ...linkedStatus, description: 'Its state now; `null` when it gives none.' },
  problem: optionalText('Why it gives no state.', null),
  refusal: optionalText('Why it cannot be added at all; `null` when it can.', null),
});

/** The shapes of the answers about the status hub, by name (F50, hub design H3.4): those of `IApiLinkedPage`. */
export const apiLinkedPageSchemas = {
  LinkedPage: describeWhole('Another status page on the list of this one.', {
    id: text('Its id.', 'LINKED_PAGE_ID'),
    page_id: text('The page whose list it is on.', 'PAGE_ID'),
    name: text('What readers see.', 'Payments API'),
    url: text('Where readers go, and what is read once a minute.', 'https://status.example.com'),
    group: optionalText('The word it stands under; `null` for none.', 'Take payments'),
    position: {
      type: 'integer',
      description:
        'Its place in the whole list, from 0. A group stands where its first page stands.',
      examples: [0],
    },
    is_read: {
      type: 'boolean',
      description: 'Whether its state is read and shown. `false` makes it a link.',
      examples: [true],
    },
    status: {
      ...linkedStatus,
      description:
        'What readers see of its state. `unknown` after five minutes without an answer; `null` for a link.',
    },
    since: {
      ...{ type: ['string', 'null'], format: 'date-time', examples: ['2027-01-10T22:00:00.000Z'] },
      description: 'Since when it has this state; for `unknown` when it last gave one.',
    },
    problem: optionalText('Why the last read gave no state.', null),
    created_at: time('When it was added.'),
    updated_at: time('When its own fields were last changed.'),
  }),
  LinkedPageLookUp: describeWhole('What a look-up found.', {
    linked_pages: {
      type: 'array',
      description: 'What came of each address, in their order.',
      items: { $ref: '#/components/schemas/FoundLinkedPage' },
    },
  }),
  FoundLinkedPage: foundPage,
} satisfies Readonly<Record<string, IOpenApiSchema>>;
