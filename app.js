const tg = window.Telegram?.WebApp;
const screen = document.getElementById('screen');
const header = document.getElementById('header');
const navigation = document.getElementById('navigation');
const progress = document.getElementById('progress');
const tabs = [
  ['week', 'Неделя', '▦'], ['day', 'Мой день', '◷'], ['clients', 'Клиенты', '♙'],
  ['profi', 'Профи', '◇'], ['more', 'Ещё', '⋯']
];
const titles = Object.fromEntries([...tabs.map(([id, label]) => [id, label]), ['settings', 'Настройки'],
  ['rinks', 'Катки'], ['money', 'Деньги'], ['profi-new', 'Новая заявка']]);
const screens = {};
const state = { boot: null, requests: 0, route: '' };
let activeRender = 0;
let mainHandler;

function el(tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  return element;
}
function group(className, ...children) {
  const container = el('div', null, className);
  container.append(...children.filter(Boolean));
  return container;
}
function button(title, action, className) {
  const item = el('button', title, className);
  item.type = 'button';
  item.addEventListener('click', action);
  return item;
}
function link(title, url, className = 'action') {
  if (!url || !/^(https:\/\/|tel:\+)/i.test(url)) return null;
  const item = el('a', title, className);
  item.href = url;
  if (url.startsWith('https://')) {
    item.target = '_blank';
    item.rel = 'noopener noreferrer';
  }
  return item;
}
function field(title, name, type = 'text', value = '', options = {}) {
  const input = document.createElement(['textarea', 'select'].includes(type) ? type : 'input');
  if (input.tagName === 'INPUT') input.type = type;
  input.name = name;
  if (type === 'select') {
    for (const [key, label] of options.choices) input.add(new Option(label, key));
  }
  if (type === 'checkbox') input.checked = Boolean(value);
  else input.value = value ?? '';
  const { choices, ...attributes } = options;
  Object.assign(input, attributes);
  const label = el('label', null, type === 'checkbox' ? 'check' : '');
  label.append(el('span', title), input);
  return label;
}
function values(form) {
  return Object.fromEntries(Array.from(form.elements).filter(input => input.name).map(input =>
    [input.name, input.type === 'checkbox' ? input.checked : input.value]));
}
function notice(text, retry) {
  return group('notice stack', el('p', text, retry ? 'danger' : 'muted'),
    retry && button('Повторить', retry));
}
function haptic(type = 'light') {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch (_) {}
}
function confirmAction(text) {
  return new Promise(resolve => {
    if (tg?.initData && tg.isVersionAtLeast?.('6.2')) tg.showConfirm(text, resolve);
    else resolve(window.confirm(text));
  });
}
async function api(action, payload = {}) {
  if (!tg?.initData) throw new Error('Откройте «Кабинет» через меню чата с ботом.');
  if (!API_URL) throw new Error('В Mini App ещё не задан адрес Apps Script.');
  progress.hidden = false;
  state.requests++;
  try {
    const response = await fetch(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, initData: tg.initData, payload })
    });
    if (!response.ok) throw new Error('Сервер недоступен. Проверьте развёртывание Apps Script.');
    const result = await response.json();
    if (!result.ok) throw new Error(result.error);
    return result.data;
  } finally {
    if (!--state.requests) progress.hidden = true;
  }
}
function go(target) {
  haptic();
  if (location.hash === '#' + target) render();
  else location.hash = target;
}
function route() {
  const start = tg?.initDataUnsafe?.start_param;
  return (location.hash.slice(1) || start || 'week').split('/');
}
function setMainButton(handler, label = 'Сохранить') {
  if (!tg?.MainButton) return;
  if (mainHandler) tg.MainButton.offClick(mainHandler);
  mainHandler = handler;
  if (handler) tg.MainButton.setText(label).onClick(handler).show();
  else tg.MainButton.hide();
}
function formActions(form, save, label = 'Сохранить') {
  const error = el('p', null, 'danger');
  error.setAttribute('role', 'alert');
  const submit = el('button', label, 'primary');
  submit.type = 'submit';
  let busy = false;
  const onSubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    submit.disabled = true;
    submit.textContent = label;
    error.textContent = '';
    try { await save(values(form)); haptic(); }
    catch (failure) {
      error.textContent = failure.message;
      submit.textContent = 'Повторить';
    }
    finally { busy = false; submit.disabled = false; }
  };
  form.append(error, submit);
  form.addEventListener('submit', onSubmit);
  form.dataset.mainButton = label;
  return form;
}
function displayNav(id) {
  const active = id.startsWith('profi') ? 'profi' : id.startsWith('client') ? 'clients'
    : id.startsWith('lesson') ? 'week' : tabs.some(([key]) => key === id) ? id : 'more';
  navigation.replaceChildren(...tabs.map(([key, title, icon]) => {
    const item = button(title, () => go(key));
    item.prepend(el('span', icon, 'nav-icon'));
    if (key === active) item.setAttribute('aria-current', 'page');
    return item;
  }));
  if (tabs.some(([key]) => key === id)) tg?.BackButton?.hide();
  else tg?.BackButton?.show();
}
async function render() {
  const request = ++activeRender;
  const [id, ...params] = route();
  state.route = id;
  setMainButton(null);
  header.replaceChildren(el('h1', titles[id] || 'Кабинет тренера'));
  screen.replaceChildren(notice('Загрузка…'));
  try {
    state.boot ||= await api('bootstrap');
    if (request !== activeRender) return;
    displayNav(id);
    const output = await (screens[id] || (() => notice('Записей пока нет.')))(...params);
    if (request === activeRender) {
      screen.replaceChildren(output);
      const form = screen.querySelector('form[data-main-button]');
      if (form && tg?.initData) setMainButton(() => form.requestSubmit(), form.dataset.mainButton);
    }
  } catch (error) {
    if (request === activeRender) screen.replaceChildren(notice(error.message, render));
  }
}
const settingsLabels = {
  lesson_duration_min: 'Длительность занятия, мин', default_price: 'Цена занятия, ₽',
  profi_deadline_days: 'Срок отмены комиссии, дней', profi_remind_days_before: 'Напоминать о комиссии за столько дней (через запятую)',
  inactive_days: 'Активный без занятий, дней', new_no_second_lesson_days: 'Новый без второго занятия, дней',
  pause_remind_days_before: 'Напомнить о возвращении за столько дней', former_suggest_days: 'Предложить перевод в бывшие через столько дней',
  former_campaign_dates: 'Даты для бывших (ММ-ДД, через запятую)', evening_plan_time: 'Вечерний план',
  before_lesson_min: 'Напомнить о занятии за столько минут', after_lesson_min: 'Спросить итог через столько минут',
  daily_tasks_time: 'Ежедневные задачи', rink_update_reminder: 'Обновление катков (день 1–7 и ЧЧ:ММ)',
  backup_weekday_time: 'Бэкап (день 1–7 и ЧЧ:ММ)', backup_keep: 'Хранить копий', timezone: 'Часовой пояс',
  reminder_template: 'Шаблон напоминания клиенту', no_show_charge: 'Начислять долг за пропуск'
};
screens.more = () => group('stack', ...['rinks', 'money', 'settings'].map(id => button(titles[id], () => go(id), 'list-item')));
screens.settings = () => {
  const form = el('form', null, 'stack');
  for (const [key, title] of Object.entries(settingsLabels)) {
    const value = state.boot.settings[key];
    const type = typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'checkbox'
      : key === 'reminder_template' ? 'textarea' : ['evening_plan_time', 'daily_tasks_time'].includes(key) ? 'time' : 'text';
    const options = type === 'number' ? { min: 0, step: key === 'default_price' ? '.01' : '1', required: true } : {};
    form.append(field(title, key, type, value, options));
  }
  form.append(el('p', 'Поля шаблона: {name}, {child}, {time}, {rink}, {address}. Дни недели: 1 — понедельник, 7 — воскресенье.', 'muted'));
  const saved = el('p', null, 'muted');
  saved.setAttribute('role', 'status');
  form.append(saved);
  return group('stack', group('row', link('Открыть Google Таблицу', state.boot.sheetUrl),
    link('Папка бэкапов', state.boot.backupUrl),
    button('Время на дорогу', () => go('travel'))), formActions(form, async data => {
    state.boot = await api('settings.save', { settings: data });
    saved.textContent = 'Настройки сохранены.';
  }));
};
function applyTheme() {
  if (tg?.colorScheme) document.documentElement.dataset.theme = tg.colorScheme;
}
applyTheme();
tg?.onEvent?.('themeChanged', applyTheme);
tg?.ready();
tg?.expand();
tg?.BackButton?.onClick(() => {
  const [id, key, date] = route();
  if (id === 'client-edit' || id === 'client-pay') return go('client/' + key);
  if (id === 'client' && date) return go('client/' + key);
  if (id === 'lesson-edit') return go('lesson/' + key);
  if (id === 'profi-edit') return go('profi-lead/' + key);
  if (id === 'expense') return go('money');
  if (id === 'travel') return go('settings');
  if (id === 'session') return go('rink/' + key + '/' + date);
  if (id === 'rink-edit') return go('rink/' + key);
  if (id.startsWith('rink')) return go('rinks');
  go(id.startsWith('profi') ? 'profi' : id.startsWith('client') ? 'clients' : id.startsWith('lesson') ? 'week' + (state.weekDate ? '/' + state.weekDate : '') : 'more');
});
window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);
