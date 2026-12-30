import { type PageBrand, PageTheme } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import { AdminAssetService } from './admin-asset.service.js';
import { AdminFormService } from './admin-form.service.js';
import { renderMessage } from './admin-message.function.js';
import { AdminShellService } from './admin-shell.service.js';
import { safeHtml } from './safe-html.function.js';

const forms = new AdminFormService();
const brand: PageBrand = {
  name: 'Larkmoor & Co',
  theme: PageTheme.dark,
  logoKey: null,
  darkLogoKey: null,
  isNameInLogo: false,
  accentColour: null,
  faviconKey: null,
};
const shell = new AdminShellService(await AdminAssetService.create(), forms, {
  readBrand: (): Promise<PageBrand> => Promise.resolve(brand),
});
const owner = {
  id: 'member-1',
  name: 'Ines <Falk>',
  role: MemberRole.owner,
  formToken: 'token-1',
  hasRecentSignIn: true,
};
const screen: IAdminScreen = {
  title: 'Home',
  brand,
  publicUrl: 'https://status.example.com',
  menuPath: '/',
  member: owner,
  actions: null,
  content: safeHtml`<p>content</p>`,
};
const field = { name: 'title', label: 'Title', value: '"<b>', maxLength: 255, isRequired: true };

/** @returns the labels of the menu's lines that lead to a screen. */
function readMenu(role: MemberRole): string[] {
  const page = shell.renderScreen({ ...screen, member: { ...owner, role } }).toString();
  return [...page.matchAll(/<li><a href="\/[a-z-]*".*?<\/svg>([A-Z][a-z ]+)<\/a>/g)].map(
    ([, label = '']) => label,
  );
}

describe('AdminShellService and AdminFormService (F50, task 1745)', () => {
  it('shows in the menu the screens a role opens, and marks the current one', () => {
    const page = shell.renderScreen(screen).toString();

    expect(readMenu(MemberRole.viewer)).toEqual([
      'Home',
      'Incidents',
      'Downtime',
      'Components',
      'Status hub',
      'Change log',
      'Templates',
      'Subscribers',
    ]);
    expect(readMenu(MemberRole.owner)).toContain('People and keys');
    expect(page.match(/aria-current="page"/g)).toHaveLength(1);
    expect(page).toContain('<a href="/" aria-current="page">');
    expect(page).toContain('<title>Home | Larkmoor &amp; Co admin</title>');
    expect(page).toContain('Ines &lt;Falk&gt;<span class="admin-role">Owner</span>');
  });

  it('gives the focus to what the last action did, unless a field has it', () => {
    const words = { title: 'Saved.', text: 'It is on the page.' };

    expect(renderMessage({ tone: 'done', ...words }).toString()).toContain(
      '<div class="message" role="status" tabindex="-1" autofocus>',
    );
    expect(renderMessage({ tone: 'bad', ...words, isQuiet: true }).toString()).toContain(
      '<div class="message message-bad" role="alert">',
    );
  });

  it('begins at the first choice of a group with an error', () => {
    const options = ['one', 'two'].map((value) => ({ value, label: value }));
    const group = { name: 'role', label: 'Role', options, chosen: ['two'], error: 'Choose one.' };

    for (const html of [forms.renderSegments(group), forms.renderCheckboxes(group)]) {
      expect(html.toString()).toMatch(/value="one" autofocus>/);
      expect(html.toString().match(/ autofocus/g)).toHaveLength(1);
    }
  });

  it('has the way to report a problem on every screen, for whoever may', () => {
    const render = (role: MemberRole): string =>
      shell.renderScreen({ ...screen, member: { ...owner, role } }).toString();

    expect(render(MemberRole.editor)).toContain('admin-report" href="/incidents/new"');
    expect(render(MemberRole.viewer)).not.toContain('/incidents/new');
    // The menu's two groups, and the lines about the public page and the person.
    expect(render(MemberRole.editor).match(/<ul>/g)).toHaveLength(3);
  });

  it('signs out with a post that carries the token, not with a link', () => {
    expect(shell.renderScreen(screen).toString()).toContain(
      '<form method="post" action="/sign-out"><input type="hidden" name="formToken" value="token-1">',
    );
  });

  it('writes no style and no script into a page but the address of our own, so that the policy can refuse them', async () => {
    const pages = [
      shell.renderScreen({ ...screen, content: forms.renderTextField({ ...field, error: 'No' }) }),
      await shell.renderDoor('No', safeHtml`<p>Nothing</p>`),
    ];

    for (const page of pages) {
      expect(page.toString()).not.toMatch(
        /<style|<script(?! src="\/assets\/[0-9a-f]{32}\.js" defer><\/script>)|\sstyle=|\son[a-z]+=|javascript:/i,
      );
    }
  });

  it('draws only the icons a page uses', async () => {
    const page = (await shell.renderDoor('No', safeHtml`<p>Nothing</p>`)).toString();
    const screenPage = shell.renderScreen(screen).toString();

    expect(page).not.toContain('<symbol');
    for (const [, name = ''] of screenPage.matchAll(/href="#(icon-[A-Za-z]+)"/g)) {
      expect(screenPage).toContain(`<symbol id="${name}"`);
    }
    expect(screenPage).not.toContain('id="icon-degraded"');
  });

  it('puts the token into every form', () => {
    const form = forms.renderForm({
      path: '/components',
      member: owner,
      sections: [forms.renderTextField(field)],
      consequence: 'It is on the page in about a minute.',
      buttonLabel: 'Save',
    });

    expect(form.toString()).toContain('<form class="panel" method="post" action="/components" ');
    expect(form.toString()).toContain('name="formToken" value="token-1"');
  });

  it('keeps what was typed and ties the help and the error to the field', () => {
    const noted = { ...field, hint: 'Short', error: 'Too long' };

    expect(forms.renderTextField(noted).toString()).toBe(
      '<div><label class="label" for="title">Title</label><input class="input" type="text" id="title" name="title" ' +
        'value="&quot;&lt;b&gt;" maxlength="255" required aria-describedby="title-hint title-error" aria-invalid="true" autofocus>' +
        '<p class="field-error" id="title-error"><svg class="icon" aria-hidden="true"><use href="#icon-major"/></svg>' +
        '<span>Too long</span></p><p class="hint" id="title-hint">Short</p></div>',
    );
    expect(forms.renderTextArea({ ...field, value: '\nline' }).toString()).toContain(
      '>\n\nline</textarea>',
    );
  });

  it('marks the chosen values of a list, of boxes and of words', () => {
    const choice = {
      name: 'state',
      label: 'State',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      chosen: ['b'],
    };

    expect(forms.renderSelect(choice).toString()).toContain('<option value="b" selected>B');
    expect(forms.renderCheckboxes(choice).toString()).toContain('name="state" value="b" checked>B');
    expect(forms.renderSegments(choice).toString()).toContain('value="b" checked><span>B</span>');
    expect(forms.renderSegments(choice).toString()).toContain('value="a"><span>A</span>');
  });
});
