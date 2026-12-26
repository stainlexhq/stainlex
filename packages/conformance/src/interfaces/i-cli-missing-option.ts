/** Something a scenario asks for that a generated CLI has no option for. */
export interface ICliMissingOption {
  /** The build variant it holds for, or `undefined` for every one. */
  buildVariant?: string;
  /** Why the scenarios do not apply to the CLI. */
  reason: string;
  /** The ids of the scenarios that ask for it. */
  scenarioIds: readonly string[];
}
