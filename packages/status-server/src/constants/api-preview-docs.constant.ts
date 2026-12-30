import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import { referToAnswer } from './api-answer-schemas.constant.js';

/** The call that draws the page (F50, X-6): that of `ApiPreviewService`. */
export const apiPreviewDocs: IApiResourceDoc = {
  name: 'The whole page',
  text: 'What readers would get if the page were published now.',
  calls: [
    {
      ...{ id: 'previewPage', method: 'get', path: '/preview', scope: RouteScope.read },
      title: 'Preview the page',
      text: 'Gives every file of the page as it would be published now, and publishes nothing. `stainlex status preview` writes them to a folder. A large page takes some seconds, and one is drawn at a time: another call meanwhile gets a 429. With `files=false` nothing is drawn, and only `model` comes back. It answers 422 when `status.yml` has no `publicUrl` that can be used. Statuspage has no such call.',
      parameters: [
        {
          ...{ name: 'files', in: 'query', schema: { type: 'boolean', default: true } },
          description: 'Whether to draw the files. Without them the answer is small and fast.',
        },
      ],
      answer: {
        ...{ status: 200, text: 'The page as it would be published now.' },
        schema: referToAnswer('PagePreview'),
      },
      otherRefusals: [422],
    },
  ],
};
