import { formatCount } from '../browser/format-count.js';

/** Every sentence about a list of subscribers that cannot be read, or a row of it (F50, design part 3 §13). None repeats a cell. */
export const subscriberListWords = {
  /** Why a whole file is refused. */
  file: {
    workbook:
      'This is an Excel workbook. Open it, choose "Save as", take the type "CSV UTF-8 (Comma delimited)", and import that file.',
    notText:
      'This is no text in UTF-8 or UTF-16, so letters in it would come out wrong. In Excel choose "Save as" and the type "CSV UTF-8 (Comma delimited)"; elsewhere save it as UTF-8.',
    empty: 'The file is empty.',
    noEmailColumn:
      'The first line must name the columns, and one of them must be "email". The others that are read are "components", "confirmed_at" and "consent_source". A comma, a semicolon or a tab may stand between them.',
    twice: (column: string): string =>
      `The first line has the column "${column}" more than once. Take one of them out.`,
    openQuote: (line: number): string =>
      `In line ${formatCount(line)} a cell begins with a quotation mark and never ends. Close it, or save the file again from the program it came from.`,
  },
  noPage: 'There is no status page in this database yet. Set it up first.',
  noOwner: 'No owner of the page has this email address. Only an owner can stand for a whole list.',
  ownerDate:
    'The date for the whole list cannot be read, or has not come yet. Write it like 2024-05-01.',
  ownerWords: 'Say in your own words how these people agreed, in 1,000 characters at most.',
  /** Why a row stays behind. */
  row: {
    tooManyCells:
      'It has more cells than the first line. A text with a comma in it needs quotation marks around it.',
    noAddress: 'It has no email address.',
    badAddress: 'Its email address is not written like one.',
    noOtherAddress: 'It has no "other_address", which its channel needs.',
    date: (column: string): string =>
      `The date in "${column}" cannot be read for sure. Write it like 2024-05-01.`,
    future: (column: string): string => `The date in "${column}" has not come yet.`,
    state: 'Its "state" is none of active, unconfirmed, quarantined and held.',
    channel: 'Its "channel" is none of email, sms, webhook, slack and teams.',
    tooLong: 'Its proof has more than 1,000 characters.',
    component: 'It names a component that is not on this page.',
    wholePage: 'Its "whole_page" is neither yes nor no.',
    refusesUnproved:
      'Its address refuses email, and nothing shows that the person agreed, so they cannot be asked.',
    otherUnproved: 'Nothing shows that the person agreed, and only an email address can be asked.',
  },
} as const;
