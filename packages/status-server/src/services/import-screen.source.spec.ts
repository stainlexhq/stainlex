import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { instatusLogo } from '../constants/instatus-logo.constant.js';
import { statuspageLogo } from '../constants/statuspage-logo.constant.js';
import {
  importForms,
  ImportScreens,
  instatusStartPath,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

/** It looks like one of Instatus by its beginning, and opens nothing. */
const keyOfInstatus = 'inst_sk_invented';

let screens: ImportScreens;

beforeEach(async () => {
  screens = await ImportScreens.start();
});

afterEach(() => screens.close());

/** @returns where the services on the first screen lead, each with its name. */
function listServices(html: string): ReadonlyArray<readonly [string, string]> {
  const links = html.matchAll(/<a class="row-title" href="([^"]*)">(.*?)<\/a>/gsu);
  return [...links].map(([, address = '', name = '']) => [
    address.replaceAll('&amp;', '&'),
    readWords(name).trim(),
  ]);
}

describe('the service that a page is imported from (F50, task 1910)', () => {
  it('asks which service, and says where its key is made', async () => {
    const first = await screens.readHtml();
    expect(readWords(first)).toContain('Import your status page');
    // Nobody has seen that the role Member is enough, only that Editor is not.
    expect(readWords(first)).toContain('it needs more than the role Editor');
    expect(first).not.toContain('name="apiKey"');
    const services = listServices(first);
    expect(services.map(([, name]) => name)).toEqual(['Atlassian Statuspage', 'Instatus']);
    const [[statuspage = ''] = [], [instatus = ''] = []] = services;

    expect(await screens.readText(statuspage)).toContain('An owner of your Statuspage account');
    const start = await screens.readHtml(instatus);
    const text = readWords(start);
    expect(text).toContain('API key of Instatus');
    expect(text).toContain('under Developer, New key');
    expect(text).toContain('Choose the role Member');
    expect(start).toContain('href="https://instatus.com/help/api"');
    expect(text.match(/Statuspage/gu)).toBeNull();
  });

  it('lets whoever comes from the set-up page choose no second time', async () => {
    const setUp = await screens.readHtml('/set-up');
    const [statuspage = '', instatus = ''] = [...setUp.matchAll(/href="(\/import[^"]*)"/gu)].map(
      ([, address = '']) => address,
    );
    expect(await screens.readText(statuspage)).toContain('API key of Statuspage');
    expect(await screens.readText(instatus)).toContain('API key of Instatus');
  });

  it('leads back to the choice of the service', async () => {
    for (const path of [statuspageStartPath, instatusStartPath]) {
      const [, back = ''] =
        /href="([^"]*)">Is your page at another service/u.exec(await screens.readHtml(path)) ?? [];
      const choice = listServices(await screens.readHtml(back.replaceAll('&amp;', '&')));
      expect(choice).toHaveLength(2);
    }
  });

  it('sends no key of Instatus to Statuspage', async () => {
    const answer = await screens.post(
      importForms.read,
      { apiKey: keyOfInstatus },
      statuspageStartPath,
    );
    expect(answer.status).toBe(422);
    const html = await answer.text();
    expect(readWords(html)).toContain('This is a key of Instatus, so it was not sent.');
    expect(html).not.toContain(keyOfInstatus);
    await screens.finishWork();
    expect(screens.statuspage.paths).toEqual([]);
  });

  it('says of Instatus what comes over, what stays, and what will be asked', async () => {
    const text = await screens.readText(instatusStartPath);
    const sentences = [
      'components, uptime, incidents, maintenances, templates and confirmed subscribers',
      'Drafts of postmortems, general notices, translations and your own CSS and HTML stay at Instatus.',
      'People who follow in Slack or Discord must subscribe again',
      'Incidents and components that your page does not show stay there too.',
      'Instatus does not say who has left',
      'Instatus does not say who was',
    ];
    expect(sentences.filter((sentence) => !text.includes(sentence))).toEqual([]);
    expect(text).not.toMatch(/emails about|\b(?:safe|secure|sandboxed)\b/iu);
  });

  it('shows the mark of each service beside its name, and never that of the other', async () => {
    const [first, start] = [await screens.readHtml(), await screens.readHtml(instatusStartPath)];
    for (const mark of [statuspageLogo, instatusLogo]) {
      expect(first.split(mark.toString())).toHaveLength(2);
    }
    expect(first).toContain(`">${statuspageLogo.toString()}Atlassian Statuspage</span></a>`);
    expect(first).toContain(`">${instatusLogo.toString()}Instatus</span></a>`);
    expect(start).toContain(`${instatusLogo.toString()}Instatus</span></h1>`);
    expect(start).not.toContain(statuspageLogo.toString());
  });
});
