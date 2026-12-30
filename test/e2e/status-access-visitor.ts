import type { HeadlessBrowser } from './headless-browser.ts';

/** What a person fills in, by the field's name: a text, the chosen value, or whether a box is ticked. */
export type FieldValues = Readonly<Record<string, string | boolean>>;

/** A person who uses the admin in a browser. */
export class AdminVisitor {
  /**
   * @param browser - the browser, which is signed in.
   * @param address - where the admin is, without a slash at the end.
   */
  constructor(
    readonly browser: HeadlessBrowser,
    readonly address: string,
  ) {}

  /** Opens a screen. */
  async open(path: string): Promise<void> {
    await this.browser.goTo('about:blank');
    await this.browser.goTo(`${this.address}${path}`);
  }

  /** Fills in fields of the form around an element, as typing does. */
  async fill(selector: string, values: FieldValues): Promise<void> {
    await this.browser.evaluate(`(() => {
      const form = document.querySelector(${JSON.stringify(selector)}).closest('form');
      for (const [name, value] of Object.entries(${JSON.stringify(values)})) {
        const fields = [...form.querySelectorAll('[name="' + name + '"]')];
        const field = fields.find((one) => one.type === 'radio' && one.value === value) ?? fields[0];
        if (field === undefined) throw new Error('no field ' + name);
        if (/^(checkbox|radio)$/.test(field.type)) field.checked = value !== false;
        else field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
  }

  /**
   * Fills in a form and presses a button of it, past what the browser itself would ask for, and waits for the answer.
   *
   * @param selector - the button.
   * @param values - what is filled in first.
   */
  async submit(selector: string, values: FieldValues = {}): Promise<void> {
    await this.fill(selector, values);
    await this.browser.evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      window.isLeft = true;
      button.form.noValidate = true;
      button.form.requestSubmit(button);
    })()`);
    await this.browser.waitFor("window.isLeft === undefined && document.readyState === 'complete'");
    // The browser gives the focus to the element that asks for it when it draws the page.
    await this.browser.evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))',
    );
  }

  /** Fails when nothing that a selector finds is in sight: then the page is not in the state it should be in. */
  async requireSight(selector: string): Promise<void> {
    await this.browser.waitFor(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].some((one) => one.checkVisibility())`,
    );
  }

  /** Opens what is folded away. */
  async unfold(selector: string): Promise<void> {
    await this.browser.evaluate(
      `document.querySelectorAll(${JSON.stringify(selector)}).forEach((fold) => { fold.open = true; })`,
    );
  }
}
