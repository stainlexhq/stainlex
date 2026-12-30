/**
 * Decides in which order the calls of runs that overlap are answered: one at a time, by a list of choices, so that a
 * spec can go through every order without a wait.
 */
export class CallOrder {
  /** How many calls could have been answered at each step taken. */
  readonly optionCounts: number[] = [];

  private isOver = false;

  private readonly held: Array<() => void> = [];

  /** @param choices - which of the held calls is answered at each step; the first one after the last choice. */
  constructor(private readonly choices: readonly number[]) {}

  private notifySettled: () => void = () => undefined;

  /**
   * Holds a call until it is its turn; one made after the runs have ended is not held.
   *
   * @returns once it may be answered.
   */
  hold(): Promise<void> {
    if (this.isOver) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.held.push(resolve);
      this.notifySettled();
    });
  }

  /**
   * Starts the runs one after another and answers their calls in the order chosen.
   *
   * @param runs - the runs, each with at most one call under way.
   * @returns once every run has ended; rejects as the first run that does.
   */
  async drive(runs: ReadonlyArray<() => Promise<void>>): Promise<void> {
    const endings: Array<Promise<void>> = [];
    for (const run of runs) {
      await this.settle(() => {
        endings.push(run().finally(() => this.notifySettled()));
      });
    }
    while (this.held.length > 0) {
      const choice = this.choices[this.optionCounts.length] ?? 0;
      this.optionCounts.push(this.held.length);
      const [answer] = this.held.splice(choice, 1);
      await this.settle(() => answer?.());
    }
    this.isOver = true;
    await Promise.all(endings);
  }

  /** Does something that lets one run go on, and waits until that run makes its next call or ends. */
  private async settle(act: () => void): Promise<void> {
    await new Promise<void>((resolve) => {
      this.notifySettled = resolve;
      act();
    });
  }
}

/**
 * Goes through every order in which the calls of a spec's runs can be answered.
 *
 * @param runInOrder - makes everything anew and drives the runs by the order given.
 * @returns how many orders there are.
 */
export async function forEachCallOrder(
  runInOrder: (order: CallOrder) => Promise<void>,
): Promise<number> {
  let choices: number[] | null = [];
  let orders = 0;
  while (choices !== null) {
    const order = new CallOrder(choices);
    await runInOrder(order);
    orders += 1;
    choices = findNextChoices(choices, order.optionCounts);
  }
  return orders;
}

/** The choices after these: the last step that has another option takes it; `null` when every order was tried. */
function findNextChoices(
  choices: readonly number[],
  optionCounts: readonly number[],
): number[] | null {
  const taken = optionCounts.map((_, step) => choices[step] ?? 0);
  const step = taken.findLastIndex((choice, index) => choice + 1 < (optionCounts[index] ?? 0));
  return step === -1 ? null : [...taken.slice(0, step), (taken[step] ?? 0) + 1];
}
