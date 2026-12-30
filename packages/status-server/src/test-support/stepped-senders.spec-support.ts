import { createHash } from 'node:crypto';

import {
  type IStatusDatabase,
  type IStatusMail,
  type IStatusMailOutcome,
  type IStatusStatement,
  StatusMailVerdict,
} from '@stainlex/status';

import { accepted, type DeliveryWorld } from './delivery-world.spec-support.js';

/** What may happen once besides the steps: the first sender is killed, time goes by, or a provider that refused all takes mail again. */
export type ExtraMove = 'kill' | 'sleep' | 'recover';

/** What happens next: a waiting step of a sender goes on, or something else. */
type Move = `${number}:${string}` | ExtraMove;

/** The most places one search may come to: more would take the memory of everybody on the machine. */
const mostPlaces = 50_000;

/** What a provider says that takes nothing from anybody. */
const refusal: IStatusMailOutcome = { verdict: StatusMailVerdict.pause, reason: '535 refused' };

/** Something a sender waits for. */
interface IWaitingStep {
  label: string;
  proceed: () => void;
}

/** What one order of the moves came to. */
export interface IOrderEnd {
  /** The moves, to read when an order ends wrong. */
  moves: readonly Move[];
  /** How often each person got a message. */
  counts: ReadonlyMap<string, number>;
  /** How many messages of the killed sender the provider had, without the queue knowing. */
  lostAnswerCount: number;
  /** How often each message was tried, as the queue knows it. */
  attempts: readonly number[];
  /** Whether the queue is still paused, although a message was taken since. */
  isPaused: boolean;
}

/** What the provider does with a message. */
interface IProviderMood {
  isRefusing: boolean;
}

/** @returns the name of a write to the queue; `null` for one that changes nothing for anybody. */
function toWriteLabel(statements: readonly IStatusStatement[]): string | null {
  const isPause = statements[0]?.sql.startsWith('INSERT INTO mailPause') === true;
  const statement = statements[isPause ? 1 : 0];
  // Nothing here is old enough to expire.
  if (
    statement?.sql.startsWith('UPDATE delivery') !== true ||
    statement.sql.includes("'expired'")
  ) {
    return null;
  }
  const kind = isPause ? 'pause' : statement.sql.includes('leaseUntil IS') ? 'claim' : 'outcome';
  const person = statement.values.find((value) => /^p\d+$/.test(String(value)));
  return `write ${kind} ${String(person)}`;
}

/** A sender that takes each step on the queue only when it is told to, and no other step. */
class SteppedSender {
  readonly waiting: IWaitingStep[] = [];

  /**
   * All it was told so far, each with its step. What it does next follows from this, whatever the order was: its connections
   * know nothing of each other.
   */
  readonly known: string[] = [];

  isDead = false;

  /** Whether it has read the queue in this run. */
  private hasLooked = false;

  isDone = false;

  constructor(
    private readonly world: DeliveryWorld,
    connection: IStatusDatabase,
    private readonly mood: IProviderMood,
    private readonly canSleep: boolean,
  ) {
    const sender = world.buildSender(this.wrap(connection), {
      mailer: { send: (mail) => this.send(mail) },
    });
    const { clock } = world.access;
    const startMs = clock.now().getTime();
    // A run ends when its time is over, as a sleep makes it. A server then begins the next one.
    void sender
      .run()
      .then(() => {
        this.hasLooked = false;
        return clock.now().getTime() === startMs ? undefined : sender.run();
      })
      .then(() => (this.isDone = true));
  }

  /** @returns how many of its messages the provider has, without the queue knowing. */
  countOnTheirWay(): number {
    return this.waiting.filter(({ label }) => /^answer|^write outcome/.test(label)).length;
  }

  /** Lets a step that waits go on. */
  proceed(label: string): void {
    const at = this.waiting.findIndex((step) => step.label === label);
    const [step] = at < 0 ? [] : this.waiting.splice(at, 1);
    if (step === undefined) throw new Error(`There is no step ${label}.`);
    step.proceed();
  }

