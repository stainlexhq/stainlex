/** How a command sends its request body: the runtime's body kinds (M10 design §3.2). */
export enum CliBodyKind {
  /** The method takes no body. */
  emptyBody = 'emptyBody',
  /** `application/json`, or a `+json` type. */
  applicationJson = 'applicationJson',
  /** `multipart/form-data`. */
  multipartFormEncoded = 'multipartFormEncoded',
  /** `application/x-www-form-urlencoded`. */
  formUrlEncoded = 'formUrlEncoded',
  /** `application/octet-stream`: one file, sent as it is. */
  applicationOctetStream = 'applicationOctetStream',
}
