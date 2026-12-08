function lessonNoteForm(lesson) {
  const form = el('form', null, 'panel stack');
  form.append(field('Заметка к занятию', 'note', 'textarea', lesson.note, { maxLength: 4096 }));
  const saved = el('p', null, 'muted');
  saved.setAttribute('role', 'status');
  form.append(saved);
  return formActions(form, async data => {
    await api('lesson.note', { id: lesson.id, note: data.note });
    saved.textContent = 'Заметка сохранена.';
  }, 'Сохранить заметку');
}
function nextPlan(client) {
  const form = el('form', null, 'panel stack');
  form.append(field('План на следующее занятие', 'plan_next', 'textarea', client.plan_next, { maxLength: 1600 }));
  const status = el('p', null, 'muted');
  status.setAttribute('role', 'status');
  form.append(status);
  return formActions(form, async data => {
    await api('client.plan', { client_id: client.id, plan_next: data.plan_next });
    status.textContent = 'План сохранён.';
  }, 'Сохранить план');
}
function historyRows(history) {
  if (!history.length) return notice('История занятий пока пуста.');
  return group('stack', ...history.map(item => {
    const row = button(fullDate(item.date) + ' · ' + item.start + ' · ' + item.rinkName,
      () => go('lesson/' + item.id), 'list-item');
    row.append(el('span', item.status === 'planned' ? 'Итог не отмечен' : lessonStatuses[item.status], 'muted'));
    if (item.note) row.append(el('span', item.note, 'preserve-lines'));
    return row;
  }));
}
function elementRows(client, list) {
  const form = el('form', null, 'stack');
  form.append(field('Название элемента', 'title', 'text', '', { required: true, maxLength: 160 }));
  const feedback = group('stack');
  const run = async (action, data) => {
    try { await api(action, { client_id: client.id, ...data }); render(); }
    catch (error) { showFailure(feedback, error, () => run(action, data)); }
  };
  return group('stack', formActions(form, async data => {
    await api('elements.save', { client_id: client.id, ...data });
    render();
  }, 'Добавить элемент'), ...list.map(item => group('panel stack',
    el('h3', item.title), el('p', item.state === 'done' ? 'Освоен' : 'В работе', 'muted'),
    group('row', button(item.state === 'done' ? 'Вернуть в работу' : 'Освоил', () => run('elements.save',
      { id: item.id, state: item.state === 'done' ? 'learning' : 'done' })),
    button('Удалить', async () => {
      if (await confirmAction('Удалить элемент?')) run('elements.delete', { id: item.id });
    }, 'danger')))), !list.length && notice('Элементов пока нет.'), feedback);
}
async function clientProgress(client, tab) {
  const labels = [['history', 'История'], ['elements', 'Элементы'], ['money', 'Деньги']];
  const tabs = group('row', ...labels.map(([id, label]) => button(label,
    () => go('client/' + client.id + (tab === id ? '' : '/' + id)), id === tab ? 'primary' : '')));
  if (!tab) return group('stack', tabs, nextPlan(client));
  if (tab === 'money') return group('stack', tabs, clientMoney(client));
  const data = client.progress || await api('progress.get', { id: client.id, tab });
  return group('stack', tabs, tab === 'elements' ? elementRows(client, data) : historyRows(data));
}