  /** The provider has a message at once, or refuses it at once; only its answer can be late. */
  private async send(mail: IStatusMail): Promise<IStatusMailOutcome> {
    const { isRefusing } = this.mood;
    if (!isRefusing) this.world.provider.mails.push(mail);
    const label = `${isRefusing ? 'refusal' : 'answer'} ${mail.to}`;
    await this.wait(label);
    this.known.push(label);
    return isRefusing ? refusal : accepted;
  }

  private wrap(connection: IStatusDatabase): IStatusDatabase {
    return {
      readAll: async <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
        const { sql, values } = statement;
        // The queue is read, and the text behind a claim: there the sender may sleep. Everything else stands still.
        if (!/AS isOutdated|linkToken/.test(sql)) return connection.readAll<TRow>(statement);
        const label = sql.includes('linkToken') ? `read ${String(values.at(-1))}` : 'read queue';
        // Whatever a later look at the queue finds, a claim asks again. One look for each run is enough to be an old one.
        // Between a claim and the text only a sleep makes a difference.
        const isStep = label === 'read queue' ? !this.hasLooked : this.canSleep;
        if (isStep) await this.wait(label);
        this.hasLooked ||= label === 'read queue';
        const rows = await connection.readAll<TRow>(statement);
        this.known.push(`${label}: ${JSON.stringify(rows)}`);
        return rows;
      },
      writeBatch: async (statements): Promise<number[]> => {
        const label = toWriteLabel(statements);
        if (label === null) return connection.writeBatch(statements);
        await this.wait(label);
        const counts = await connection.writeBatch(statements);
        this.known.push(`${label}: ${counts.join()}`);
        return counts;
      },
      backUp: () => connection.backUp(),
    };
  }

  private wait(label: string): Promise<void> {
    return new Promise((resolve) => this.waiting.push({ label, proceed: resolve }));
  }
}

/** Tries every order of the steps of two senders on one queue, with and without a kill of the first and a long sleep. */
export class SenderOrders {
  /** Hashes of the places, since the places themselves are long. */
  private readonly seen = new Set<string>();

  private readonly mood: IProviderMood = { isRefusing: false };

  /** @returns how many different places the senders came to. */
  get placeCount(): number {
    return this.seen.size;
  }

  /** The beginnings that are still to be tried. */
  private readonly open: Move[][] = [[]];

  /**
   * @param world - the page, whose queue is as it is to be at the start.
   * @param connections - one of its own for each sender.
   * @param extraMoves - what may happen once besides the steps, or not at all. With `recover` the provider refuses all until then.
   */
  constructor(
    private readonly world: DeliveryWorld,
    private readonly connections: readonly IStatusDatabase[],
    private readonly extraMoves: readonly ExtraMove[],
  ) {}

  /**
   * Runs them all. Only the beginnings are kept, so the memory stays small.
   *
   * @param check - looks at the end of each.
   */
  async tryAll(check: (end: IOrderEnd) => void): Promise<void> {
    for (let start = this.open.pop(); start !== undefined; start = this.open.pop()) {
      const end = await this.runFrom(start);
      if (end !== null) check(end);
    }
  }

  /** Runs one order: the given moves, then always the first possible one. Gives `null` when it comes to a known place. */
  private async runFrom(start: readonly Move[]): Promise<IOrderEnd | null> {
    const { clock } = this.world.access;
    const startMs = clock.now().getTime();
    const senders = await this.begin();
    const moves = await this.play(senders, start);
    if (moves !== null) {
      // Whoever comes later finds what is left, and a provider that works.
      this.mood.isRefusing = false;
      this.world.passLease();
      await this.world.buildSender().run();
    }
    clock.advance(startMs - clock.now().getTime());
    if (moves === null) return null;
    if (senders.some(({ isDead, isDone }) => !isDead && !isDone))
      throw new Error('A sender hangs.');
    const lostAnswerCount = senders
      .filter(({ isDead }) => isDead)
      .reduce((count, sender) => count + sender.countOnTheirWay(), 0);
    const attempts = (await this.world.readQueue()).map((row) => row.attempts);
    const isPaused = (await this.world.read('SELECT 1 FROM mailPause')).length > 0;
    return {
      ...{ attempts, isPaused, lostAnswerCount, moves },
      counts: this.world.provider.countByAddress(),
    };
  }

