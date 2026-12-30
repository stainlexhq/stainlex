import type { ApiKeyScope } from '../enums/api-key-scope.enum.js';

/** An API key that an owner wants (F50, design part 3 §12). */
export interface INewApiKey {
  /** What it is for. */
  name: string;
  /** What it may do. */
  scope: ApiKeyScope;
  /** In how many days it ends, one of `apiKeyRules.lifetimesInDays`. */
  lifetimeDays: number;
}
