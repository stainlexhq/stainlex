import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';

/** Every fixed word of the preview of an import (F50, design part 3 §13; appendix §D, screen 11). */
export const importScreenWords = {
  title: (pageName: string): string => `Import ${pageName} from Statuspage`,
  note: 'Everything there is read. Nothing has changed here yet.',
  carried: 'What comes over',
  waiting: 'What waits for a later release',
  left: 'What stays at Statuspage',
  never: 'What no import can bring',
  release: (release: string): string => `Release ${release}`,
  unnamed: (count: number): string => `${String(count)} more`,
  apply: {
    title: 'Import',
    question: 'What should happen to them?',
    choices: {
      [OldSubscriberChoice.keep]: 'Keep them',
      [OldSubscriberChoice.ask]: 'Ask them first',
    },
    consequence:
      'What comes over goes on your status page, for everybody to see. No status updates are sent.',
    button: 'Import',
  },
} as const;
