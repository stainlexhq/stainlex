import { ChangeTargetKind } from '@stainlex/status';

import { ChangeTextFormat } from '../enums/change-text-format.enum.js';
import type { IChangeField } from '../interfaces/i-change-field.js';

/** @returns a field with the words for it. */
function toField(what: string, label: string, format = ChangeTextFormat.text): IChangeField {
  return { what, label, format };
}

const { answer, claims, day, image, impact, state, status, theme, things, time } = ChangeTextFormat;

const name = toField('the name', 'Name');
const description = toField('the description', 'Description');

const incidentFields: Record<string, IChangeField> = {
  name: toField('the title', 'Title'),
  state: toField('the state', 'State', state),
  impactOverride: toField('the impact', 'Impact', impact),
  startedAt: toField('the start', 'Start', time),
  scheduledFor: toField('the start', 'Start', time),
  scheduledUntil: toField('the end', 'End', time),
  componentIds: toField('the components', 'Components', things),
  components: toField('the components', 'Components', claims),
  isStartAutomatic: toField('whether it starts by itself', 'Starts by itself', answer),
  isClaimingComponents: toField(
    'what its components show',
    'Its components show "Under maintenance"',
    answer,
  ),
  isEndAutomatic: toField('whether it ends by itself', 'Ends by itself', answer),
  isReleasingComponents: toField(
    'what its components show at the end',
    'Its components go back to working at the end',
    answer,
  ),
  isReminding: toField('whether subscribers are reminded', 'Subscribers are reminded', answer),
  isTellingStart: toField('whether the start is told', 'Subscribers are told of the start', answer),
  isTellingEnd: toField('whether the end is told', 'Subscribers are told of the end', answer),
  isTellingWanted: toField('whether subscribers are told', 'Subscribers are told', answer),
  message: toField('the text', 'Text'),
  postmortem: toField('the postmortem', 'Postmortem'),
  displayAt: toField('the time', 'Time', time),
};

const componentFields: Record<string, IChangeField> = {
  ...{ name, description },
  ownStatus: toField('the status', 'Status', status),
  groupId: toField('the group', 'Group', things),
  startDate: toField('the day uptime counts from', 'Uptime counts from', day),
  isUptimeShown: toField('whether its uptime is shown', 'Uptime is shown', answer),
  isShownOnlyWhenDegraded: toField(
    'whether it is hidden while it works',
    'Hidden while it works',
    answer,
  ),
  isAutomatic: toField('whether it publishes without asking', 'Publishes without asking', answer),
  isAutomaticTold: toField(
    'whether subscribers are told of what it publishes',
    'Subscribers are told of what it publishes',
    answer,
  ),
};

const pageFields: Record<string, IChangeField> = {
  name,
  description,
  headline: toField('the line above the headline', 'Line above the headline'),
  timeZone: toField('the time zone', 'Time zone'),
  links: toField('the links', 'Links'),
  linkedPagesTitle: toField('the title of the list of status pages', 'Title of the list'),
  theme: toField('the look', 'Look', theme),
  accentColour: toField('the accent colour', 'Accent colour'),
  logoKey: toField('the logo', 'Logo', image),
  darkLogoKey: toField('the logo for a dark page', 'Logo for a dark page', image),
  faviconKey: toField('the icon', 'Icon', image),
  isNameInLogo: toField('whether the logo shows the name', 'The logo shows the name', answer),
  isPoweredByHidden: toField(
    'whether our line is in the footer',
    '"Powered by stainlex" is hidden',
    answer,
  ),
  isHiddenFromSearch: toField(
    'whether search engines may list it',
    'Search engines are asked to stay away',
    answer,
  ),
  customCss: toField('the custom CSS', 'Custom CSS'),
  customHeaderHtml: toField('the custom header', 'Custom header'),
  customFooterHtml: toField('the custom footer', 'Custom footer'),
  order: toField('the order', 'Order', things),
};

/**
 * The fields of the change log that people may read, by what the change was about (F50, design appendix §D, screen 9).
 *
 * @remarks
 * It is a list of what is shown, never of what is hidden: a field that is not here stays in the database. So nothing that a
 * later task logs, such as an address, reaches a reader before somebody has decided that it may.
 */
export const changeLogFields: Record<ChangeTargetKind, ReadonlyMap<string, IChangeField>> = {
  [ChangeTargetKind.incident]: new Map(Object.entries(incidentFields)),
  [ChangeTargetKind.component]: new Map(Object.entries(componentFields)),
  [ChangeTargetKind.componentGroup]: new Map(
    Object.entries({
      ...{ name, description },
      componentIds: toField('the components', 'Components', things),
    }),
  ),
  [ChangeTargetKind.page]: new Map(Object.entries(pageFields)),
  [ChangeTargetKind.member]: new Map(),
  [ChangeTargetKind.apiToken]: new Map(),
  [ChangeTargetKind.emergencyFile]: new Map(),
  [ChangeTargetKind.linkedPage]: new Map(),
  [ChangeTargetKind.subscriber]: new Map(),
  [ChangeTargetKind.template]: new Map(
    Object.entries({
      ...{ name, state: toField('the state', 'State', state) },
      title: toField('the title', 'Title'),
      body: toField('the text', 'Text'),
      componentIds: toField('the components', 'Components', things),
      isTold: toField('whether people are told', 'People are told', answer),
    }),
  ),
};
