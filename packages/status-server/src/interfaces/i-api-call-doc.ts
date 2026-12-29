import type { IApiKeyCaller } from './i-api-key-caller.js';
import type { IJsonObject } from './i-json-value.js';
import type { IOpenApiParameter, IOpenApiSchema, OpenApiMethod } from './i-open-api-document.js';

/** What a call sends, as somebody describes it. */
export interface IApiBodyDoc {
  /** The object of the body. */
  schema: IOpenApiSchema;
  /** Bodies that the API takes, but for the ids in capitals, by what they show. */
  examples: Readonly<Record<string, IJsonObject>>;
  /** Whether the call works without one. */
  isOptional?: boolean;
}

/** One call of the API, as somebody describes it; `buildApiDocument` adds what all of them share (F50, D264). */
export interface IApiCallDoc {
  /** Its name in an SDK, such as `listComponents`. */
  id: string;
  /** Its method. */
  method: OpenApiMethod;
  /** Its path after the page, such as `/components/{component_id}`. */
  path: string;
  /** The least scope a key needs. */
  scope: IApiKeyCaller['scope'];
  /** What it does, in a few words. */
  title: string;
  /** The rest, in Markdown: sentences and `code`, nothing else. */
  text: string;
  /** What it takes in the path and after the `?`. */
  parameters?: readonly IOpenApiParameter[];
  /** What it sends. */
  body?: IApiBodyDoc;
  /** What it answers when it did its work. */
  answer: {
    /** The status. */
    status: 200 | 201 | 204;
    /** What comes back, in a sentence. */
    text: string;
    /** Its shape; nothing for an answer without a body. */
    schema?: IOpenApiSchema;
  };
  /** The statuses that say no which only a call with a body has otherwise. */
  otherRefusals?: readonly number[];
}

/** The calls for one kind of thing. */
export interface IApiResourceDoc {
  /** The heading. */
  name: string;
  /** What the thing is. */
  text: string;
  /** Its calls, in the order people need them. */
  calls: readonly IApiCallDoc[];
}
