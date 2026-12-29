// The small script of "Add downtime". It keeps the sentences and the preview in step with the form. The server reads
// the same fields by the same rules, so the form works without it.
// In this mockup "now" is 29 December 2026, 14:16 in London, and the page's zone is New York.
const now = Date.UTC(2026, 11, 29, 14, 16);
const minute = 60000;
const wholePage = 298;
const yours = 'Europe/London';
const pages = 'America/New_York';
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function format(at, zone, options) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...options }).format(at);
}
const clock = (at, zone) => format(at, zone, { hour: '2-digit', minute: '2-digit' });
const day = (at, zone) => format(at, zone, { weekday: 'long' });
const date = (at, zone) => format(at, zone, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
const offset = (at) => (format(at, yours, { timeZoneName: 'longOffset' }).includes('+01') ? 60 : 0);
const joined = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const monthOf = (word) => (/^[a-z]{3,9}\.?$/.test(word) ? months.indexOf(word.slice(0, 3)) + 1 : 0);

/** The day as `YYYY-MM-DD`, or null when it does not exist. */
function toDay(year, month, dayOfMonth) {
  const at = new Date(Date.UTC(year, month - 1, dayOfMonth));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === Number(dayOfMonth) ? at.toISOString().slice(0, 10) : null;
}

/** A day without a year is the next one. */
function toNextDay(month, dayOfMonth) {
  const today = new Date(now).toISOString().slice(0, 10);
  const thisYear = toDay(2026, month, dayOfMonth);
  return thisYear && thisYear >= today ? thisYear : toDay(2027, month, dayOfMonth);
}

/** Reads "10 Jan 2027" and the other forms in the guide. Null: not a date, or one with two readings. */
function readDate(typed) {
  const text = typed.trim().toLowerCase().replace(/,/g, ' ').replace(/(\d)(st|nd|rd|th)\b/, '$1').replace(/\s+/g, ' ');
  if (text === 'today') return new Date(now).toISOString().slice(0, 10);
  if (text === 'tomorrow') return new Date(now + 1440 * minute).toISOString().slice(0, 10);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return toDay(iso[1], iso[2], iso[3]);
  const numbers = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text);
  if (numbers) {
    const [first, second, year] = numbers.slice(1).map(Number);
    if (first > 12 || first === second) return toDay(year, second, first);
    return second > 12 ? toDay(year, first, second) : null;
  }
  const words = text.split(' ');
  const named = weekdays.indexOf(words[0].slice(0, 3));
  const isWeekday = named >= 0 && words.length > 2;
  if (isWeekday) words.shift();
  const [month, dayOfMonth] = monthOf(words[0]) ? [monthOf(words[0]), words[1]] : [monthOf(words[1] ?? ''), words[0]];
  if (!month || !/^\d{1,2}$/.test(dayOfMonth) || words.length > 3) return null;
  if (words[2] !== undefined && !/^\d{4}$/.test(words[2])) return null;
  const found = words[2] ? toDay(words[2], month, dayOfMonth) : toNextDay(month, dayOfMonth);
  return isWeekday && found && new Date(found).getUTCDay() !== named ? null : found;
}

