/** What `stainlex postman setup` did (design §2.5). A refusal is a `PostmanConverterSetupFailedException` instead. */
export interface IPostmanConverterSetupOutcome {
  /** The directory the converter is installed in, absolute. */
  readonly converterDirectory: string;
  /** The registry announced before `npm ci`, without credentials; `null` when nothing was fetched. */
  readonly registryUrl: string | null;
  /** Whether the marker already matched the pinned lock, so nothing was run or written. */
  readonly isAlreadySetUp: boolean;
}
