/** What a CLI's Homebrew cask says of it, from `targets.cli.publish.homebrew` (F39, M10 task 820). */
export interface ICliHomebrewModel {
  /** `homepage`, else the API's documentation, else the CLI's repository; `null` when none is known. */
  homepage: string | null;
  /** `description`, or `null` for the publisher's own sentence. */
  description: string | null;
}
