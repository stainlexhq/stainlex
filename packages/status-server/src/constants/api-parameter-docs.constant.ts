import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { apiRules } from './api-rules.constant.js';

/**
 * Describes the id in the path of a call.
 *
 * @param name - its name, such as `component_id`.
 * @param description - what it names, and where to find it.
 * @returns the parameter. Its example is its name in capitals, for the reader to replace.
 */
export function describeIdParameter(name: string, description: string): IOpenApiParameter {
  return {
    ...{ name, in: 'path', required: true, description, schema: { type: 'string' } },
    example: name.toUpperCase(),
  };
}

const page: IOpenApiParameter = {
  ...{ name: 'page', in: 'query', description: 'Which part of the list, from 1.' },
  schema: { type: 'integer', minimum: 1, default: 1 },
};

/** @returns the size of one part of a list, which has two names, as at Statuspage. */
function describeSize(name: 'per_page' | 'limit'): IOpenApiParameter {
  const { maxListEntries: most } = apiRules;
  return {
    ...{ name, in: 'query' },
    description: `How many entries at once, ${String(most)} at most.`,
    schema: { type: 'integer', minimum: 1, maximum: most, default: most },
  };
}

/** What the lists take after the `?` (F50, appendix §D). */
export const apiListParameters: Readonly<
  Record<'byPage' | 'bySearch', readonly IOpenApiParameter[]>
> = {
  byPage: [page, describeSize('per_page')],
  bySearch: [
    {
      ...{ name: 'q', in: 'query' },
      description: 'Only those with this text in their name, their state or an update.',
      schema: { type: 'string' },
    },
    page,
    describeSize('limit'),
  ],
};
