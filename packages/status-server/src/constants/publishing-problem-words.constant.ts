import { behindWords } from './behind-words.constant.js';

/** Why readers do not get a change that was saved through the API, each with what helps (F50, design part 3 §12). */
export const publishingProblemWords = {
  behind: `${behindWords.title} ${behindWords.text}`,
  restored:
    'The page was restored from a backup, and is not published as usual until an owner has looked at it. An owner signs in, looks at Home and presses "I have looked. Go on".',
  failing:
    'Publishing fails at the moment, so readers keep the page as it was. The server tries again every minute, and then publishes this change too. If it stays so, run "stainlex status doctor" on the server.',
} as const;
