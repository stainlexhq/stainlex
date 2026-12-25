/**
 * How an SDKJSON security scheme attaches its credential (`security_schemes[].type`, F45, D172).
 *
 * @remarks
 * Stainless's names, written fresh from appendix 1 §D; docs-ui renders each scheme it is given
 * (docs-platform `packages/docs-ui/src/spec.ts:5,137@5ae2b1f`). Which name Stainless gives each OpenAPI
 * scheme is UNCONFIRMED: stainlex maps an API key by where it is sent (`header` or `query`).
 */
export enum SdkJsonSecuritySchemeType {
  /** An HTTP bearer token, or an OAuth 2 token sent as one. */
  bearer = 'bearer',
  /** An API key sent in the query. */
  query = 'query',
  /** An API key sent in a header or a cookie. */
  header = 'header',
  /** An OAuth 2 flow. */
  oauth2 = 'oauth2',
  /** HTTP basic credentials. */
  basic = 'basic',
  /** HTTP digest credentials. */
  digest = 'digest',
}
