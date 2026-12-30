import type { IApiKeyCaller } from './i-api-key-caller.js';
import type { JsonValue } from './i-json-value.js';

/** A schema of an OpenAPI 3.1 document, with the keywords that the document of our API uses (F50, D264). */
export interface IOpenApiSchema {
  /** The address of a schema that has a name, such as `#/components/schemas/Component`. */
  $ref?: string;
  /** What kind of value it is; with `null` beside it when it can be missing. */
  type?: string | readonly string[];
  /** What it is, in Markdown. */
  description?: string;
  /** `date` or `date-time`. */
  format?: string;
  /** The words it can be. */
  enum?: ReadonlyArray<string | null>;
  /** The most characters of a text. */
  maxLength?: number;
  /** The least number. */
  minimum?: number;
  /** The most. */
  maximum?: number;
  /** What it is when nothing is said. */
  default?: string | number | boolean;
  /** One value it can have. */
  examples?: readonly JsonValue[];
  /** What each entry of a list is. */
  items?: IOpenApiSchema;
  /** The keys of an object. */
  properties?: Readonly<Record<string, IOpenApiSchema>>;
  /** The keys that are always there. */
  required?: readonly string[];
  /** What stands under a key that is not listed. */
  additionalProperties?: IOpenApiSchema | boolean;
}

/** One value that a call takes beside its body. */
export interface IOpenApiParameter {
  /** Its name. */
  name: string;
  /** Where it stands. */
  in: 'path' | 'query' | 'header';
  /** Whether the call needs it. */
  required?: boolean;
  /** What it does. */
  description: string;
  /** What it can be. */
  schema: IOpenApiSchema;
  /** One value, as it stands in the example of the page. */
  example?: string | number;
}

/** A body in one format. */
export interface IOpenApiMedia {
  /** What it holds. */
  schema: IOpenApiSchema;
  /** Bodies that the API takes, or gives, by a short name. */
  examples: Readonly<Record<string, IOpenApiExample>>;
}

/** One example of a body. */
export interface IOpenApiExample {
  /** What it shows. */
  summary: string;
  /** The body. */
  value: JsonValue;
}

/** What a call can send. */
export interface IOpenApiRequestBody {
  /** Whether the call needs one. */
  required: boolean;
  /** The body, by its `Content-Type`. */
  content: Readonly<Record<string, IOpenApiMedia>>;
}

/** What a call answers for one status. */
export interface IOpenApiResponse {
  /** When that is. */
  description: string;
  /** The headers that come with it. */
  headers?: Readonly<Record<string, IOpenApiHeader>>;
  /** What it holds; nothing for an answer without a body. */
  content?: Readonly<Record<string, IOpenApiMedia>>;
}

/** A header of an answer. */
export interface IOpenApiHeader {
  /** What it says. */
  description: string;
  /** What it can be. */
  schema: IOpenApiSchema;
}

/** The address of a response that several calls share. */
export interface IOpenApiReference {
  /** Such as `#/components/responses/NotFound`. */
  $ref: string;
}

/** One call. */
export interface IOpenApiOperation {
  /** Its name in an SDK, and in the address of its part of the page. */
  operationId: string;
  /** Which part of the reference it is in. */
  tags: readonly string[];
  /** What it does, in a few words. */
  summary: string;
  /** The rest, in Markdown. */
  description: string;
  /** The least scope a key needs: `read`, `write` or `admin`. */
  'x-key-scope': IApiKeyCaller['scope'];
  /** What it takes beside the body. */
  parameters: readonly IOpenApiParameter[];
  /** What it can send. */
  requestBody?: IOpenApiRequestBody;
  /** What it answers, by status. */
  responses: Readonly<Record<string, IOpenApiResponse | IOpenApiReference>>;
}

/** The methods the API has, as OpenAPI writes them. */
export type OpenApiMethod = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** One part of the reference. */
export interface IOpenApiTag {
  /** Its heading. */
  name: string;
  /** What it is about. */
  description: string;
}

/** The OpenAPI 3.1 document of the status page's API (F50, D264). */
export interface IOpenApiDocument {
  /** The version of OpenAPI. */
  openapi: string;
  /** What the API is. */
  info: Readonly<Record<'title' | 'version' | 'description', string>>;
  /** Where it answers: a placeholder, since the document is the same for every page. */
  servers: ReadonlyArray<Readonly<Record<'url' | 'description', string>>>;
  /** That every call needs a key. */
  security: ReadonlyArray<Readonly<Record<string, readonly string[]>>>;
  /** The parts of the reference, in their order. */
  tags: readonly IOpenApiTag[];
  /** The calls, by path and method. */
  paths: Readonly<Record<string, Readonly<Partial<Record<OpenApiMethod, IOpenApiOperation>>>>>;
  /** What several calls share. */
  components: {
    /** How a key is sent. */
    securitySchemes: Readonly<Record<string, Readonly<Record<string, string>>>>;
    /** The shapes that have a name. */
    schemas: Readonly<Record<string, IOpenApiSchema>>;
    /** The answers that say no. */
    responses: Readonly<Record<string, IOpenApiResponse>>;
  };
}
