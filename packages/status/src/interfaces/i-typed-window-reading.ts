import type { IReadWindow } from './i-read-window.js';
import type { IWindowProblem } from './i-window-problem.js';
import type { IWindowQuestion } from './i-window-question.js';

/** What `TypedWindowService` made of a typed window: a window, a question or a problem, and never a guess (F50). */
export type TypedWindowReading = IReadWindow | IWindowQuestion | IWindowProblem;
