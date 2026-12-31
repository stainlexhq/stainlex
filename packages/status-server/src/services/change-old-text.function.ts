import {
  type ChangeTargetKind,
  type ComponentStatus,
  type IChangeRecord,
  type IChangeText,
  type IncidentImpact,
  type IncidentState,
  type PageTheme,
  pageWords,
} from '@stainlex/status';

import { changeLogFields } from '../constants/change-log-fields.constant.js';
import { changeLogWords as words } from '../constants/change-log-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import { ChangeTextFormat } from '../enums/change-text-format.enum.js';
import type { IChangeLogView } from '../interfaces/i-change-log-view.js';
import { renderIcon } from './admin-icon.function.js';
import { isStatusChange, listChangedFields } from './change-deed.function.js';
import { formatDayAndClock, toDayField } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** How each kind of value is written. */
const formatters: Record<ChangeTextFormat, (text: string, view: IChangeLogView) => string> = {
  [ChangeTextFormat.text]: (text) => text,
  [ChangeTextFormat.time]: (text, { nowMs, zone }) =>
    formatDayAndClock(Date.parse(text), nowMs, zone.zoneId),
  [ChangeTextFormat.day]: toDayField,
  [ChangeTextFormat.state]: (text) => incidentWords.states[text as IncidentState] ?? '',
  [ChangeTextFormat.status]: (text) => pageWords.statuses[text as ComponentStatus].label,
  [ChangeTextFormat.impact]: (text) => pageWords.impacts[text as IncidentImpact],
  [ChangeTextFormat.answer]: (text) => (text === 'true' ? words.yes : words.no),
  [ChangeTextFormat.things]: (text, { things }) =>
    text
      .split(' ')
      .map((id) => things.get(id)?.name ?? words.gone)
      .join(', '),
  [ChangeTextFormat.claims]: (text, { things }) =>
    text
      .split(' ')
      .map((claim) => {
        const [id = '', status] = claim.split('=');
        const { label } = pageWords.statuses[status as ComponentStatus];
        return `${things.get(id)?.name ?? words.gone}: ${label}`;
      })
      .join(', '),
  [ChangeTextFormat.image]: () => words.anImage,
  [ChangeTextFormat.theme]: (text) => settingsWords.fields.themes[text as PageTheme],
};

/** What takes something away as a whole. */
const deletingActions: ReadonlySet<string> = new Set(['delete', 'withdrawPostmortem']);

/** @returns the old values to show: of a deletion all, else those that are another now and that its sentence does not name. */
function listOldTexts(change: IChangeRecord): readonly IChangeText[] {
  const { action, replacedTexts } = change;
  if (isStatusChange(change)) {
    return [];
  }
  if (deletingActions.has(action)) {
    return replacedTexts;
  }
  const changed = new Set(listChangedFields(change));
  return replacedTexts.filter(({ name }) => changed.has(name));
}

/**
 * Draws what stood there before a change, folded away (F50, design appendix §D, screen 9).
 *
 * @param change - the change.
 * @param view - who looks, and what the ids are called.
 * @returns the block; nothing for a change that replaced nothing. Only the fields of `changeLogFields` are in it.
 */
export function renderOldText(change: IChangeRecord, view: IChangeLogView): SafeHtml | string {
  const title = deletingActions.has(change.action) ? words.whatWasDeleted : words.before;
  return renderTexts(title, change.target.kind, listOldTexts(change), view);
}

/**
 * Draws some texts of a change, folded away.
 *
 * @param title - what they are.
 * @param kind - what the change is about.
 * @param texts - the texts.
 * @param view - who looks, and what the ids are called.
 * @returns the block; nothing when there is none that people may read.
 */
export function renderTexts(
  title: string,
  kind: ChangeTargetKind,
  texts: readonly IChangeText[],
  view: IChangeLogView,
): SafeHtml | string {
  const fields = changeLogFields[kind];
  const lines = texts.flatMap(({ name, text }) => {
    const field = fields.get(name);
    if (field === undefined) {
      return [];
    }
    const value = text === '' ? words.none : formatters[field.format](text, view);
    return safeHtml`<div><dt>${field.label}</dt><dd>${value}</dd></div>
`;
  });
  return lines.length === 0
    ? ''
    : safeHtml`<details class="old-text"><summary>${renderIcon('chevron')}${title}</summary><dl class="preview">
${lines}</dl></details>`;
}
