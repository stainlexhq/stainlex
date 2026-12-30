import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { IPageAssetKeys } from '../../packages/status/src/interfaces/i-page-asset-keys.js';
import { createStatusPageServices } from '../../packages/status/src/status-page.module.js';
import {
  createDowntimeModel,
  createGoodDayModel,
  createIncidentModel,
} from '../../packages/status/src/test-support/front-page-models.spec-support.js';
import { hubModels } from '../../packages/status/src/test-support/hub-models.spec-support.js';

/** The approved page with the sign-up form, which the front page draws once there are emails (Core). */
const signUpMockup = fileURLToPath(
  new URL(
    '../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/page-ok.html',
    import.meta.url,
  ),
);

const models = {
  'page-ok': createGoodDayModel,
  'page-incident': createIncidentModel,
  'page-downtime': createDowntimeModel,
  ...hubModels,
};

/** The pages a test can publish: the days of the approved mockups. */
export type StatusPageName = keyof typeof models;

/** What a published page says for the script, besides its text. */
export interface IStatusPageMarks {
  /** Its serial number, or `final` for the page of an event that is over. */
  readonly serial: number | 'final';
  /** When its data last changed, in milliseconds. */
  readonly changedAtMs: number;
  /** The files it loads. */
  readonly assets: IPageAssetKeys;
}

const { frontPage } = createStatusPageServices();

/** @returns the approved sign-up form with the keys of appendix §E, to prove that what a reader types stays. */
function createSignUpForm(): string {
  const [form] = /<form class="panel-body subscribe"[^]*?<\/form>\n/.exec(
    readFileSync(signUpMockup, 'utf8'),
  ) ?? [''];
  return form.replaceAll(
    /<label class="choice">(<input type="checkbox" name="part" value="([^"]+)")/g,
    (_, input: string, name: string) =>
      `<label class="choice" data-status-key="choice:${name.toLowerCase().replaceAll(' ', '-')}">${input}`,
  );
}

/** Replaces what stands in the page once, and fails when it does not, so that a changed page is noticed. */
function replaceFound(html: string, found: string, replacement: string): string {
  if (!html.includes(found)) {
    throw new Error(`the page has no ${found}`);
  }
  return html.replace(found, replacement);
}

/**
 * Draws a front page as it is published, with the sign-up form added.
 *
 * @param name - which page.
 * @param marks - what it says for the script.
 * @returns the HTML.
 */
export function createStatusPage(
  name: StatusPageName,
  { assets, changedAtMs, serial }: IStatusPageMarks,
): string {
  const model = models[name]();
  const drawnSerial = serial === 'final' ? model.serial : serial;
  const html = frontPage
    .renderFrontPage({ ...model, changedAtMs, serial: drawnSerial }, assets)
    .toString();
  const feeds = '<div class="panel-body small feeds">';
  const withForm = replaceFound(html, feeds, `${createSignUpForm()}${feeds}`);
  // Only an event's own page is ever final; here it is the front page that says so.
  return serial === 'final'
    ? replaceFound(
        withForm,
        `data-status-serial="${String(drawnSerial)}"`,
        'data-status-serial="final"',
      )
    : withForm;
}
