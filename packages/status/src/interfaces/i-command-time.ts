import type { CommandTimeService } from '../services/command-time.service.js';

/** Whose clocks a time of a command is for (F50, design part 2 §8.1). */
export interface ICommandZones {
  /** The page's IANA zone, in which a time without an offset is read. */
  pageZoneId: string;
  /** The IANA zone of the computer the command runs on. */
  ownZoneId: string;
}

/** What a command says of the window of a new downtime. */
export interface ITypedCommandWindow {
  /** `--start`: a date and a time, a time of today, or `now`. */
  startText: string;
  /** `--for`: how long it is, such as `1h`. */
  lengthText: string;
}

/** What a command says of a window that is there already. At least one is given; a new end excludes the other way to say it. */
export interface ITypedWindowMove extends Partial<ITypedCommandWindow> {
  /** `--extend`: how much later it ends. */
  extraText?: string;
}

/** A time a command was given, as it was understood. */
export interface ICommandMoment {
  /** The moment, in milliseconds since 1970. */
  startMs: number;
  /** What to print before anything is written: the time in three zones, and what a clock change did to it. */
  readBack: readonly string[];
}

/** A window a command was given, as it was understood. */
export interface ICommandWindow extends ICommandMoment {
  /** The end, in milliseconds since 1970. */
  endMs: number;
}

/** Reads the times of a command line. */
export type ICommandTimes = Pick<
  CommandTimeService,
  'readWindow' | 'moveWindow' | 'readPastMoment'
>;
