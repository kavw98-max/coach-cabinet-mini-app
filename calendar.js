const conflicts = { overlap: ['danger', 'Наложение занятий'], outside: ['danger', 'Вне сеанса катка'],
  missing: ['missing', 'Расписание не внесено'], travel: ['warning', 'Не успеваешь доехать'] };
const lessonStatuses = { planned: 'Запланировано', held: 'Состоялось', no_show: 'Не пришёл', cancelled: 'Отменено' };
const dateTools = {
  shift(date, days) {
    const value = new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000);
    return [String(value.getUTCFullYear()).padStart(4, '0'), String(value.getUTCMonth() + 1).padStart(2, '0'),
      String(value.getUTCDate()).padStart(2, '0')].join('-');
  },
  minutes(time) { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; },
  time(minutes) { return [Math.floor(minutes / 60), minutes % 60].map(part => String(part).padStart(2, '0')).join(':'); }
};
Object.assign(titles, { lesson: 'Занятие', 'lesson-new': 'Новое занятие',
  'lesson-edit': 'Перенести занятие', 'client-pay': 'Погасить долг' });

function conflictText(keys = []) {
  return keys.length ? group('stack', ...keys.map(key => el('p', conflicts[key][1], conflicts[key][0]))) : null;
}
function lessonIcon(lesson, now) {
  if (lesson.status === 'held') return lesson.paid ? '✓' : '₽';
  if (lesson.status === 'no_show') return '×';
  if (lesson.date + 'T' + lesson.start < now) return '?';
  return '';
}
function calendarBlock(node, start, end, minHour) {
  node.style.top = ((start - minHour) / 60 * 54) + 'px';
  node.style.height = ((end - start) / 60 * 54) + 'px';
  return node;
}
function weekGrid(data, filter) {
  const selected = data.sessions.filter(session => filter !== 'no' && (filter === 'all' || filter === session.rink_id));
  const begins = [...selected.map(item => dateTools.minutes(item.start)), ...data.lessons.map(item => dateTools.minutes(item.start))];
  const ends = [...selected.map(item => item.end === '24:00' ? 1440 : dateTools.minutes(item.end)),
    ...data.lessons.map(item => dateTools.minutes(item.start) + data.duration)];
  const first = Math.floor(Math.min(420, ...begins) / 60) * 60;
  const last = Math.ceil(Math.max(1380, ...ends) / 60) * 60;
  const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const grid = el('div', null, 'week-grid');
  const hours = el('div', null, 'time-column');
  hours.append(el('div', 'Время', 'weekday'));
  for (let min = first; min < last; min += 60) hours.append(el('div', dateTools.time(min), 'hour'));
  grid.append(hours);
  for (let index = 0; index < 7; index++) {
    const date = dateTools.shift(data.start, index);
    const col = el('div', null, 'week-column');
    const area = el('div', null, 'time-grid');
    area.style.height = ((last - first) / 60 * 54) + 'px';
    area.addEventListener('click', event => {
      if (event.target !== area) return;
      const y = event.clientY - area.getBoundingClientRect().top;
      const minute = first + Math.floor(Math.max(0, y) / 13.5) * 15;
      go('lesson-new/' + date + '/' + dateTools.time(Math.min(minute, 1425)));
    });
    col.append(el('div', weekdays[index] + ' ' + shortDate(date), 'weekday' + (date === data.today ? ' is-today' : '')), area);
    for (const session of selected.filter(item => item.date === date)) {
      const name = data.rinks.find(rink => rink.id === session.rink_id)?.name;
      const block = el('div', name, 'session-block');
      area.append(calendarBlock(block, dateTools.minutes(session.start), dateTools.minutes(session.end), first));
    }
    const day = data.lessons.filter(item => item.date === date).sort((a, b) => a.start.localeCompare(b.start));
    const lanes = [];
    const positions = day.map(item => {
      const start = dateTools.minutes(item.start);
      const unused = lanes.findIndex(end => end <= start);
      const lane = unused === -1 ? lanes.length : unused;
      lanes[lane] = start + data.duration;
      return { item, lane, start };
    });
    for (const { item, lane, start } of positions) {
      const type = conflicts[item.conflicts[0]]?.[0] || '';
      const block = button(item.clientName + ' ' + lessonIcon(item, data.now), () => go('lesson/' + item.id), 'lesson-block ' + type);
      const outcome = item.status === 'held' ? item.paid ? 'оплачено' : 'долг' :
        item.status === 'planned' && lessonIcon(item, data.now) ? 'итог не отмечен' : lessonStatuses[item.status];
      block.setAttribute('aria-label', [item.start + ' ' + item.clientName, item.rinkName, outcome,
        ...item.conflicts.map(key => conflicts[key][1])].join(', '));
      block.append(el('span', item.rinkName));
      block.style.left = 'calc(' + (lane / lanes.length * 100) + '% + 2px)';
      block.style.width = 'calc(' + (100 / lanes.length) + '% - 4px)';
      area.append(calendarBlock(block, start, start + data.duration, first));
    }
    grid.append(col);
  }
  const scroll = group('week-scroll', grid);
  const today = grid.querySelector('.is-today');
  const firstItem = data.lessons.filter(item => item.date === data.today).map(item => dateTools.minutes(item.start));
  const focus = firstItem.length ? Math.min(...firstItem) : begins.length ? Math.min(...begins) : first;
  requestAnimationFrame(() => {
    scroll.scrollTop = Math.max(0, (focus - first - 60) / 60 * 54);
    if (today && today.offsetLeft + today.offsetWidth > scroll.clientWidth) {
      scroll.scrollLeft = today.offsetLeft - hours.offsetWidth;
    }
  });
  return scroll;
}
screens.week = async date => {
  const data = await screenRead('week.get', { date });
  state.weekDate = data.start;
  const selected = field('Показывать сеансы', 'rink', 'select', state.sessionFilter || 'all', {
    choices: [['all', 'Все катки'], ['no', 'Не показывать'], ...data.rinks.map(rink => [rink.id, rink.name])]
  });
  const pick = selected.querySelector('select');
  if (!pick.value) pick.value = 'all';
  const area = group('stack', weekGrid(data, pick.value));
  pick.addEventListener('change', () => {
    state.sessionFilter = pick.value;
    area.replaceChildren(weekGrid(data, pick.value));
  });
  return group('stack', group('row week-controls',
    button('‹', () => go('week/' + dateTools.shift(data.start, -7))),
    el('h2', shortDate(data.start) + ' — ' + shortDate(dateTools.shift(data.start, 6))),
    button('›', () => go('week/' + dateTools.shift(data.start, 7))),
    button('Сегодня', () => go('week'))),
    selected, !data.lessons.length && notice('Занятий на этой неделе пока нет.'),
    area, button('+ Занятие', () => go('lesson-new/' + data.today + '/18:00'), 'primary floating'));
};

