Object.assign(titles, { rink: 'Каток', 'rink-new': 'Новый каток', 'rink-edit': 'Редактировать каток',
  session: 'Сеанс', travel: 'Время на дорогу' });

screens.rinks = async () => {
  const rinks = await screenRead('rinks.list');
  return group('stack', group('row', button('+ Каток', () => go('rink-new'), 'primary')),
    ...rinks.map(item => {
      const card = button(item.name, () => go('rink/' + item.id), 'list-item');
      if (item.address) card.append(el('span', item.address, 'muted'));
      return card;
    }), !rinks.length && notice('Катки ещё не добавлены.'));
};
screens.rink = async (id, date) => {
  const data = await screenRead('rinks.get', { id, date });
  const { rink, start, sessions } = data;
  const route = 'rink/' + id + '/';
  const error = group('stack');
  const copy = async () => {
    try { await api('sessions.copy', { rink_id: id, date: start }); render(); }
    catch (failure) { showFailure(error, failure, copy); }
  };
  const days = [...new Set(sessions.map(item => item.date))];
  return group('stack', group('row', el('h2', rink.name), button('Изменить', () => go('rink-edit/' + id))),
    group('row', rink.address && (link(rink.address, rink.map_url) || el('p', rink.address)),
      !rink.address && link('Карта', rink.map_url), link('Расписание', rink.schedule_url)), rink.notes && el('p', rink.notes),
    group('row', button('‹', () => go(route + dateTools.shift(start, -7))),
      el('h2', shortDate(start) + ' — ' + shortDate(dateTools.shift(start, 6))),
      button('›', () => go(route + dateTools.shift(start, 7)))),
    group('row', button('+ Сеанс', () => go('session/' + id + '/' + (data.today >= start && data.today <= dateTools.shift(start, 6) ? data.today : start)), 'primary'),
      button('Скопировать сеансы прошлой недели', copy)), error,
    ...days.map(day => group('stack', el('h3', fullDate(day)),
      ...sessions.filter(item => item.date === day).map(item => {
        const row = button(item.start + ' — ' + item.end, () => go('session/' + id + '/' + day + '/' + item.id), 'list-item');
        if (item.note) row.append(el('span', item.note, 'muted'));
        return row;
      }))), !sessions.length && notice('На этой неделе сеансы не внесены.'));
};
function rinkForm(rink = {}) {
  const form = el('form', null, 'stack');
  form.append(field('Название', 'name', 'text', rink.name, { required: true, maxLength: 120 }),
    field('Адрес', 'address', 'text', rink.address), field('Ссылка на карту', 'map_url', 'url', rink.map_url),
    field('Ссылка на расписание', 'schedule_url', 'url', rink.schedule_url), field('Заметки', 'notes', 'textarea', rink.notes));
  return formActions(form, async values => {
    const result = await api('rinks.save', { ...values, id: rink.id });
    go('rink/' + result.id);
  });
}
screens['rink-new'] = () => rinkForm();
screens['rink-edit'] = async id => {
  const { rink } = await api('rinks.get', { id });
  const error = group('stack');
  const archive = async () => {
    try { await api('rinks.archive', { id }); go('rinks'); }
    catch (failure) { showFailure(error, failure, archive); }
  };
  return group('stack', rinkForm(rink), button('Убрать каток из списка', async () => {
    if (await confirmAction('Убрать каток из списка? Записи занятий сохранятся.')) archive();
  }, 'danger'), error);
};
screens.session = async (rink, date, id) => {
  const data = await api('rinks.get', { id: rink, date });
  const existing = data.sessions.find(item => item.id === id);
  if (id && !existing) return notice('Сеанс удалён.');
  const form = el('form', null, 'stack');
  form.append(field('Дата', 'date', 'date', existing?.date || date || data.today, { required: true }),
    group('fields stack', field('Начало', 'start', 'time', existing?.start || '18:00', { required: true }),
      field('Конец', 'end', 'time', existing?.end || '19:30', { required: true })),
    field('Заметка', 'note', 'textarea', existing?.note, { maxLength: 500 }));
  const error = group('stack');
  const remove = async () => {
    try { await api('sessions.delete', { rink_id: rink, id }); go('rink/' + rink + '/' + date); }
    catch (failure) { showFailure(error, failure, remove); }
  };
  return group('stack', formActions(form, async values => {
    await api('sessions.save', { ...values, rink_id: rink, id });
    go('rink/' + rink + '/' + values.date);
  }), id && button('Удалить сеанс', async () => {
    if (await confirmAction('Удалить сеанс?')) remove();
  }, 'danger'), error);
};
screens.travel = async () => {
  const { rinks, pairs } = await api('travel.get');
  if (rinks.length < 2) return notice('Добавьте хотя бы два катка.');
  const form = el('form', null, 'stack');
  const travel = [];
  for (const [index, a] of rinks.entries()) {
    for (const b of rinks.slice(index + 1)) {
      const key = a.id + ':' + b.id;
      const pair = pairs.find(item => [a.id, b.id].includes(item.rink_a_id) && [a.id, b.id].includes(item.rink_b_id));
      travel.push({ a: a.id, b: b.id, key });
      form.append(field(a.name + ' ↔ ' + b.name + ', мин', key, 'number', pair?.minutes ?? '', { min: 0, max: 1440, step: 1 }));
    }
  }
  return group('stack', el('p', 'Укажите минуты для каждой пары. Пустая ячейка отключает проверку для этой пары.', 'muted'),
    formActions(form, async values => {
      await api('travel.save', { pairs: travel.map(({ a, b, key }) => ({ a, b, minutes: values[key] })) });
      go('settings');
    }));
};