  /** Puts the queue back as it was, and starts both senders. */
  private async begin(): Promise<SteppedSender[]> {
    this.world.provider.mails.length = 0;
    this.mood.isRefusing = this.extraMoves.includes('recover');
    await this.world.run(
      "UPDATE delivery SET state = 'waiting', leaseUntil = NULL, attempts = 0, reason = NULL, dueAt = 0",
      'DELETE FROM mailPause',
      'DELETE FROM stoppedPart',
      'UPDATE notice SET finishedAt = NULL, countsJson = NULL',
    );
    return this.connections.map(
      (connection) =>
        new SteppedSender(this.world, connection, this.mood, this.extraMoves.includes('sleep')),
    );
  }

  /** Makes one move after the other until none is left. Gives them; `null` when it comes to a known place. */
  private async play(
    senders: readonly SteppedSender[],
    start: readonly Move[],
  ): Promise<Move[] | null> {
    const moves: Move[] = [];
    await this.settle();
    let possible = this.listMoves(senders, moves);
    while (possible.length > 0) {
      const given = start[moves.length];
      if (given === undefined) {
        if (!(await this.isNew(senders, moves))) return null;
        this.open.push(...possible.slice(1).map((move) => [...moves, move]));
      }
      const move = given ?? possible[0] ?? 'sleep';
      this.make(move, senders);
      moves.push(move);
      await this.settle();
      possible = this.listMoves(senders, moves);
    }
    return moves;
  }

  private make(move: Move, senders: readonly SteppedSender[]): void {
    if (move === 'sleep') this.world.passLease();
    else if (move === 'recover') this.mood.isRefusing = false;
    else if (move === 'kill') senders.slice(0, 1).forEach((first) => (first.isDead = true));
    else senders[Number(move.slice(0, 1))]?.proceed(move.slice(2));
  }

  private listMoves(senders: readonly SteppedSender[], made: readonly Move[]): Move[] {
    const living = senders.filter(({ isDead }) => !isDead);
    const steps = senders.flatMap(({ isDead, waiting }, index): Move[] =>
      isDead ? [] : waiting.map(({ label }): Move => `${index}:${label}`),
    );
    if (steps.length === 0) return [];
    const extra = this.extraMoves.filter((move) => {
      if (made.includes(move)) return false;
      // A mailer gives a message up long before its claim runs out, so no claim ends while one is on its way. A machine that
      // sleeps through all of a claim right there is as good as killed.
      return move !== 'sleep' || living.every((sender) => sender.countOnTheirWay() === 0);
    });
    return [...steps, ...extra];
  }

  /** @returns whether nobody was here before: with the same queue, and two senders who know the same. */
  private async isNew(senders: readonly SteppedSender[], moves: readonly Move[]): Promise<boolean> {
    const queue = await this.world.read(
      'SELECT state, leaseUntil, attempts, dueAt FROM delivery ORDER BY rowid',
    );
    const pause = await this.world.read('SELECT since, untilAt, isForAll FROM mailPause');
    const known = senders.map(({ isDead, known: told, waiting }) => [
      isDead,
      [...(isDead ? [] : told)].sort(),
      waiting.map(({ label }) => label).sort(),
    ]);
    const extra = this.extraMoves.filter((move) => moves.includes(move));
    const place = JSON.stringify([
      ...[queue, pause],
      known,
      extra,
      [...this.world.provider.countByAddress()].sort(),
    ]);
    const hash = createHash('sha256').update(place).digest('base64');
    if (this.seen.has(hash)) return false;
    this.seen.add(hash);
    if (this.seen.size > mostPlaces) throw new Error(`There are over ${mostPlaces} places.`);
    return true;
  }

  /** Lets every sender go on until each waits for a step. The database answers at once, so one turn is enough. */
  private settle(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }
}
