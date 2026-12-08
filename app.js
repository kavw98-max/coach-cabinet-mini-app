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
const state = { boot: null, requests: 0 };
const cachedActions = new Set(['week.get', 'day.get', 'clients.list', 'rinks.list', 'rinks.get', 'profi.list', 'lessons.options', 'money.report']);
const readActions = new Set([...cachedActions, 'bootstrap', 'navigation.get', 'clients.get', 'lessons.get', 'lessons.check',
  'debts.get', 'travel.get', 'profi.get', 'progress.get']);
const prefetchActions = ['week.get', 'day.get', 'clients.list', 'profi.list', 'rinks.list', 'lessons.options', 'money.report'];
const freshFor = 12000;
const reuseFor = 180000;
const maxCachedReads = 32;
const needsBootstrap = new Set(['more', 'settings', 'client-new', 'profi-new', 'expense']);
const cachedReads = new Map();
const pendingReads = new Map();
let readGeneration = 0;
let prefetchedGeneration = -1;
let activeRender = 0;
let renderedRoute = '';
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
function invalidateReads() {
  readGeneration++;
  cachedReads.clear();
  pendingReads.clear();
}

function resumeReads() {
  for (const entry of cachedReads.values()) entry.until = 0;
}

function readKey(action, payload) {
  return action + ':' + JSON.stringify(payload);
}

function cacheRead(action, payload, data) {
  const loadedAt = Date.now();
  const entry = { data, loadedAt, until: loadedAt + freshFor };
  const remember = key => {
    cachedReads.delete(key);
    if (cachedReads.size >= maxCachedReads) cachedReads.delete(cachedReads.keys().next().value);
    cachedReads.set(key, entry);
  };
  remember(readKey(action, payload));
  if (!payload.date && data?.start && (action === 'week.get' || action === 'rinks.get')) {
    const key = readKey(action, { ...payload, date: data.start });
    if (!pendingReads.has(key)) remember(key);
  }
}

function prefetchSections() {
  const generation = readGeneration;
  if (generation === prefetchedGeneration) return;
  prefetchedGeneration = generation;
  const requestTime = Date.now();
  const sections = prefetchActions.map(action => ({
    action, payload: action === 'money.report' ? { period: 'month' } : {}
  })).filter(({ action, payload }) => {
    const key = readKey(action, payload);
    return !pendingReads.has(key) && !(cachedReads.get(key)?.until > requestTime);
  });
  if (!sections.length) return;
  requestApi('navigation.get', { actions: sections.map(({ action }) => action) }, true)
    .then(data => {
      if (generation !== readGeneration) return;
      for (const { action, payload } of sections) {
        const key = readKey(action, payload);
        if (data?.[action] !== undefined && !pendingReads.has(key) &&
            !(cachedReads.get(key)?.loadedAt >= requestTime)) cacheRead(action, payload, data[action]);
      }
    }).catch(() => {});
}

function screenRead(action, payload = {}) {
  const cached = cachedReads.get(readKey(action, payload));
  const now = Date.now();
  if (!cached || now - cached.loadedAt >= reuseFor) return readApi(action, payload);
  if (cached.until <= now) {
    const generation = readGeneration;
    const rendering = activeRender;
    const target = route().join('/');
    readApi(action, payload, true).then(data => {
      if (JSON.stringify(data) === JSON.stringify(cached.data)) return;
      setTimeout(() => {
        if (generation !== readGeneration || rendering !== activeRender ||
            target !== renderedRoute || target !== route().join('/')) return;
        const focused = document.activeElement;
        if (focused?.matches('input, select, textarea') && screen.contains(focused)) return;
        render({ keepContent: true });
      }, 0);
    }).catch(() => {});
  }
  return Promise.resolve(cached.data);
}

function api(action, payload = {}) {
  if (!readActions.has(action)) {
    invalidateReads();
    return requestApi(action, payload).finally(invalidateReads);
  }
  return readApi(action, payload);
}

