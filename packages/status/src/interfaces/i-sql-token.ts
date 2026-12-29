/** One piece of an SQL text, without white space and comments (F50, design part 1 §4.2). */
export interface ISqlToken {
  /** A bare word, a quoted name, a text value, or any other single character. */
  readonly kind: 'word' | 'quoted' | 'text' | 'other';
  /** The piece as written, its quotes included. */
  readonly text: string;
}
