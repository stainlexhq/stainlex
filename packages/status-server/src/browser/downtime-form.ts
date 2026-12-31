import {
  buildUsualMessage,
  clockTimes,
  describeOverlap,
  describePassedStart,
  downtimeFormWords,
  DowntimeWindowService,
  type IDowntimeWindowReading,
  type IReadWindow,
  LocalTimeService,
  PageTimeService,
  TypedWindowService,
  WindowReadBackService,
} from '@stainlex/status/preview';

import { tellWords } from './tell-words.js';
import { readAudience, showSentence } from './tell-people.js';
import type { IDowntimeNews, IDowntimeSpread } from '../interfaces/i-downtime-telling.js';
import { countPeople, describeDowntimeTold, findDowntimeNews } from './tell-text.js';
import { toWillName } from './will-name.js';

/** The browser's own clock: the form is about the person's now. The server decides with its own. */
const clock = { now: (): Date => new Date() };
const time = new PageTimeService();
const localTime = new LocalTimeService(clock);
const windows = new DowntimeWindowService(
  new TypedWindowService(clock, localTime),
  new WindowReadBackService(),
  localTime,
  time,
);

/** The fields that a person can type wrongly. */
const typedNames = ['startDate', 'startTime', 'length'];

/** @returns the text of a field; empty when the form has no such field. */
function readField(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}

/** Sets a field the person does not see. */
function setHiddenField(form: HTMLFormElement, name: string, value: string): void {
  const field = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (field !== null) {
    field.value = value;
  }
}

/** Puts a text into an element that may not be there, only when it changed: a screen reader reads out every change. */
function setText(root: ParentNode, selector: string, text: string): void {
  const element = root.querySelector(selector);
  if (element !== null && element.textContent !== text) {
    element.textContent = text;
  }
}

/** Shows an element while something holds. */
function show(root: ParentNode, selector: string, isShown: boolean): void {
  root.querySelector(selector)?.toggleAttribute('hidden', !isShown);
}

/** @returns the words beside a box to tick. */
function readLabel(box: HTMLInputElement): string {
  return box.parentElement?.textContent.trim() ?? '';
}

/** @returns the boxes of the components. */
function listBoxes(form: HTMLFormElement): HTMLInputElement[] {
  return [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="part"]')];
}

/** @returns the names of the ticked components, in the page's order. */
function listTickedNames(form: HTMLFormElement): string[] {
  return listBoxes(form)
    .filter(({ checked }) => checked)
    .map(readLabel);
}

/** Keeps "Everything" and the components in step. */
function tickEverything(form: HTMLFormElement, target: EventTarget | null): void {
  const all = form.querySelector<HTMLInputElement>('input[name="all"]');
  if (all === null) {
    return;
  }
  const boxes = listBoxes(form);
  if (target === all) {
    boxes.forEach((box) => {
      box.checked = all.checked;
    });
  }
  all.checked = boxes.every(({ checked }) => checked);
}

/** Shows what is wrong with a field, or that nothing is. */
function showError(form: HTMLFormElement, name: string, text: string | undefined): void {
  const field = form.querySelector(`#${name}`);
  show(form, `[data-error="${name}"]`, text !== undefined);
  setText(form, `[data-error="${name}"] span`, text ?? '');
  if (text === undefined) {
    field?.removeAttribute('aria-invalid');
    field?.removeAttribute('aria-describedby');
  } else {
    field?.setAttribute('aria-invalid', 'true');
    field?.setAttribute('aria-describedby', `${name}-error`);
  }
}

/** @returns what is wrong with a field now. */
function findError({ errors, question }: IDowntimeWindowReading, name: string): string | undefined {
  return name === 'startDate' && question !== null ? question.fieldText : errors.get(name);
}

/** Shows what else is planned on the same components at the same time. */
function showOverlaps(form: HTMLFormElement, window: IReadWindow | null): void {
  const list = form.querySelector('[data-overlaps]');
  if (list === null) {
    return;
  }
  const [startMs, endMs] =
    window === null ? [0, 0] : [Date.parse(window.start.moment), Date.parse(window.end.moment)];
  const boxes = listBoxes(form).filter(({ checked }) => checked);
  const planned = [...form.querySelectorAll<HTMLElement>('template[data-planned]')];
  const ids: string[] = [];
  const lines = planned.flatMap(({ dataset }) => {
    const [scheduledFor, scheduledUntil] = [Number(dataset.start), Number(dataset.end)];
    const shared = boxes.filter(({ value }) => (dataset.parts ?? '').split(' ').includes(value));
    if (scheduledFor >= endMs || scheduledUntil <= startMs || shared.length === 0) {
      return [];
    }
    ids.push(dataset.planned ?? '');
    const names = shared.map(readLabel);
    const moment = { startMs, zoneId: form.dataset.zone ?? '', nowMs: Date.now() };
    const [line, name] = [document.createElement('p'), document.createElement('b')];
    name.textContent = dataset.name ?? '';
    line.append(name, ` ${describeOverlap(time, { names, scheduledFor, scheduledUntil }, moment)}`);
    return [line];
  });
  // As with every text here, a line that stays as it is must not be read out again.
  if (list.textContent !== lines.map(({ textContent }) => textContent).join('')) {
    list.replaceChildren(...lines);
  }
  show(form, '[data-ask="overlaps"]', lines.length > 0);
  setHiddenField(form, 'seenOverlaps', ids.join(' '));
}

