import type { IReadMoment } from './i-read-moment.js';
import type { IWindowProblem } from './i-window-problem.js';
import type { IWindowQuestion } from './i-window-question.js';

/** What `TypedWindowService` made of one typed date and time: a moment, a question or a problem, and never a guess (F50). */
export type TypedMomentReading = IReadMoment | IWindowQuestion | IWindowProblem;
