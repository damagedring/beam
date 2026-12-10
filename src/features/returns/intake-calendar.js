import { intakeLocalDay } from './intake-model.js';

export function createIntakeCalendar({ document, locale, onSelect }) {
  const strip = document.getElementById('returnIntakeDays');
  const calendar = document.getElementById('returnIntakeCalendar');
  const month = document.getElementById('returnIntakeMonth');
  const todayButton = document.getElementById('returnIntakeToday');
  let today = '', selected = '', language = '', counts = new Map(), buttons = new Map();
  const chosen = () => buttons.get(selected);
  function mark() {
    for (const [day, button] of buttons) {
      const marked = counts.has(day);
      button.setAttribute('aria-pressed', String(day === selected));
      button.tabIndex = day === selected ? 0 : -1;
      button.classList.toggle('has-intake', marked);
      button.setAttribute('aria-label', button.dataset.label + (marked ? (locale() === 'ko-KR' ? ', 입고 기록 있음' : ', has intake records') : ''));
    }
    const date = chosen()?.dataset.date;
    if (date) month.textContent = new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'long' }).format(new Date(Number(date)));
  }
  function center(button) {
    if (button) strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2;
  }
  function select(day) {
    if (!buttons.has(day)) return;
    selected = day;
    mark();
    center(chosen());
    onSelect();
  }

  function refresh(reset = false) {
    const now = new Date(), key = intakeLocalDay(now);
    const nextLanguage = locale();
    if (!reset && key === today && nextLanguage === language) return;
    const focused = strip.contains(document.activeElement);
    if (reset || !selected || selected === today) selected = key;
    today = key;
    language = nextLanguage;
    calendar.setAttribute('aria-label', language === 'ko-KR' ? '입고 기록 날짜' : 'Intake record date');
    const weekday = new Intl.DateTimeFormat(language, { weekday: 'short' });
    const full = new Intl.DateTimeFormat(language, { weekday: 'long', month: 'long', day: 'numeric' });
    buttons = new Map();
    const fragment = document.createDocumentFragment();
    for (let offset = -30; offset <= 3; offset++) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
      const day = intakeLocalDay(date);
      const button = document.createElement('button'), week = document.createElement('span'), number = document.createElement('strong');
      button.type = 'button';
      button.className = 'intake-calendar-day';
      button.dataset.date = String(date.getTime());
      button.dataset.day = day;
      button.dataset.label = full.format(date);
      if (day === today) button.setAttribute('aria-current', 'date');
      week.textContent = weekday.format(date);
      number.textContent = String(date.getDate());
      button.append(week, number);
      button.onclick = () => select(day);
      buttons.set(day, button);
      fragment.append(button);
    }
    if (!buttons.has(selected)) selected = today;
    strip.replaceChildren(fragment);
    mark();
    center(chosen());
    if (focused) chosen()?.focus({ preventScroll: true });
  }

  todayButton.onclick = () => { refresh(); select(today); };
  strip.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const button = event.key === 'ArrowLeft' ? event.target.previousElementSibling : event.target.nextElementSibling;
    if (!button?.dataset.day) return;
    event.preventDefault();
    select(button.dataset.day);
    button.focus({ preventScroll: true });
  };

  return { refresh, reveal: () => center(chosen()), setCounts(value) { counts = value; mark(); }, day: () => selected };
}