/** Shows what is to be said about the start: that it was moved, happens twice, or has passed. */
function showRemarks(
  form: HTMLFormElement,
  { skipped, repeated, window }: IDowntimeWindowReading,
): void {
  // The question of the server was about the values from before.
  show(form, '[data-ask="time"]', false);
  showSkipped(form, skipped);
  showRepeated(form, repeated);
  showPassed(form, window);
}

/** Says that the start does not exist and was moved. */
function showSkipped(form: HTMLFormElement, skipped: IDowntimeWindowReading['skipped']): void {
  show(form, '[data-ask="skipped"]', skipped !== null);
  setText(form, '[data-ask="skipped"] [data-ask-title]', skipped?.title ?? '');
  setText(form, '[data-ask="skipped"] [data-ask-text]', skipped?.text ?? '');
}

/** Asks which one is meant of a start that happens twice. */
function showRepeated(form: HTMLFormElement, repeated: IDowntimeWindowReading['repeated']): void {
  show(form, '[data-ask="repeated"]', repeated !== null);
  setText(form, '[data-ask="repeated"] [data-ask-title]', repeated?.question ?? '');
  setText(form, '[data-which="first"]', repeated?.first ?? '');
  setText(form, '[data-which="second"]', repeated?.second ?? '');
}

/** Asks whether new downtime that starts in the past is running, in place of the button that schedules it. */
function showPassed(form: HTMLFormElement, window: IReadWindow | null): void {
  const passed = form.querySelector('[data-ask="passed"]');
  if (passed === null) {
    return;
  }
  const isPassed = window !== null && window.start.isPast && !window.end.isPast;
  const title = isPassed ? describePassedStart(time, window, Date.now()) : '';
  passed.toggleAttribute('hidden', !isPassed);
  setText(passed, '[data-ask-title]', title);
  for (const planned of form.querySelectorAll('[data-plan]')) {
    planned.toggleAttribute('hidden', isPassed);
  }
}

/** Keeps the preview and the steps beside the form in step with it. */
function showBeside(form: HTMLFormElement, window: IReadWindow | null): void {
  const names = listTickedNames(form);
  setText(
    document,
    '[data-parts-shown]',
    names.length === 0 ? downtimeFormWords.noComponents : names.join(', '),
  );
  show(form, '#part-error', names.length === 0);
  showSwitches(form);
  showWindow(form, window);
  showTold(form, window);
}

/** @returns what saving the form has people told of, as the server finds it. */
function readNews(form: HTMLFormElement, componentIds: readonly string[]): IDowntimeNews {
  const readMessage = (name: string): string => readField(form, name).replaceAll('\r\n', '\n');
  const seenIds = readField(form, 'seen-parts').split(' ');
  const { spread } = form.dataset;
  const isNewsTold = form.dataset.new === undefined && readField(form, 'isTelling') !== '';
  return findDowntimeNews(
    { message: readMessage('message'), componentIds },
    isNewsTold
      ? { message: readMessage('seen-message'), componentIds: seenIds.filter((id) => id !== '') }
      : null,
    spread === undefined ? null : (JSON.parse(spread) as IDowntimeSpread),
  );
}

/** @returns the sentence where people cannot be counted here. */
function describeUncounted({ isJoining }: IDowntimeNews): string {
  return isJoining ? tellWords.uncountedJoining : tellWords.uncounted;
}

/** Says who is told and when, under the form and beside it. */
function showTold(form: HTMLFormElement, window: IReadWindow | null): void {
  const audience = readAudience(form);
  if (audience === null) {
    return;
  }
  const ids = listBoxes(form)
    .filter(({ checked }) => checked)
    .map(({ value }) => value);
  const news = readNews(form, ids);
  const count = countPeople(audience, news.componentIds, news.toldComponentIds);
  const { news: newsText } = form.dataset;
  const isOn = (name: string): boolean => readField(form, name) !== '';
  const told = describeDowntimeTold(
    { count: count ?? 0 },
    {
      startMs: window === null ? null : Date.parse(window.start.moment),
      nowMs: Date.now(),
      isNew: form.dataset.new !== undefined,
      isTelling: isOn('isTelling'),
      hasNews: news.hasNews,
      isJoining: news.isJoining,
      newsMs: newsText === undefined ? null : Number(newsText),
      laterCount: countPeople(audience, ids) ?? 0,
      telling: {
        isReminding: isOn('isReminding'),
        isTellingStart: isOn('isTellingStart'),
        isTellingEnd: isOn('isTellingEnd'),
      },
    },
    ids.length > 0,
  );
  showSentence(form, count === null ? describeUncounted(news) : told.sentence);
  for (const name of ['now', 'before', 'start', 'end'] as const) {
    setText(document, `[data-told="${name}"]`, told[name]);
    show(document, `[data-told-row="${name}"]`, told[name] !== '');
  }
}

