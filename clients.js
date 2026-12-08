const clientStatuses = { new: 'Новые', active: 'Активные', pause: 'Перерыв', former: 'Бывшие' };
const clientStatus = { new: 'Новый', active: 'Активный', pause: 'На перерыве', former: 'Бывший' };
const sources = ['Профи', 'Сарафан', 'Соцсети', 'Другое'];
const rubles = number => Number(number || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
const shortDate = value => value ? value.slice(8, 10) + '.' + value.slice(5, 7) : '';
const fullDate = value => value ? shortDate(value) + '.' + value.slice(0, 4) : '';

Object.assign(titles, { 'client-new': 'Новый клиент', client: 'Карточка клиента', 'client-edit': 'Редактировать клиента' });

screens.clients = async (filter = '') => {
  const clients = (await screenRead('clients.list'))
    .map(client => ({ ...client, searchName: client.name.toLocaleLowerCase('ru') }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const search = field('Поиск по имени', 'query', 'search', '', { placeholder: 'Имя клиента' });
  const input = search.querySelector('input');
  const list = group('stack');
  const update = () => {
    const query = input.value.trim().toLocaleLowerCase('ru');
    const matches = clients.filter(item => (!filter || item.status === filter) && item.searchName.includes(query));
    list.replaceChildren(...(matches.length ? matches.map(client => {
      const item = button(client.name, () => go('client/' + client.id), 'list-item' + (client.status === 'pause' ? ' paused-card' : ''));
      item.append(el('span', clientStatus[client.status] + (client.pause_return_date ? ' · возврат ' + fullDate(client.pause_return_date) : ''),
        client.status === 'pause' ? 'pause' : 'muted'));
      if (client.last) item.append(el('span', 'Последнее занятие ' + fullDate(client.last), 'muted'));
      if (client.inactive) item.append(el('span', 'Нет занятий ' + client.days + ' дн.', 'warning'));
      if (client.debt) item.append(el('span', 'Долг ' + rubles(client.debt), 'danger'));
      return item;
    }) : [notice('Клиентов по этому запросу нет.')]));
  };
  input.addEventListener('input', update);
  update();
  const filters = [['', 'Все'], ...Object.entries(clientStatuses)];
  return group('stack', group('row', button('+ Клиент', () => go('client-new'), 'primary')),
    search, group('row', ...filters.map(([key, label]) => button(label, () => go(key ? 'clients/' + key : 'clients'), key === filter ? 'primary' : ''))), list);
};
function clientContacts(client) {
  const telegram = client.telegram && 'https://t.me/' + client.telegram;
  const pixels = String(client.phone || '').replace(/\D/g, '');
  const whatsapp = /^[+\d\s()-]+$/.test(client.phone || '') && /^[1-9]\d{9,14}$/.test(pixels) ? 'https://wa.me/' + pixels : '';
  return group('stack', client.phone && el('p', client.phone),
    group('row', link('Telegram', telegram), link('WhatsApp', whatsapp), pixels && link('Позвонить', 'tel:+' + pixels)));
}
screens.client = async (id, tab = '') => {
  const client = await api('clients.get', { id, tab });
  const pairs = [[client.is_child && client.parent_name && 'Родитель', client.parent_name],
    [client.is_child && client.child_age !== '' && 'Возраст', client.child_age], ['Уровень', client.level],
    ['Цели', client.goals], ['Источник', client.source], ['Цена', rubles(client.price)],
    ['Причина перерыва', client.pause_reason], ['Возврат', fullDate(client.pause_return_date)], ['Заметки', client.notes]];
  return group('stack', group('row', el('h2', client.name), button('Изменить', () => go('client-edit/' + id))),
    el('p', clientStatus[client.status], client.status === 'pause' ? 'pause' : 'muted'), clientContacts(client),
    group('panel stack', ...pairs.filter(([key, value]) => key && value !== '').map(([key, value]) => {
      const line = el('p');
      line.append(el('strong', key + ' · '), document.createTextNode(String(value)));
      return line;
    })), await clientProgress(client, tab));
};
function clientMoney(client) {
  return group('panel stack', el('h2', 'Деньги'), el('p', 'Оплачено ' + rubles(client.paid)),
    el('p', 'Долг ' + rubles(client.debt), client.debt ? 'danger' : 'muted'),
    client.debt > 0 && button('Оплатил', () => go('client-pay/' + client.id)));
}
function clientForm(client = {}) {
  const form = el('form', null, 'stack');
  const child = field('Занимается ребёнок', 'is_child', 'checkbox', client.is_child);
  const childFields = group('fields stack', field('Имя родителя', 'parent_name', 'text', client.parent_name),
    field('Возраст ребёнка', 'child_age', 'number', client.child_age, { min: 0, max: 100 }));
  const status = field('Статус', 'status', 'select', client.status || 'new', { choices: Object.entries(clientStatus) });
  const reason = field('Причина перерыва', 'pause_reason', 'text', client.pause_reason);
  const pauseFields = group('fields stack', reason, field('Ожидаемая дата возврата', 'pause_return_date', 'date', client.pause_return_date));
  const sync = () => {
    childFields.hidden = !child.querySelector('input').checked;
    pauseFields.hidden = status.querySelector('select').value !== 'pause';
    reason.querySelector('input').required = !pauseFields.hidden;
  };
  child.addEventListener('change', sync);
  status.addEventListener('change', sync);
  sync();
  form.append(field('Имя ученика', 'name', 'text', client.name, { required: true, maxLength: 100 }),
    group('fields stack', field('Телефон', 'phone', 'tel', client.phone), field('Имя пользователя Telegram', 'telegram', 'text', client.telegram)),
    child, childFields, group('fields stack', field('Уровень', 'level', 'text', client.level),
      field('Источник', 'source', 'select', client.source || '', { choices: [['', 'Не указан'], ...sources.map(name => [name, name])] }),
      field('Цена занятия, ₽', 'price', 'number', client.price ?? state.boot.settings.default_price, { min: 0, step: '.01' }), status),
    pauseFields, field('Цели', 'goals', 'textarea', client.goals), field('Заметки', 'notes', 'textarea', client.notes));
  return formActions(form, async data => {
    const result = await api('clients.save', { ...data, id: client.id });
    go('client/' + result.id);
  });
}
screens['client-new'] = () => clientForm();
screens['client-edit'] = async (id, preset) => {
  const client = await api('clients.get', { id });
  const error = el('p', null, 'danger');
  return group('stack', clientForm(preset === 'pause' ? { ...client, status: 'pause' } : client), button('Убрать клиента из списка', async () => {
    if (!await confirmAction('Убрать клиента из списка? История занятий сохранится.')) return;
    try { await api('clients.archive', { id }); go('clients'); }
    catch (failure) { error.textContent = failure.message; }
  }, 'danger'), error);
};
