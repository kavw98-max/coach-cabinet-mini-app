const leadStatuses = { waiting: 'Ожидает', cancelled: 'Комиссия отменена', converted: 'Клиент согласился', expired: 'Срок прошёл' };
Object.assign(titles, { 'profi-lead': 'Заявка Профи', 'profi-edit': 'Редактировать заявку' });

function leadCard(lead, today) {
  const left = (Date.parse(lead.deadline + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000;
  const row = button(lead.name, () => go('profi-lead/' + lead.id), 'list-item');
  row.append(el('span', rubles(lead.commission) + ' · до ' + fullDate(lead.deadline),
    lead.status === 'waiting' && left <= 2 ? 'danger' : 'muted'));
  if (lead.status !== 'waiting') row.append(el('span', leadStatuses[lead.status], 'muted'));
  return row;
}
screens.profi = async (filter = 'waiting') => {
  const data = await screenRead('profi.list');
  const list = filter === 'archive' ? data.archive : data.waiting;
  return group('stack', group('row', button('+ Заявка', () => go('profi-new'), 'primary')),
    group('row', button('Ожидают', () => go('profi'), filter !== 'archive' ? 'primary' : ''),
      button('Архив', () => go('profi/archive'), filter === 'archive' ? 'primary' : '')),
    ...list.map(item => leadCard(item, data.today)), !list.length && notice('Заявок в этом списке нет.'));
};
function leadForm(lead = {}) {
  const form = el('form', null, 'stack');
  const responded = field('Дата отклика', 'responded_at', 'date', lead.responded_at || state.boot.today, { required: true });
  const date = responded.querySelector('input');
  const deadline = el('p', null, 'muted');
  const sync = () => {
    deadline.textContent = date.value ? 'Крайний срок отмены · ' +
      fullDate(dateTools.shift(date.value, Number(state.boot.settings.profi_deadline_days))) : '';
  };
  responded.addEventListener('input', sync);
  sync();
  form.append(field('Имя клиента', 'name', 'text', lead.name, { required: true, maxLength: 100 }),
    responded, field('Комиссия, ₽', 'commission', 'number', lead.commission, { min: 0, step: '.01', required: true }),
    deadline, field('Заметка', 'note', 'textarea', lead.note));
  return formActions(form, async data => {
    const result = await api('profi.save', { ...data, id: lead.id });
    go('profi-lead/' + result.id);
  });
}
screens['profi-new'] = () => leadForm();
screens['profi-edit'] = async id => leadForm(await api('profi.get', { id }));
screens['profi-lead'] = async id => {
  const item = await api('profi.get', { id });
  const errors = group('stack');
  const run = async action => {
    try {
      const result = await api(action, { id });
      go(action === 'profi.convert' ? 'client/' + result.id : 'profi/archive');
    } catch (error) { showFailure(errors, error, () => run(action)); }
  };
  return group('stack', group('panel stack', el('h2', item.name), el('p', leadStatuses[item.status]),
    el('p', 'Отклик ' + fullDate(item.responded_at)),
    el('p', 'Крайний срок отмены ' + fullDate(item.deadline) + ' · ' + rubles(item.commission)),
    item.note && el('p', item.note), item.snooze_until && el('p', 'Отложено до ' + fullDate(item.snooze_until) + ' ' + item.snooze_until.slice(11))),
    group('row', button('Изменить', () => go('profi-edit/' + id)),
      item.status === 'waiting' && button('Отменил', async () => {
        if (await confirmAction('Отметить комиссию отменённой?')) run('profi.cancel');
      }),
      item.status === 'waiting' && button('Клиент согласился', () => run('profi.convert'), 'primary'),
      item.client_id && button('Открыть клиента', () => go('client/' + item.client_id))),
    errors);
};
function dayLesson(item, withDate = false) {
  const text = (withDate ? shortDate(item.date) + ' · ' : '') + item.start + ' · ' + item.clientName;
  const row = button(text, () => go('lesson/' + item.id), 'list-item');
  row.append(el('span', item.rinkName, 'muted'));
  if (item.debt) row.append(el('span', 'Долг ' + rubles(item.debt), 'danger'));
  for (const key of item.conflicts) row.append(el('span', conflicts[key][1], conflicts[key][0]));
  return row;
}
function dayBlock(title, list, item) {
  return list.length ? group('stack', el('h2', title), ...list.map(item)) : null;
}
screens.day = async () => {
  const data = await screenRead('day.get');
  const statusCounts = Object.entries(data.counts);
  const items = [
    dayBlock('Занятия сегодня · ' + shortDate(data.today), data.list, item => dayLesson(item)),
    dayBlock('Не отмеченные занятия', data.past, item => dayLesson(item, true)),
    dayBlock('Комиссии Профи к отмене', data.commissions, item => leadCard(item, data.today)),
    dayBlock('Надо написать', data.contact, ({ client, kind, label }) => group('panel stack',
      el('h3', client.name), el('p', label + (kind === 'return' ? ' · ' + fullDate(client.pause_return_date) : ''), 'muted'),
      group('row', link('Открыть чат', client.chatUrl), !client.chatUrl && client.phone && el('p', client.phone),
        button('Карточка', () => go('client/' + client.id)),
        kind === 'inactive' && button('В перерыв', () => go('client-edit/' + client.id + '/pause'))))),
    dayBlock('Долги', data.debt, client => group('panel stack', group('row', el('h3', client.name),
      el('p', rubles(client.debt), 'danger')), button('Оплатил', () => go('client-pay/' + client.id)))),
    statusCounts.some(([, count]) => count > 0) && group('stack', el('h2', 'Клиенты'), group('row',
      ...statusCounts.map(([status, count]) => button(clientStatuses[status] + ' · ' + count, () => go('clients/' + status)))))
  ].filter(Boolean);
  return group('stack', ...(items.length ? items : [notice('На сегодня задач нет.')]));
};