/** Says what happens by itself and what a person does, by the switches. */
function showSwitches(form: HTMLFormElement): void {
  const [isStarting, isEnding, isReleasing] = ['isStarting', 'isEnding', 'isReleasing'].map(
    (name) => readField(form, name) !== '',
  ) as [boolean, boolean, boolean];
  const switches = { starting: isStarting, ending: isEnding, releasing: isReleasing };
  for (const [name, isOn] of Object.entries(switches)) {
    show(document, `[data-${name}="yes"]`, isOn);
    show(document, `[data-${name}="no"]`, !isOn);
  }
  const chosen = toWillName(isStarting, isEnding);
  for (const will of form.querySelectorAll<HTMLElement>('[data-will]')) {
    will.hidden = will.dataset.will !== chosen;
  }
}

/** Shows when it is: in the page's time for readers, and in the person's own for what happens next. */
function showWindow(form: HTMLFormElement, window: IReadWindow | null): void {
  const { zone = '', pageZone = '' } = form.dataset;
  const isPassed = form.querySelector('[data-ask="passed"]:not([hidden])') !== null;
  show(document, '[data-steps]', window !== null && !isPassed);
  if (window === null) {
    setText(document, '[data-window]', downtimeFormWords.noWindow);
    return;
  }
  const [startMs, endMs] = [Date.parse(window.start.moment), Date.parse(window.end.moment)];
  setText(document, '[data-window]', time.formatWindow(startMs, endMs, pageZone));
  setText(document, '[data-time="start"]', time.formatClock(startMs, zone));
  setText(document, '[data-time="end"]', time.formatClock(endMs, zone));
  setText(
    document,
    '[data-time="before"]',
    time.formatClock(startMs - clockTimes.remindBeforeMs, zone),
  );
  const teamMs = startMs - clockTimes.tellTeamBeforeMs;
  setText(document, '[data-time="team"]', time.formatClock(teamMs, zone));
  show(document, '[data-team]', teamMs > Date.now());
}

/** Reads the window as the server will, and shows what was understood. */
function readForm(form: HTMLFormElement): IDowntimeWindowReading {
  const typed = {
    startDate: readField(form, 'startDate'),
    startTime: readField(form, 'startTime'),
    which: readField(form, 'which'),
    length: readField(form, 'length'),
  };
  const { zone = '', pageZone = '' } = form.dataset;
  const reading = windows.readWindow(typed, zone, pageZone);
  setText(form, '[data-read-back]', reading.readBack);
  setHiddenField(form, 'readBack', reading.readBack);
  return reading;
}

/**
 * Takes the answer to "Which day is it?" into the date, where the reading follows it. The focus stays on the answer, and so
 * does the question: the arrow keys choose while they move, and may still be on the way to the other day.
 */
function takeChosenDay(form: HTMLFormElement, target: EventTarget | null): void {
  const date = form.querySelector<HTMLInputElement>('#startDate');
  if (date === null || !(target instanceof HTMLInputElement)) {
    return;
  }
  if (target.name === 'startDay') {
    date.value = readLabel(target);
  } else if (target === date) {
    form.querySelector('input[name="startDay"]')?.closest('.message')?.remove();
  }
}

/**
 * Keeps the form of a downtime, and what stands beside it, in step with the typing (F50, look guide §8.1).
 *
 * @param form - the form. It works without this too: then the server asks what this shows.
 */
export function enableDowntimeForm(form: HTMLFormElement): void {
  const message = form.querySelector<HTMLTextAreaElement>('textarea[name="message"]');
  let usualMessage = buildUsualMessage(listTickedNames(form));
  form.addEventListener('input', ({ target }) => {
    tickEverything(form, target);
    takeChosenDay(form, target);
    const isOwnText = message === null || !['', usualMessage].includes(message.value);
    usualMessage = buildUsualMessage(listTickedNames(form));
    if (!isOwnText && target !== message) {
      message.value = usualMessage;
    }
    const reading = readForm(form);
    showRemarks(form, reading);
    showOverlaps(form, reading.window);
    showBeside(form, reading.window);
    // An error goes away while somebody types, and comes when they leave the field.
    typedNames
      .filter((name) => findError(reading, name) === undefined)
      .forEach((name) => showError(form, name, undefined));
  });
  form.addEventListener('change', ({ target }) => {
    const name = target instanceof Element ? target.id : '';
    if (typedNames.includes(name)) {
      showError(form, name, findError(readForm(form), name));
    }
  });
}
