/**
 * The headers that no input of an endpoint tool sets (F31, M9 task 770): those of the credentials, which the server's API
 * client sends, and those by which some servers take another method, path or host than the ones that are sent
 * (`endpoint-request-guard.ts` refuses a request with one). An underscore counts as a hyphen, as many servers read it.
 */
export const withheldHeaderPattern =
  /^(?:(?:proxy-)?authorization|cookie|host|(?:x-)?http-method(?:-override)?|x-method(?:-override)?|x-original-(?:url|uri|method|host|path)|x-rewrite-.*|x-forwarded-(?:uri|url|path|prefix|method|host))$/u;
