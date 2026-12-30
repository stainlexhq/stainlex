import {
  type IStepWorld,
  type IWriterStance,
  type SteppedWriter,
  toTextKey,
} from './stepped-writer.spec-support.js';

/** What a search found out. */
export interface IOrderCount {
  /** How many orders there are in which both publishers get to their end. */
  orders: number;
  /** How many different moments these orders have. */
  moments: number;
  /** How many different stores a later pass had to put right, after one publisher or both died. */
  deaths: number;
}

/** One thing that can happen next: a step of a writer, or the person's write. */
export type Move = 'first' | 'second' | 'person';

/** Two writers at one moment, whom a search takes from move to move. */
export interface IOrderWorld {
  /** Lets both begin. */
  begin(): Promise<void>;
  /** @returns all that can happen next. */
  listMoves(): Move[];
  /** Makes a move, and looks at what readers see. */
  move(move: Move): Promise<void>;
  /** @returns the world as it is, in which nobody can move any more but by {@link fork}. */
  freeze(): IOrderWorld;
  /**
   * Makes a move in a world of its own, without the code of the writers: with what they were seen to do before.
   *
   * @returns that world; `null` when this turn of the writer was never seen, so that it has to be run.
   */
  fork(move: Move): Promise<IOrderWorld | null>;
  /**
   * Describes the moment. From two moments with the same description everything goes on in the same way, whatever happened
   * before, so only one of them is followed.
   */
  describe(): string;
  /** Expects that both left the page right. */
  expectGoodEnd(): void;
  /** Lets every writer that is not at its end die now, and expects that the next one puts the page right. */
  expectMendedAfterDeath(knownDeaths: Set<string>): Promise<void>;
}

/** A move from a moment that was looked at, to one that perhaps was not. */
interface IOpenWay {
  /** All moves from the beginning, this one included. */
  moves: readonly Move[];
  move: Move;
  /** The moment before the move, and the world then. */
  from: string;
  world: IOrderWorld;
}

/**
 * Knows how writers went on after a step, so that a turn is run once and not in each of the thousands of orders it is in.
 *
 * A writer sees nothing but its answers. So what it does next follows from what it had seen, the step, the answer and its own
 * surroundings: which writer it is, its database and the time.
 */
export class KnownTurns {
  private readonly stances = new Map<string, IWriterStance>();

  /** Lets a writer take a step, and notes where it stands then. */
  async run(writer: SteppedWriter, surroundings: string): Promise<void> {
    const before = writer.stance;
    await writer.step();
    this.stances.set(toTurnKey(before, surroundings, writer.lastAnswer), writer.stance);
  }

  /** @returns where a writer stands after its next step in a world, which is changed; `null` when nobody has seen that. */
  async take(
    before: IWriterStance,
    surroundings: string,
    world: IStepWorld,
  ): Promise<IWriterStance | null> {
    const answer = await before.act(world);
    const stance = this.stances.get(toTurnKey(before, surroundings, answer)) ?? null;
    for (const act of stance?.unasked ?? []) await act(world);
    return stance;
  }
}

function toTurnKey(
  { historyKey, nextStep }: IWriterStance,
  surroundings: string,
  answer: string,
): string {
  return toTextKey(JSON.stringify([historyKey, nextStep, surroundings, answer]));
}

/** A moment that was looked at for the first time. */
interface IArrival {
  moment: string;
  /** Where the first of its ways is among the open ones. */
  openIndex: number;
}

/** Follows every order of one scene. */
export class OrderSearch {
  /** What the moves from a moment lead to. A moment is kept as a key, since there are a hundred thousand of them. */
  private readonly nextMoments = new Map<string, string[]>();

  private readonly knownDeaths = new Set<string>();

  private readonly knownCounts = new Map<string, number>();

  private readonly openWays: IOpenWay[] = [];

  private firstMoment = '';

  /** @param createWorld - makes the two writers anew, on a copy of the beginning. */
  constructor(private readonly createWorld: () => IOrderWorld) {}

  /** Runs until no way is left. */
  async run(): Promise<IOrderCount> {
    await this.runFrom([], null);
    for (let way = this.openWays.pop(); way !== undefined; way = this.openWays.pop()) {
      const { from, move, moves, world } = way;
      try {
        const next = await world.fork(move);
        if (next === null) await this.runFrom(moves, from);
        else await this.arrive(next, moves, from);
      } catch (error) {
        throw new Error(`After: ${moves.join(', ')}`, { cause: error });
      }
    }
    return {
      orders: this.countOrders(this.firstMoment),
      moments: this.nextMoments.size,
      deaths: this.knownDeaths.size,
    };
  }

  /**
   * Runs the code of the writers from the beginning, and then on to an end or to a moment that was looked at before. The other ways
   * are left for later: most of them need no code, as its turns are known by then.
   */
  private async runFrom(before: readonly Move[], from: string | null): Promise<void> {
    const world = this.createWorld();
    const moves = [...before];
    await world.begin();
    for (const move of moves) await world.move(move);
    let arrival = await this.arrive(world, moves, from);
    while (arrival !== null) {
      const [move] = world.listMoves();
      if (move === undefined) return;
      this.openWays.splice(arrival.openIndex, 1);
      moves.push(move);
      await world.move(move);
      arrival = await this.arrive(world, moves, arrival.moment);
    }
  }

  /** Looks at a moment, and leaves all ways from it for later. @returns `null` when it was looked at before. */
  private async arrive(
    world: IOrderWorld,
    moves: readonly Move[],
    from: string | null,
  ): Promise<IArrival | null> {
    const moment = this.noteArrival(world, from);
    if (this.nextMoments.has(moment)) return null;
    this.nextMoments.set(moment, []);
    await world.expectMendedAfterDeath(this.knownDeaths);
    const openIndex = this.openWays.length;
    const nextMoves = world.listMoves();
    if (nextMoves.length === 0) world.expectGoodEnd();
    const frozen = world.freeze();
    for (const move of nextMoves) {
      this.openWays.push({ moves: [...moves, move], move, from: moment, world: frozen });
    }
    return { moment, openIndex };
  }

  /** Notes where the last move led. */
  private noteArrival(world: IOrderWorld, from: string | null): string {
    const moment = toTextKey(world.describe());
    if (from === null) this.firstMoment = moment;
    else this.nextMoments.get(from)?.push(moment);
    return moment;
  }

  /** Counts the ways from a moment to an end. */
  private countOrders(moment: string): number {
    const known = this.knownCounts.get(moment);
    if (known !== undefined) return known;
    const nexts = this.nextMoments.get(moment) ?? [];
    const count = nexts.reduce((sum, next) => sum + this.countOrders(next), 0);
    this.knownCounts.set(moment, Math.max(count, 1));
    return Math.max(count, 1);
  }
}
