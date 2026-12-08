titles.expense = 'Расход на дорогу';

function monthLabel(date, short = false) {
  const part = new Date(date + 'T12:00:00Z');
  return new Intl.DateTimeFormat('ru', { month: short ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' }).format(part);
}
function chart(months) {
  const max = Math.max(1, ...months.flatMap(item => [item.income, item.expense]));
  const scroll = el('div', null, 'chart-scroll');
  const columns = el('div', null, 'chart');
  columns.setAttribute('role', 'list');
  const details = el('details');
  details.append(el('summary', 'Суммы по месяцам'));
  for (const item of months) {
    const label = monthLabel(item.month + '-01', true);
    const amounts = 'Доход ' + rubles(item.income) + ', расход ' + rubles(item.expense);
    const income = el('div', null, 'bar income');
    const expense = el('div', null, 'bar expense');
    income.style.height = (item.income / max * 100) + '%';
    expense.style.height = (item.expense / max * 100) + '%';
    const bars = group('bars', income, expense);
    bars.setAttribute('aria-hidden', 'true');
    const column = group('chart-column', bars, el('span', label.split(' ')[0]));
    column.setAttribute('role', 'listitem');
    column.setAttribute('aria-label', label + ' · ' + amounts);
    column.title = label + ' · ' + amounts;
    columns.append(column);
    details.append(el('p', label + ' · ' + amounts));
  }
  scroll.append(columns);
  return group('panel stack', el('h2', 'Последние 12 месяцев'),
    group('row', el('span', 'Доход', 'legend income'), el('span', 'Расход', 'legend expense')), scroll, details);
}
function breakdown(title, rows) {
  return group('panel stack', el('h2', title), ...rows.map(item =>
    group('row money-line', el('span', item.name), el('strong', rubles(item.amount)))));
}
screens.money = async (period = 'month', date) => {
  const report = await screenRead('money.report', { period, date });
  const end = dateTools.shift(report.end, -1);
  const label = period === 'month' ? monthLabel(report.start) : fullDate(report.start) + (period === 'week' ? ' — ' + fullDate(end) : '');
  const route = 'money/' + period + '/';
  return group('stack',
    group('row', ...[['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']]
      .map(([id, title]) => button(title, () => go('money/' + id + '/' + (date || report.today)), id === period ? 'primary' : '')),
    group('row', button('‹', () => go(route + dateTools.shift(report.start, -1))), el('h2', label),
      button('›', () => go(route + report.end)), button('+ Ручной расход', () => go('expense/' + (date || report.today)))),
    group('money-kpis', ...[['Доход', report.income], ['Долги', report.debt], ['Расход', report.expense], ['Чистыми', report.net]]
      .map(([title, amount]) => group('panel stack', el('span', title, 'muted'),
        el('strong', rubles(amount), (title === 'Долги' && amount > 0) || amount < 0 ? 'danger' : ''))))),
    report.travel && report.travel.automatic > 0 &&
      el('p', 'Дорога по занятиям · ' + rubles(report.travel.automatic), 'muted'),
    report.travel && report.travel.manual > 0 &&
      el('p', 'Дорога по ручным записям · ' + rubles(report.travel.manual), 'muted'),
    !report.income && !report.debt && !report.expense && notice('За этот период операций нет.'),
    chart(report.months),
    report.clients.length > 0 && breakdown('По клиентам', report.clients),
    report.sources.length > 0 && breakdown('По источникам', report.sources));
};
screens.expense = date => {
  const form = el('form', null, 'stack');
  form.append(field('Дата', 'date', 'date', date || state.boot.today, { required: true }),
    el('p', 'За эту дату в отчёт пойдёт сумма ручных записей за дорогу.', 'muted'),
    field('Сумма, ₽', 'amount', 'number', '', { min: '.01', step: '.01', required: true }),
    field('Комментарий', 'comment', 'textarea', '', { maxLength: 500 }));
  return formActions(form, async values => {
    await api('expenses.save', values);
    go('money/month/' + values.date);
  });
};
