import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportSourceWords } from '../interfaces/i-import-source-words.js';
import { importSourceNames } from './import-source-names.constant.js';

/** What each service has its own words for; the other words differ by its name only. */
type OwnWords = Pick<IImportSourceWords, 'history' | 'keyAdvice' | 'questionOpen' | 'service'> & {
  start: Pick<IImportSourceWords['start'], 'facts' | 'help' | 'helpUrl' | 'keySteps' | 'note'>;
  slow: string;
  team: string;
};

const ownWords: Readonly<Record<ImportSource, OwnWords>> = {
  [ImportSource.statuspage]: {
    service: { name: 'Atlassian Statuspage', need: 'You need an API key of the whole account.' },
    start: {
      note: 'Your page comes over from Atlassian Statuspage: components, uptime, incidents, templates and subscribers.',
      keySteps: [
        'An owner of your Statuspage account makes it there. Statuspage shows it once.',
        'It opens everything in the account, so give it an end.',
        'You need it again on the day you switch. Delete it at Statuspage once you have moved.',
      ],
      help: 'How to make one, by Atlassian',
      /** The support page that raw 15 §10 cites. */
      helpUrl: 'https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/',
      facts: [],
    },
    keyAdvice: 'An owner of your Statuspage account makes a key there.',
    history: 'With all updates, at the same addresses.',
    team: 'Statuspage does not say who they are.',
    slow: 'Statuspage takes about one question each second. Many components or subscribers take a while.',
    questionOpen: (count) =>
      `${String(count)} of the subscribers were added before 29 February 2024, perhaps without being asked.`,
  },
  [ImportSource.instatus]: {
    service: {
      name: 'Instatus',
      need: 'You need an API key. To read the subscribers it needs more than the role Editor.',
    },
    start: {
      note: 'Your page comes over from Instatus: components, uptime, incidents, maintenances, templates and confirmed subscribers.',
      // UNCONFIRMED: that the role Member is enough. Seen is only that Editor is not (raw 20 §1).
      keySteps: [
        'Make it at Instatus under Developer, New key. Instatus shows it once.',
        'Choose the role Member. With the role Editor it may not read your subscribers, and they stay there.',
        'Choose "Can only view", this one page, and an end.',
        'You need it again on the day you switch. Delete it at Instatus once you have moved.',
      ],
      help: 'How to make one, by Instatus',
      /** The page of the reference that raw 19 §1 cites. */
      helpUrl: 'https://instatus.com/help/api',
      facts: [
        'Drafts of postmortems, general notices, translations and your own CSS and HTML stay at Instatus.',
        'People who follow in Slack or Discord must subscribe again on your page here.',
        'Incidents and components that your page does not show stay there too. The report says how many.',
        'Instatus does not say who has left, so nobody can tell. Add no older list of subscribers here: some of them may have left since.',
        'Before anything comes over you are asked one thing: keep everybody who is confirmed there, or ask them first. A team can also add people there without asking them, and Instatus does not say who was.',
      ],
    },
    keyAdvice: 'Make one at Instatus under Developer, New key, with the role Member.',
    history: 'With all updates. On a domain of your own their old addresses still lead to them.',
    team: 'The import does not read who they are.',
    slow: 'Instatus takes about one question in three seconds. Many incidents or subscribers take a while.',
    questionOpen: (count) =>
      `${String(count)} of the subscribers are confirmed at Instatus, perhaps without being asked.`,
  },
};

/** @returns every word about a service. */
function createSourceWords(source: ImportSource): IImportSourceWords {
  const name = importSourceNames[source];
  const { history, keyAdvice, questionOpen, service, slow, start, team } = ownWords[source];
  return {
    ...{ history, keyAdvice, questionOpen, service },
    start: { ...start, title: `Import from ${name}`, key: `API key of ${name}` },
    reading: { title: `Reading your page at ${name}`, slow },
    severalPages: `Your ${name} account has several. Choose the one that becomes this status page. You can list the others on it later.`,
    stopped: {
      lacking: `The import from ${name} stopped before all incidents were here, so your page may lack some.`,
      readAfresh: `If it stops again and again, read everything afresh from ${name}.`,
    },
    title: (pageName) => `Import ${pageName} from ${name}`,
    left: `What stays at ${name}`,
    done: {
      remaining: `What waits or stays at ${name}`,
      team,
      again: `Import from ${name} again on the day you switch`,
      key: `Delete the API key at ${name}`,
    },
    problems: {
      imageNotGiven: `Its address at ${name} did not give it. Add it in the settings.`,
      notAColour: `${name} gave no colour. Choose one in the settings.`,
      postmortemOfDowntime: `Planned downtime has no postmortem here. Copy its text from ${name} if you still want it.`,
    },
  };
}

/** Every word of the import that is another one for each service (F50, task 1910): the screen and the command take them from here. */
export const importSourceWords: Readonly<Record<ImportSource, IImportSourceWords>> = {
  [ImportSource.statuspage]: createSourceWords(ImportSource.statuspage),
  [ImportSource.instatus]: createSourceWords(ImportSource.instatus),
};
