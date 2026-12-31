/** The service that a page is imported from (F50, task 1906). What an import keeps of it is this word. */
export enum ImportSource {
  /** Atlassian Statuspage. */
  statuspage = 'statuspage',
  /** Instatus. Until task 1908 nothing reads it. */
  instatus = 'instatus',
}