function showFailure(area, error, retry) { area.replaceChildren(notice(error.message, retry)); }
function lessonForm(options, lesson, initialDate, initialTime) {
  if (!options.clients.length && !lesson) return group('stack', notice('Сначала добавьте клиента.'), button('+ Клиент', () => go('client-new')));
  if (!options.rinks.length && !lesson) return group('stack', notice('Сначала добавьте каток.'), button('Катки', () => go('rinks')));
  const form = el('form', null, 'stack');
  const search = field('Поиск клиента', 'filter', 'search');
  const clients = options.clients.slice().sort((a, b) => {
    const rank = { active: 0, new: 1, pause: 2, former: 3 };
    return rank[a.status] - rank[b.status] || a.name.localeCompare(b.name, 'ru');
  });
  const client = field('Клиент', 'client_id', 'select', lesson?.client_id || '', {
    choices: [['', 'Выберите клиента'], ...clients.map(item => [item.id, item.name])], required: true
  });
  const clientSelect = client.querySelector('select');
  const rinks = options.rinks.map(item => [item.id, item.name]);
  if (lesson && !rinks.some(([id]) => id === lesson.rink_id)) rinks.push([lesson.rink_id, lesson.rinkName]);
  const rink = field('Каток', 'rink_id', 'select', lesson?.rink_id || '', {
    choices: [['', 'Выберите каток'], ...rinks], required: true
  });
  const price = field('Цена, ₽', 'price', 'number', lesson?.price ?? '', { min: 0, step: '.01', required: true });
  search.addEventListener('input', () => {
    const query = search.querySelector('input').value.toLocaleLowerCase('ru');
    for (const option of clientSelect.options) option.hidden = Boolean(option.value) && !option.text.toLocaleLowerCase('ru').includes(query);
    if (clientSelect.selectedOptions[0]?.hidden) {
      clientSelect.value = '';
      price.querySelector('input').value = '';
    }
  });
  clientSelect.addEventListener('change', () => {
    const match = clients.find(item => item.id === clientSelect.value);
    price.querySelector('input').value = match?.price ?? '';
  });
  const warning = group('stack');
  const dates = group('fields stack', field('Дата', 'date', 'date', lesson?.date || initialDate || options.today, { required: true }),
    field('Начало', 'start', 'time', lesson?.start || initialTime || '18:00', { step: 900, required: true }));
  form.append(lesson ? el('p', lesson.clientName) : search, !lesson ? client : el('p', 'Текущее занятие · ' + lesson.rinkName, 'muted'),
    dates, rink, price, warning);
  let revision = 0;
  let timer;
  const conflictKey = data => JSON.stringify([data.client_id || '', data.date, data.start, data.rink_id]);
  let checked = conflictKey(values(form));
  function showConflicts(result) {
    warning.replaceChildren(conflictText(result) || el('p', 'Предупреждений нет.', 'muted'));
  }
  if (lesson) showConflicts(lesson.conflicts);
  const reportConflicts = (force = false) => {
    const data = values(form);
    const key = conflictKey(data);
    if (!force && checked === key) return;
    checked = key;
    const request = ++revision;
    clearTimeout(timer);
    if (!lesson || !data.date || !data.start || !data.rink_id) {
      warning.replaceChildren();
      return;
    }
    timer = setTimeout(async () => {
      if (!form.isConnected) return;
      try {
        const result = await api('lessons.check', {
          id: lesson?.id, client_id: data.client_id, date: data.date, start: data.start, rink_id: data.rink_id
        });
        if (revision === request) showConflicts(result);
      } catch (error) {
        if (revision === request) showFailure(warning, error, () => reportConflicts(true));
      }
    }, 250);
  };
  form.addEventListener('input', () => reportConflicts());
  form.addEventListener('change', () => reportConflicts());
  return formActions(form, async values => {
    ++revision;
    clearTimeout(timer);
    const data = { ...values, id: lesson?.id };
    let result = await api('lessons.save', data);
    while (result.conflicts?.length) {
      if (!form.isConnected) return;
      warning.replaceChildren(conflictText(result.conflicts));
      if (!await confirmAction('Есть предупреждения. Сохранить всё равно?') || !form.isConnected) return;
      result = await api('lessons.save', { ...data, confirmed: result.conflicts.join(',') });
    }
    if (form.isConnected) go('lesson/' + result.id);
  });
}
screens['lesson-new'] = async (date, time) => lessonForm(await api('lessons.options'), null, date, time);
screens['lesson-edit'] = async id => {
  const data = await api('lessons.get', { id, edit: true });
  if (data.options) return lessonForm(data.options, data.lesson);
  return lessonForm(await api('lessons.options'), data);
};
screens.lesson = async id => {
  const lesson = await api('lessons.get', { id });
  const feedback = group('stack');
  const run = async (action, payload = {}) => {
    try { await api(action, { ...payload, id }); render(); }
    catch (error) { showFailure(feedback, error, () => run(action, payload)); }
  };
  return group('stack', group('panel stack', button(lesson.clientName, () => go('client/' + lesson.client_id), 'list-item'),
    el('p', fullDate(lesson.date) + ' · ' + lesson.start + ' · ' + lesson.rinkName),
    el('p', lessonStatuses[lesson.status] + (lesson.status === 'held' || (lesson.status === 'no_show' && state.boot.settings.no_show_charge)
      ? lesson.paid ? ' · оплачено' : ' · долг' : '') + ' · ' + rubles(lesson.price)),
    conflictText(lesson.conflicts)), lessonNoteForm(lesson),
    group('row', link('Открыть чат с клиентом', lesson.chatUrl), !lesson.chatUrl && lesson.phone && el('p', lesson.phone)),
    lesson.status !== 'cancelled' && group('stack', group('row', button('Перенести', () => go('lesson-edit/' + id)),
      button('Отменить', async () => { if (await confirmAction('Отменить занятие?')) run('lessons.cancel'); }, 'danger')),
    el('h2', 'Отметить итог'), group('row', ...[['paid', 'Оплачено'], ['debt', 'Долг'], ['no_show', 'Не пришёл']]
      .map(([result, label]) => button(label, () => run('lessons.result', { result }))))), feedback);
};
screens['client-pay'] = async id => {
  const lessons = await api('debts.get', { id });
  if (!lessons.length) return notice('Неоплаченных занятий нет.');
  const form = el('form', null, 'stack');
  form.append(...lessons.map(item => field(fullDate(item.date) + ' · ' + item.start + ' · ' + rubles(item.price), item.id, 'checkbox', true)));
  return formActions(form, async data => {
    await api('debts.pay', { id, ids: Object.keys(data).filter(key => data[key]) });
    go('client/' + id);
  }, 'Отметить оплату');
};
