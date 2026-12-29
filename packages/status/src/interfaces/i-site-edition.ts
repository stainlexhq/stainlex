/** What the publishing pass knows about the model it makes (F50, design part 1 §5.1). */
export interface ISiteEdition {
  /** The number of the pass, higher than any before: `resolveNextSerial` gives it. */
  serial: number;
  /** When the page last changed; the same for two passes between which it did not. */
  changedAtMs: number;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** The ids of the files the pass found in `emergency/`; without a store, none. */
  emergencyFileIds: readonly string[];
}
