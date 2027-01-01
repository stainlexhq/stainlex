/**
 * How many people of imported lists are asked at once (F50, design part 3 §13): so many mails wait at most. 25,000 take about four
 * hours, an update of an incident waits some seconds behind them, and when the provider stops only these have to be asked anew.
 */
export const questionsAtOnce = 100;

/** What is in the note that somebody was asked, for whoever clears the private store up (F50, design part 3 §16.2). */
export const questionNoteText =
  'Somebody was asked to confirm the emails of this status page. Keep this file: it stops a restored backup from asking them again.\n';
