/** What the form for the key of a service says. */
export interface IImportStartWords {
  title: string;
  /** What comes over. */
  note: string;
  key: string;
  /** How the key is made, and with which role. */
  keySteps: readonly string[];
  /** The way to the help of the service about its keys. */
  help: string;
  helpUrl: string;
  /** What somebody should know before anything is read; empty where the report says it early enough. */
  facts: readonly string[];
}

/** Every word of the import that is another one for each service (F50, task 1910). */
export interface IImportSourceWords {
  /** The service in the list of services: its whole name, and what one needs there. */
  service: { name: string; need: string };
  start: IImportStartWords;
  reading: {
    title: string;
    /** Why it takes a while. */
    slow: string;
  };
  /** When the account has several pages. */
  severalPages: string;
  /** What is said of an import that stopped while it was written. */
  stopped: { lacking: string; readAfresh: string };
  /** The heading of the preview. */
  title: (pageName: string) => string;
  /** The heading of what does not come over. */
  left: string;
  /** Once it is done. */
  done: { remaining: string; team: string; again: string; key: string };
  /** What could not be brought over after all. */
  problems: { imageNotGiven: string; notAColour: string; postmortemOfDowntime: string };
  /** Where a key is made, for a command that has none. */
  keyAdvice: string;
  /** How the incidents of the past come over. */
  history: string;
  /** What is said when nobody has answered the one question. */
  questionOpen: (count: number) => string;
}
