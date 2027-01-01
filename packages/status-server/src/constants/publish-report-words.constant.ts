/** The titles of the messages about what a publishing pass has found (F50, design part 1 §5.1). */
export const publishReportWords = {
  /** By the code of what was found. */
  titles: new Map<string, string>([
    ['Status/ForeignFile', 'Somebody else changed files of the status page'],
    ['Status/PublishContended', 'Somebody else publishes the status page too'],
    ['Status/EmergencyTakenIn', 'The status page was changed without the admin'],
  ]),
  /** For anything else. */
  title: 'Look at this: publishing the page',
} as const;
