/** How long a call waits for a place, in milliseconds. */
const defaultWaitMilliseconds = 10_000;

/** How many calls may wait, for each place there is. */
const waitingPerPlace = 4;

/** Gives a place back. */
export type LeavePlace = () => void;

/** Waits for a place to run code in; gives nothing when none came free in time, or the call was cancelled. */
export type TakePlace = (signal: AbortSignal) => Promise<LeavePlace | undefined>;

/** A call that waits. */
interface WaitingCall {
  caller: string | undefined;
  /** Ends the wait, with a place or without. */
  settle: (leave: LeavePlace | undefined) => void;
}

/**
 * The places in which submitted code runs. There is a fixed number, because each run is a process of its own that can
 * keep a processor busy and fill hundreds of megabytes. The tools for each method have places of their own, because each
 * of their calls can keep a long answer in memory.
 *
 * Over HTTP the places are shared between callers: one caller never has the last place, unless there is only one, and a
 * place that comes free goes to the caller who has the fewest.
 */
export class CodeRunPlaces {
  /** Who runs code now, once for each run. */
  private readonly running: Array<string | undefined> = [];
  /** In the order they came. */
  private readonly waiting: WaitingCall[] = [];

  /**
   * @param placeCount how many programs run at once.
   * @param waitMilliseconds how long a call waits. A test can give its own.
   */
  constructor(
    private readonly placeCount: number,
    private readonly waitMilliseconds: number = defaultWaitMilliseconds,
  ) {}

  /**
   * Waits for a place.
   *
   * @param caller tells HTTP callers apart; left out for the one client of stdio, who may have every place.
   * @param signal aborted when nobody waits for the call any more.
   */
  take(caller: string | undefined, signal: AbortSignal): Promise<LeavePlace | undefined> {
    if (signal.aborted) {
      return Promise.resolve(undefined);
    }
    if (this.mayRun(caller)) {
      return Promise.resolve(this.occupy(caller));
    }
    if (this.waiting.length >= this.placeCount * waitingPerPlace && !this.makeRoom(caller)) {
      return Promise.resolve(undefined);
    }
    return this.wait(caller, signal);
  }

  private mayRun(caller: string | undefined): boolean {
    const isShared = caller !== undefined && this.placeCount > 1;
    return (
      this.running.length < this.placeCount && (!isShared || this.countRunning(caller) < this.placeCount - 1)
    );
  }

  private countRunning(caller: string | undefined): number {
    return this.running.filter((other) => other === caller).length;
  }

  private occupy(caller: string | undefined): LeavePlace {
    this.running.push(caller);
    let hasLeft = false;
    return () => {
      if (!hasLeft) {
        hasLeft = true;
        this.running.splice(this.running.indexOf(caller), 1);
        this.admitNext();
      }
    };
  }

  private wait(caller: string | undefined, signal: AbortSignal): Promise<LeavePlace | undefined> {
    return new Promise((resolve) => {
      const giveUp = (): void => {
        call.settle(undefined);
      };
      const timer = setTimeout(giveUp, this.waitMilliseconds);
      const call: WaitingCall = {
        caller,
        settle: (leave) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', giveUp);
          this.waiting.splice(this.waiting.indexOf(call), 1);
          resolve(leave);
        },
      };
      signal.addEventListener('abort', giveUp, { once: true });
      this.waiting.push(call);
    });
  }

  /** Gives the place that came free to the caller who has the fewest, and among those to the call that came first. */
  private admitNext(): void {
    const [next] = this.waiting
      .filter(({ caller }) => this.mayRun(caller))
      .sort((one, other) => this.countRunning(one.caller) - this.countRunning(other.caller));
    next?.settle(this.occupy(next.caller));
  }

  /** Ends the last wait of the caller who has the most, when that is more than a new caller would then have. */
  private makeRoom(newCaller: string | undefined): boolean {
    const countWaiting = (caller: string | undefined): number =>
      this.waiting.filter((call) => call.caller === caller).length;
    const last = this.waiting.reduceRight<WaitingCall | undefined>(
      (most, call) =>
        most === undefined || countWaiting(call.caller) > countWaiting(most.caller) ? call : most,
      undefined,
    );
    if (last === undefined || countWaiting(last.caller) <= countWaiting(newCaller) + 1) {
      return false;
    }
    last.settle(undefined);
    return true;
  }
}
