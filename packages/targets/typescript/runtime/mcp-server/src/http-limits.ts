import { runLimitSeconds } from './code-limits';

/** What one HTTP request may use. */
export const httpLimits = {
  /** How many bytes its headers may have. */
  headerBytes: 16 * 1024,
  /** How long its headers may take to arrive, in milliseconds. */
  headerMilliseconds: 10_000,
  /** How long all of it may take to arrive. */
  arrivalMilliseconds: 30_000,
  /** How often the server looks for requests that took longer. */
  checkMilliseconds: 5000,
  /** How many bytes its body may have. */
  bodyBytes: 4 * 1024 * 1024,
  /** How long its answer may take: a run of code, with some room around it. */
  answerMilliseconds: (runLimitSeconds + 30) * 1000,
  /** How long the requests that still run may take once the server is told to stop. */
  stopMilliseconds: 25_000,
  /** How many characters of its path are logged. */
  loggedPathCharacters: 200,
};
