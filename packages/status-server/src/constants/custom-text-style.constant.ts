/** The team's own CSS and HTML on the settings screen (F50, tasks 1781 and 1782); a part of `adminStyle`. */
export const customTextStyle = `/* Code that somebody writes or copies. A long line scrolls, so that a line stays a line. */
.code-input, .code-text { font-family: var(--status-font-mono); line-height: 1.6; tab-size: 2; white-space: pre; overflow: auto; }
.code-text { max-height: 15rem; margin: var(--status-space-2) 0 0; padding: var(--status-space-3); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-inset); font-size: var(--status-size-figure); }
.custom-texts { grid-template-columns: minmax(0, 1fr); }
.custom-texts > .hint { margin-top: 0; }
.custom-texts summary { font-size: var(--status-size-small); }
.custom-texts code { display: inline-block; margin-right: var(--status-space-1); color: var(--status-text); font-family: var(--status-font-mono); font-size: var(--status-size-figure); }`;
