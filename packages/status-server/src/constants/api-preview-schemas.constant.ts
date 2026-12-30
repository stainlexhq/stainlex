import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { describeText, describeWhole } from '../services/describe-api-shape.function.js';

const previewFile = describeWhole('One file of the page.', {
  key: describeText('Its place in the public store.', 'index.html'),
  content_type: describeText('The media type readers get it with.', 'text/html; charset=utf-8'),
  encoding: {
    type: 'string',
    enum: ['utf-8', 'base64'],
    description: 'How `content` is written: as itself, or in Base64 for an image.',
    examples: ['utf-8'],
  },
  content: describeText('What is in it.', '<!doctype html>'),
});

const pagePreview = describeWhole('The page as it would be published now.', {
  page_id: describeText('The page.', 'PAGE_ID'),
  generator: describeText('The version of stainlex that drew it.', '0.5.0'),
  model: {
    type: 'object',
    description:
      'Everything the page shows, in the form of the public file `site/<hash>.json`, with its own `schemaVersion`.',
    additionalProperties: true,
    examples: [{ schemaVersion: 1 }],
  },
  files: {
    type: 'array',
    description: 'Every file, in the order of their keys; empty with `files=false`.',
    items: { $ref: '#/components/schemas/PreviewFile' },
  },
  missing_keys: {
    type: 'array',
    description: 'The images and old pages that could not be read from the public store.',
    items: { type: 'string' },
    examples: [[]],
  },
});

/** The shapes of `GET P/preview`, by name (F50, X-6): those of `IApiPreview` and `IApiPreviewFile`. */
export const apiPreviewSchemas = {
  PagePreview: pagePreview,
  PreviewFile: previewFile,
} satisfies Readonly<Record<string, IOpenApiSchema>>;
