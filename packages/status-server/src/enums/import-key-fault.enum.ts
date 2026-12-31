/** Why an API key is not sent to a service (F50, task 1910). */
export enum ImportKeyFault {
  /** There is none. */
  missing = 'missing',
  /** It is no key: it has a space, a line break or another character that no key has. */
  unusable = 'unusable',
  /** It is a key of Instatus, and was given for another service. */
  ofInstatus = 'ofInstatus',
}