function readApi(action, payload, quiet = false) {
  const key = readKey(action, payload);
  const cached = cachedReads.get(key);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.data);
  if (pendingReads.has(key)) return pendingReads.get(key);

  const generation = readGeneration;
  const pending = requestApi(action, payload, quiet).then(data => {
    if (generation === readGeneration && cachedActions.has(action)) cacheRead(action, payload, data);
    return data;
  }).finally(() => {
    if (pendingReads.get(key) === pending) pendingReads.delete(key);
  });
  pendingReads.set(key, pending);
  return pending;
}

async function requestApi(action, payload, quiet = false) {
  if (!tg?.initData) throw new Error('Откройте «Кабинет» через меню чата с ботом.');
  if (!API_URL) throw new Error('В Mini App ещё не задан адрес Apps Script.');
  const controller = readActions.has(action) ? new AbortController() : null;
  const timeout = controller && setTimeout(() => controller.abort(), 15000);
  if (!quiet) {
    progress.hidden = false;
    state.requests++;
  }
  try {
    const response = await fetch(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, initData: tg.initData,
        payload: action === 'week.get' ? { ...payload, summary: true } : payload,
        bootstrap: !state.boot && action !== 'bootstrap' }),
      signal: controller?.signal
    });
    if (!response.ok) throw new Error('Сервер недоступен. Проверьте развёртывание Apps Script.');
    const result = await response.json();
    if (!result.ok) throw new Error(result.error);
    if (!state.boot) {
      state.boot = action === 'bootstrap' ? result.data : result.bootstrap;
      if (!state.boot && action !== 'bootstrap') await api('bootstrap');
    }
    if (state.boot && result.data?.today) state.boot.today = result.data.today;
    return result.data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Сервер отвечает слишком долго. Попробуйте ещё раз.');
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
    if (!quiet && !--state.requests) progress.hidden = true;
  }
}

function go(target) {
  haptic();
  if (route().join('/') === target) {
    invalidateReads();
    render();
  } else {
    location.hash = target;
  }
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
  if (!navigation.childElementCount) {
    navigation.append(...tabs.map(([key, title, icon]) => {
      const item = button(title, () => go(key));
      item.dataset.tab = key;
      item.prepend(el('span', icon, 'nav-icon'));
      return item;
    }));
  }
  for (const item of navigation.children) {
    if (item.dataset.tab === active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  if (tabs.some(([key]) => key === id)) tg?.BackButton?.hide();
  else tg?.BackButton?.show();
}
async function render({ keepContent = false } = {}) {
  const request = ++activeRender;
  const [id, ...params] = route();
  const oldWeek = keepContent ? screen.querySelector('.week-scroll') : null;
  const position = oldWeek ? { left: oldWeek.scrollLeft, top: oldWeek.scrollTop } : null;
  const search = keepContent ? screen.querySelector('input[name=query]')?.value : null;
  const top = keepContent ? window.scrollY : null;
  if (state.boot) displayNav(id);
  setMainButton(null);
  if (!keepContent) {
    header.replaceChildren(el('h1', titles[id] || 'Кабинет тренера'));
    screen.replaceChildren(notice('Загрузка…'));
  }
  try {
    const view = screens[id];
    if (!state.boot && (needsBootstrap.has(id) || !view)) await api('bootstrap');
    if (request !== activeRender) return;
    const output = view ? await view(...params) : notice('Записей пока нет.');
    if (request === activeRender) {
      displayNav(id);
      screen.replaceChildren(output);
      renderedRoute = [id, ...params].join('/');
      if (keepContent) {
        const field = screen.querySelector('input[name=query]');
        if (search && field) {
          field.value = search;
          field.dispatchEvent(new Event('input'));
        }
        requestAnimationFrame(() => {
          if (request !== activeRender) return;
          const week = position && screen.querySelector('.week-scroll');
          if (week) week.scrollTo(position.left, position.top);
          window.scrollTo(0, top);
        });
      }
      const form = screen.querySelector('form[data-main-button]');
      if (form && tg?.initData) setMainButton(() => form.requestSubmit(), form.dataset.mainButton);
      if (view && state.boot && !keepContent) requestAnimationFrame(() => {
        if (request === activeRender) prefetchSections();
      });
    }
  } catch (error) {
    if (request === activeRender && !keepContent) screen.replaceChildren(notice(error.message, render));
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
tg?.onEvent?.('activated', resumeReads);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeReads();
});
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
