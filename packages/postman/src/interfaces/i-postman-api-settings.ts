/**
 * Where a `PostmanApiClient` talks and who it speaks as (F49 task 1410).
 */
export interface IPostmanApiSettings {
  /** The API base URL, from `--api-url`. */
  baseUrl: string;
  /** The user's Postman API key, read from the environment variable `--api-key-env` names. Never logged or written. */
  apiKey: string;
}
