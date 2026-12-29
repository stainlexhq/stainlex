/** From which moment on the spans of one component are worked out again (F50, design part 2 §8.4). */
export interface IRecordStart {
  /** The component. */
  readonly componentId: string;
  /** The moment, in milliseconds since 1970. */
  readonly startMs: number;
}
