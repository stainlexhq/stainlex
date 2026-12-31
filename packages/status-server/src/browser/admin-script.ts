import { enableApiTrial } from './api-trial.js';
import { enableCopying } from './copy-button.js';
import { enableDowntimeForm } from './downtime-form.js';
import { keepElapsedTimes } from './elapsed-time.js';
import { forgetSentDrafts, keepDraft, restoreDraft } from './form-draft.js';
import { helpSending } from './form-sending.js';
import { enableIncidentPreview } from './incident-preview.js';
import { enableListFilter } from './list-filter.js';
import { keepLive } from './live-part.js';
import { tellZone } from './person-zone.js';
import { enableResolvedText } from './resolved-text.js';
import { enableDragging } from './row-dragging.js';
import { helpSettingsFields } from './settings-fields.js';
import { enableIncidentTelling } from './tell-people.js';
import { helpTimeZoneField } from './time-zone-field.js';

/**
 * The admin's script (F50, look guide §2). Every form works without it: it only shows sooner what a press will do, and lets
 * a mouse drag a row where the buttons move it step by step.
 */

/** @returns the closest element around an event's target that a selector finds. */
function findAround(event: Event, selector: string): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
}

/** Brings the button of a row forward while the row's list says something else than the page. */
function markChangedRow(list: HTMLSelectElement): void {
  const isChanged = list.selectedOptions[0]?.defaultSelected === false;
  const button = list.closest('[data-row]')?.querySelector('button');
  button?.classList.toggle('button-secondary', !isChanged);
  button?.classList.toggle('button-quiet', !isChanged);
}

/** Copies a field's text into the preview of what readers will see. */
function mirrorField(field: HTMLInputElement): void {
  for (const mirror of document.querySelectorAll<HTMLElement>('[data-mirror]')) {
    if (mirror.dataset.mirror === field.name) {
      mirror.textContent = field.value;
    }
  }
}

/** Closes a question that was answered with no, without loading the screen again. */
function closeQuestion(event: Event): void {
  const question = findAround(event, '[data-keep]')?.closest('details');
  if (question) {
    event.preventDefault();
    question.open = false;
    question.querySelector('summary')?.focus();
  }
}

/** Closes the menu of a phone when the Tab key leaves it: what comes next is behind it, where nobody sees the focus. */
function closeLeftMenu({ target, relatedTarget }: FocusEvent): void {
  const menu = target instanceof Element ? target.closest<HTMLElement>('#menu:popover-open') : null;
  if (menu === null || !(relatedTarget instanceof HTMLElement) || menu.contains(relatedTarget)) {
    return;
  }
  // The button closes it by itself, and would open it again.
  if (relatedTarget.getAttribute('popovertarget') !== menu.id) {
    menu.hidePopover();
  }
}

tellZone();
forgetSentDrafts();
// What was typed before comes first, and is shown once everything else listens.
const restoredForms = [
  ...document.querySelectorAll<HTMLFormElement>('form[data-draft-fresh]'),
].filter(restoreDraft);

document.addEventListener('click', closeQuestion);
document.addEventListener('focusout', closeLeftMenu);
document.addEventListener('input', ({ target }) => {
  if (target instanceof HTMLSelectElement) {
    markChangedRow(target);
  } else if (target instanceof HTMLInputElement) {
    mirrorField(target);
  }
});
document.querySelectorAll<HTMLFormElement>('form[data-order]').forEach(enableDragging);
document.querySelectorAll<HTMLElement>('[data-filter]').forEach(enableListFilter);
helpSettingsFields();
helpTimeZoneField();
document.querySelector('.drag-hint')?.toggleAttribute('hidden', false);
document.querySelectorAll<HTMLFormElement>('form[data-downtime]').forEach(enableDowntimeForm);
// Before the preview, which reads the message once this has filled it.
document.querySelectorAll<HTMLFormElement>('form[data-incident]').forEach(enableResolvedText);
document.querySelectorAll<HTMLFormElement>('form[data-incident]').forEach(enableIncidentPreview);
document.querySelectorAll<HTMLFormElement>('form[data-incident]').forEach(enableIncidentTelling);
document.querySelectorAll<HTMLFormElement>('form[data-draft]').forEach(keepDraft);
restoredForms.forEach((form) => form.dispatchEvent(new Event('input')));
document.querySelectorAll<HTMLElement>('[data-copy]').forEach(enableCopying);
document.querySelectorAll<HTMLElement>('[data-api-trial]').forEach(enableApiTrial);
if (document.querySelector('[data-live]') !== null) keepLive();
keepElapsedTimes();
helpSending();
