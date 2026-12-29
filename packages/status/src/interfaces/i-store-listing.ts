import type { IListedFile } from './i-listed-file.js';
import type { IOpenPass } from './i-open-pass.js';

/** Everything in the public store at one moment (F50, design part 1 §5.1). */
export interface IStoreListing {
  /** Every file by its key. */
  files: ReadonlyMap<string, IListedFile>;
  /** The ids of the files in `emergency/` that have a name as stainlex gives it. */
  emergencyFileIds: string[];
  /** How many other files are there. They are left alone. */
  strayFileCount: number;
  /** The passes that have not ended, this writer's own among them. */
  openPasses: IOpenPass[];
}
