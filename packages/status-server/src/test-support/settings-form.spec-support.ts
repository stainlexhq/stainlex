import type { PageFields } from '@stainlex/status';

import type { ComponentScreens } from './component-screens.spec-support.js';
import { readSentForm } from './sent-page.spec-support.js';

/** What a person changes in the form; `null` takes a tick away. */
export type SettingsChanges = Readonly<Record<string, string | File | null>>;

/** The form of the screen "Look and settings", filled in by its owner without the script. */
export class SettingsForm {
  /** @param screens - the admin. */
  constructor(private readonly screens: ComponentScreens) {}

  /** Fills in the form of an open page, and sends it as a browser without the script does. */
  submit(html: string, changes: SettingsChanges, role = 'owner'): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of readSentForm(html, 'name="linkUrl"').form) {
      form.append(name, value);
    }
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) {
        form.delete(name);
      } else {
        form.set(name, value);
      }
    }
    return this.screens.send('/settings', form, role);
  }

  /** Opens the screen, fills in its form and sends it. */
  async save(changes: SettingsChanges): Promise<Response> {
    return this.submit(await this.screens.openScreen('/settings', 'owner'), changes);
  }

  /** @returns what is saved. */
  readSettings(): Promise<PageFields> {
    return this.screens.content.pageSettings.read('page');
  }

  /** @returns the page in the frame of an open screen. */
  openFrame(html: string): Promise<Response> {
    const path = /<iframe[^>]* src="([^"]+)"/.exec(html)?.[1] ?? '';
    return this.screens.request(path, 'owner', { 'Sec-Fetch-Dest': 'iframe' });
  }
}
