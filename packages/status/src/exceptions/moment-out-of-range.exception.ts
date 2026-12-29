import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { MomentField } from '../enums/moment-field.enum.js';
import { ChangeRefusedException } from './change-refused.exception.js';

/** What a person calls each moment. */
const fieldWords: Record<MomentField, string> = {
  [MomentField.startedAt]: 'the time the incident started',
  [MomentField.displayAt]: 'the time of the update',
  [MomentField.scheduledFor]: 'the planned start',
  [MomentField.scheduledUntil]: 'the planned end',
  [MomentField.startDate]: 'the start date',
};

/**
 * Raised when a time is so far off that it must be a mistake, such as an empty time of a program (F50, design part 1 §5.4).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class MomentOutOfRangeException extends ChangeRefusedException {
  /** @param field - which time it is. */
  constructor(readonly field: MomentField) {
    super(
      ChangeRefusal.momentOutOfRange,
      `${fieldWords[field]} is not in the years 2000 to 2100. Choose another one.`,
    );
  }
}
