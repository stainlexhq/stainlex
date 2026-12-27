/**
 * The headers that no input of an endpoint tool sets (F31, M9 task 770): those of the credentials, which the server's API
 * client sends, and those by which some servers take another method, path, host or sender than the ones that are sent
 * (`request-rules.ts` of the server, which refuses a request with one). An underscore counts as a hyphen, as many servers
 * read it.
 */
export const withheldHeaderPattern =
  /^(?:(?:proxy-)?authorization|cookie|host|(?:x-)?forwarded.*|x-real-ip|x-(?:http-)?method(?:-override)?|http-method(?:-override)?|x-original-.*|x-rewrite-.*)$/u;

/** The query parameters and form fields that no input sets, as some servers take the HTTP method from them. */
export const withheldFieldPattern = /^_(?:http_?)?method$/iu;
