import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { siteModelSchema } from '../schemas/site-model.schema.js';
import { createLinkedPage } from '../test-support/site-model-parts.spec-support.js';
import { parseSiteModelText, toSiteModelText } from './site-model-text.function.js';

const isSiteModel = new Ajv().compile<ISiteModel>(siteModelSchema);

const model: ISiteModel = {
  schemaVersion: siteModelVersion,
  serial: 1,
  changedAtMs: 0,
  days: { firstDay: '2026-10-01', lastDay: '2026-12-29' },
  overallStatus: OverallStatus.allSystemsOperational,
  page: {
    id: 'page',
    name: 'Larkmoor',
    url: 'https://status.example.com',
    timeZone: 'Etc/UTC',
    headline: null,
    description: null,
    links: [],
    theme: PageTheme.dark,
    accentColour: null,
    logoKey: null,
    darkLogoKey: null,
    isNameInLogo: false,
    isPoweredByHidden: false,
    faviconKey: null,
    isHiddenFromSearch: false,
    customCss: null,
    customHeaderHtml: null,
    customFooterHtml: null,
    linkedPagesTitle: null,
  },
  groups: [],
  components: [],
  events: [],
  linkedPages: [],
  emergencyIds: ['b', 'a'],
};

/** @returns the model as a release without the list of other status pages wrote it. */
function toOlderModel(): object {
  const { linkedPages: _, page, ...rest } = model;
  const { isPoweredByHidden: __, linkedPagesTitle: ___, ...olderPage } = page;
  return { ...rest, page: olderPage };
}

describe('site.json as text (F50, task 1729)', () => {
  it('refuses a model with a newer schema version', () => {
    const newer = JSON.stringify({ ...model, schemaVersion: siteModelVersion + 1, later: true });

    expect(() => parseSiteModelText(newer, isSiteModel)).toThrow(ModelTooNewException);
  });

  it('refuses a field that is not public', () => {
    const wrong = JSON.stringify({ ...model, page: { ...model.page, suppressionKey: 'k' } });

    expect(() => parseSiteModelText(wrong, isSiteModel)).toThrow('wrong form at "/page"');
  });

  it('reads a page that a release without sign-up published, and writes it in the shape of today', () => {
    const older = JSON.stringify({ ...toOlderModel(), schemaVersion: 1 });

    expect(parseSiteModelText(older, isSiteModel)).toEqual(model);
  });

  it('reads a model of version 2 as one without a list', () => {
    const older = JSON.stringify({ ...toOlderModel(), schemaVersion: 2 });

    const read = parseSiteModelText(older, isSiteModel);

    expect(read).toMatchObject({ schemaVersion: 3, linkedPages: [] });
    expect(read.page.linkedPagesTitle).toBeNull();
    expect(read.page.isPoweredByHidden).toBe(false);
    expect(read).toEqual(model);
  });

  it('refuses what a read found and no reader may see', () => {
    for (const name of ['problem', 'entityTag', 'readAt']) {
      const line = { ...createLinkedPage('supplier'), [name]: 'x' };
      const wrong = JSON.stringify({ ...model, linkedPages: [line] });
      expect(() => parseSiteModelText(wrong, isSiteModel)).toThrow(
        'wrong form at "/linkedPages/0"',
      );
    }
  });

  it('keeps the address for sign-up, so that a writer without the admin leaves the form on the page', () => {
    const signUp = {
      ...model,
      page: { ...model.page, subscriberUrl: 'https://status-mail.example.net' },
    };

    expect(parseSiteModelText(toSiteModelText(signUp), isSiteModel)).toEqual(signUp);
  });

  it('reads back what it wrote', () => {
    expect(parseSiteModelText(toSiteModelText(model), isSiteModel)).toEqual(model);
  });

  it('writes the same bytes whatever the order of the fields, and keeps the order of lists', () => {
    const reversed = Object.fromEntries(Object.entries(model).reverse()) as object as ISiteModel;

    expect(toSiteModelText(reversed)).toBe(toSiteModelText(model));
    expect(toSiteModelText(model)).toContain('"emergencyIds":["b","a"]');
  });
});