/** Reads "22:00", "22.00", "2200", "10 pm" and "10:30pm" as `HH:mm`. */
function readTime(typed) {
  const match = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*([ap]m)?$/.exec(typed.trim().toLowerCase());
  if (!match || (!match[2] && !match[3])) return null;
  const isTwelveHour = Boolean(match[3]);
  const hour = Number(match[1]);
  const minutes = match[2] ?? '00';
  if (Number(minutes) > 59 || (isTwelveHour ? hour < 1 || hour > 12 : hour > 23)) return null;
  const hours = isTwelveHour ? (hour % 12) + (match[3] === 'pm' ? 12 : 0) : hour;
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

/** A wall-clock time in London as a moment: the first one if it happens twice, moved forward if it does not exist. */
function toMoment(dateText, timeText) {
  const wall = Date.parse(`${dateText}T${timeText}Z`);
  const summer = wall - 60 * minute;
  return offset(summer) === 60 ? summer : wall;
}

/** What was understood, in your zone, in UTC and in the page's zone. */
function readBack(start, end) {
  const isChange = offset(start) !== offset(end);
  const withOffset = (at) => clock(at, yours) + (isChange ? ` (UTC+${offset(at) / 60})` : '');
  const withDay = (at, zone) => clock(at, zone) + (day(at, zone) !== day(start, yours) ? ` on ${day(at, zone)}` : '');
  const until = withOffset(end) + (day(end, yours) !== day(start, yours) ? ` on ${date(end, yours)}` : '');
  const year = format(start, yours, { year: 'numeric' });
  return `${date(start, yours)} ${year}, ${withOffset(start)} to ${until}. ${withDay(start, 'UTC')} UTC. ${withDay(start, pages)} in New York, the page's time.`;
}

/** Shows or clears the error under a field, once the person has left it. */
function check(form, name, isRead, message) {
  const field = form.elements[name];
  const error = form.querySelector(`[data-error=${name}]`);
  error.hidden = isRead;
  error.querySelector('span').textContent = isRead ? '' : message;
  if (isRead) field.removeAttribute('aria-invalid');
  else field.setAttribute('aria-invalid', 'true');
}

function update(form) {
  const field = form.elements;
  const view = form.closest('.view');
  const show = (name, text) => (view.querySelector(`[data-show=${name}]`).textContent = text);
  const names = [...form.querySelectorAll('[name=part]:checked')].map((box) => box.value);
  show('title', field.title.value || 'Your title');
  show('parts', names.length ? names.join(', ') : 'No components yet');
  show('message', field.message.value || 'Your message');

  const typedDate = readDate(field.date.value);
  const typedTime = readTime(field.time.value);
  const zones = form.querySelector('[data-zones]');
  if (!typedDate || !typedTime) {
    zones.textContent = '';
    field.readBack.value = '';
    view.querySelector('[data-steps]').hidden = true;
    show('when', 'No date yet');
    return;
  }
  const isSecond = form.querySelector('[name=which][value=second]')?.checked;
  const start = toMoment(typedDate, typedTime) + (isSecond ? 60 * minute : 0);
  const end = start + Number(field.len.value) * minute;
  zones.textContent = readBack(start, end);
  field.readBack.value = zones.textContent;
  view.querySelector('[data-steps]').hidden = false;
  show('when', `${date(start, pages)}, ${clock(start, pages)} to ${clock(end, pages)}`);

  const isOn = (name) => field[name]?.checked;
  const isReminded = isOn('tellBefore') && start - now >= (isOn('tellNow') ? 120 : 60) * minute;
  for (const step of view.querySelectorAll('[data-step]')) {
    const before = Number(step.dataset.step);
    step.querySelector('time').textContent = clock(step.dataset.step === 'end' ? end : start - before * minute, yours);
    step.hidden = before === 60 ? !isReminded : before === 180 && start - now < 180 * minute;
  }
  if (form.dataset.email === '0') return;

  view.querySelector('[data-tell=now]').hidden = !isOn('tellNow');
  view.querySelector('[data-tell=start]').hidden = !isOn('tellStart') || start <= now;
  view.querySelector('[data-tell=end]').hidden = !isOn('tellEnd');

  const people = wholePage + [...form.querySelectorAll('[name=part]:checked')].reduce((sum, box) => sum + Number(box.dataset.people), 0);
  for (const count of view.querySelectorAll('[data-people-count]')) count.textContent = names.length ? `${people} people` : 'Subscribers';
  const moments = [
    isOn('tellNow') && 'now',
    isReminded && '1 hour before',
    isOn('tellStart') && start > now && 'at the start',
    isOn('tellEnd') && 'at the end',
  ].filter(Boolean);
  const will = form.querySelector('[data-will]');
  if (names.length === 0) will.textContent = 'Tick a component to see how many people will be told.';
  else will.textContent = moments.length ? `${people} people will be told ${joined(moments)}.` : 'Nobody will be told by email.';
}

for (const form of document.querySelectorAll('form[data-downtime]')) {
  const field = form.elements;
  let isOwnText = false;
  field.message.addEventListener('input', () => (isOwnText = true));
  field.date.addEventListener('change', () => {
    const message = /^\d{1,2}[/.]\d{1,2}[/.]\d{4}$/.test(field.date.value.trim())
      ? `${field.date.value} can be read in two ways. Write the month as a word, like 10 Jan 2027.`
      : `"${field.date.value}" is not a date we can read. Write it like 10 Jan 2027.`;
    check(form, 'date', readDate(field.date.value) !== null, message);
  });
  field.time.addEventListener('change', () => {
    check(form, 'time', readTime(field.time.value) !== null, `"${field.time.value}" is not a time we can read. Write it like 22:00.`);
  });
  form.addEventListener('input', (event) => {
    const parts = [...form.querySelectorAll('[name=part]')];
    if (event.target.name === 'all') parts.forEach((box) => (box.checked = event.target.checked));
    if (event.target.name === 'part') field.all.checked = parts.every((box) => box.checked);
    if (!isOwnText) {
      const names = parts.filter((box) => box.checked).map((box) => box.value);
      field.message.value = names.length
        ? `We are doing planned work on ${joined(names)}. ${names.length > 1 ? 'They' : 'It'} may be unavailable during this time.`
        : '';
    }
    update(form);
  });
}
