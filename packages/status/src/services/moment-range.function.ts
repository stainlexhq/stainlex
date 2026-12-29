import { MomentField } from '../enums/moment-field.enum.js';
import { MomentOutOfRangeException } from '../exceptions/moment-out-of-range.exception.js';

/** The first moment of 2000, and the first after 2100. */
const [firstMs, endMs] = [Date.UTC(2000, 0), Date.UTC(2101, 0)];

/**
 * Refuses a moment that no page can be drawn with (F50, design part 1 §5.4): one in a year without four digits stops every
 * publishing pass, and one long ago makes a page of the history for each month since.
 *
 * @remarks
 * Every way in goes through the services that call this: the screens, the API, files written without the admin and an
 * import. What is on record already is not looked at.
 *
 * @param moments - what a maker sets, in milliseconds since 1970; what is left out is fine, and so is any other field.
 * @throws {MomentOutOfRangeException} for the first one outside the years 2000 to 2100, in UTC.
 */
export function assertMomentsInRange(moments: Partial<Record<MomentField, number>>): void {
  for (const field of Object.values(MomentField)) {
    const moment = moments[field];
    if (moment !== undefined && !(moment >= firstMs && moment < endMs)) {
      throw new MomentOutOfRangeException(field);
    }
  }
}
